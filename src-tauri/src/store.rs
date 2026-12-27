// Mémoire locale des données : chargée au démarrage, mise à jour depuis la BCE,
// enregistrée sur le disque pour un affichage immédiat et hors ligne.
// Emplacement : dossier de données de l'app
//   Mac     : ~/Library/Application Support/io.github.hugogodart.glaux/cache.json
//   Windows : %APPDATA%\io.github.hugogodart.glaux\cache.json
// Les préférences (alertes activées, rappels déjà envoyés, langue, indicateurs affichés)
// sont à côté, dans prefs.json ; l'analyse de chaque note macro mensuelle dans notes.json.

use std::borrow::Cow;
use std::collections::{BTreeMap, HashMap};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use chrono::{Local, Months, NaiveDate, NaiveTime, TimeZone, Utc};
use serde::{Deserialize, Serialize};

use crate::agenda::{self, agenda_view, due_reminders, AgendaView, Calendar};
use crate::alerts::{
    announced_rate_alert, new_gdp_alert, new_inflation_alert, rate_change_alert, Alert,
};
use crate::central_banks::{self, Bank, BanksView};
use crate::conjuncture::{self, MapView, News, NewsKind, SheetView};
use crate::data::{
    history, parse_period, real_rate, sparkline, spread, summarize, with_extremes, Frequency,
    Observation, Summary,
};
use crate::desk_data::Dated;
use crate::ecb::{self, COUNTRIES, SERIES};
use crate::eurostat::{self, EUROSTAT};
use crate::forecasts::{self, ForecastSet};
use crate::i18n::Lang;
use crate::journal::{self, JournalView};
use crate::key_rates::{self, AnnouncedRate};
use crate::note::{self, NoteView, Outlook, MAX_ANALYSIS_CHARS};
use crate::projections::{self, Edition};
use crate::taylor;
use crate::today::{self, TodayView};
use crate::usa::{self, US_ROWS, US_SERIES};

/// Au-delà de cet âge, les données sont retéléchargées.
pub const MAX_AGE: Duration = Duration::from_secs(6 * 60 * 60);

/// Historique téléchargé à chaque actualisation : 5 ans (vue détail) + 1 mois (variation).
const HISTORY_MONTHS: u32 = 5 * 12 + 1;

/// Période maximale affichable sans télécharger d'historique long.
pub const MAX_DETAIL_MONTHS: u32 = 5 * 12;

/// Vue « Max » : tout l'historique (100 ans, plus qu'aucune série).
const MAX_LONG_MONTHS: u32 = 100 * 12;

/// Historiques longs (vues « 10 ans » et « Max », v0.9) : téléchargés à la demande, seulement
/// pour l'indicateur ouvert, puis gardés une semaine. Le passé ne change que par révisions ;
/// les 5 dernières années viennent toujours des données à jour.
const LONG_MAX_AGE_SECS: i64 = 7 * 24 * 60 * 60;

/// Début demandé pour un historique long (chaque série commence où elle commence).
const LONG_START: &str = "1980-01-01";

/// Données plus anciennes (secondes) : pas de nouvelle prévision avant une actualisation.
const MAX_FORECAST_DATA_AGE: i64 = 24 * 3600;

/// Carte de conjoncture : échecs admis avant d'arrêter de compléter les historiques longs. Un seul
/// arrêtait tout : la courbe des taux, longue à venir, privait aussi M3 et le crédit de leurs 10 ans.
const MAX_LONG_FAILURES: u32 = 2;

/// Prévisions (forecasts.rs) : une demande par jour suffit.
const FORECASTS_MAX_AGE_SECS: i64 = 20 * 60 * 60;

/// Données américaines (usa.rs) : au plus une demande toutes les 2 h, même si l'utilisateur
/// actualise plus souvent. L'API du BLS sans inscription accepte 25 requêtes par jour.
const US_MIN_INTERVAL: Duration = Duration::from_secs(2 * 60 * 60);

/// Téléchargements simultanés (29 séries : une à une, l'actualisation prendrait trop longtemps).
const PARALLEL_DOWNLOADS: usize = 4;

/// Version du format du fichier cache. À augmenter si sa structure change.
const CACHE_VERSION: u32 = 1;

/// Une série telle qu'enregistrée dans le cache.
#[derive(Clone, Serialize, Deserialize)]
struct CachedSeries {
    id: String,
    /// Clé BCE utilisée : si on change de série dans le code, l'ancien cache est ignoré.
    key: String,
    observations: Vec<Observation>,
}

/// Contenu du fichier cache.json.
#[derive(Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct CacheFile {
    version: u32,
    /// Dernière actualisation où toutes les séries ont été téléchargées (secondes Unix).
    last_success: Option<i64>,
    series: Vec<CachedSeries>,
    /// Dernier taux de dépôt annoncé par la BCE (key_rates.rs), en vigueur ou non.
    #[serde(default)]
    announced: Option<AnnouncedRate>,
    /// Dernières prévisions reçues, et leur date de téléchargement (secondes Unix).
    #[serde(default)]
    forecasts: Vec<ForecastSet>,
    #[serde(default)]
    forecasts_at: Option<i64>,
}

/// Historique long d'une série, gardé dans history.json.
#[derive(Clone, Serialize, Deserialize)]
struct LongSeries {
    key: String,
    /// Date du téléchargement (secondes Unix).
    fetched_at: i64,
    observations: Vec<Observation>,
}

type LongHistories = HashMap<String, LongSeries>;

/// Préférences de l'utilisateur, enregistrées dans prefs.json.
#[derive(Clone, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
struct Prefs {
    /// Notifications activées (oui par défaut).
    notifications: bool,
    /// Rappels du jour J déjà envoyés (ex. « ecb:2026-12-17 »), pour ne pas les répéter.
    reminded: Vec<String>,
    /// Langue choisie dans le panneau (absente : langue du système).
    language: Option<Lang>,
    /// Ordre des lignes du panneau choisi par l'utilisateur (vide : ordre par défaut).
    order: Vec<String>,
    /// Lignes masquées par l'utilisateur.
    hidden: Vec<String>,
    /// Lignes masquées par défaut (`DEFAULT_HIDDEN`) que l'utilisateur a affichées.
    shown: Vec<String>,
    /// Pays affichés dans la ligne des écarts de taux (ex. « spread_fr ») ; vide : choix par défaut.
    spreads: Vec<String>,
    /// Pays affichés dans la ligne des taux à 10 ans par pays (ex. « yield_fr ») ; vide : choix par défaut.
    yields: Vec<String>,
    /// Pays choisi pour chaque indicateur « zone euro ou par pays » (ex. « hicp » → « fr ») ;
    /// absent : zone euro.
    countries: BTreeMap<String, String>,
    /// Écran d'accueil déjà validé (« C'est parti ») : il ne s'affiche qu'au premier lancement.
    welcomed: bool,
    /// Taille de la fenêtre « Conjoncture » (points), retenue à sa fermeture.
    desk_size: Option<(f64, f64)>,
}

impl Default for Prefs {
    fn default() -> Self {
        Self {
            notifications: true,
            reminded: Vec::new(),
            language: None,
            order: Vec::new(),
            hidden: Vec::new(),
            shown: Vec::new(),
            spreads: Vec::new(),
            yields: Vec::new(),
            countries: BTreeMap::new(),
            welcomed: false,
            desk_size: None,
        }
    }
}

/// Nombre de rappels déjà envoyés gardés en mémoire (largement plus d'un an).
const MAX_REMINDED: usize = 60;

/// Indicateurs calculés par Glaux à partir des séries BCE (après les séries BCE, dans cet ordre).
/// - « real_rate » : taux réel = taux de dépôt − inflation (mensuel) ;
/// - « slope » : pente 2-10 ans = taux AAA à 10 ans − taux AAA à 2 ans (quotidien, en pb) ;
/// - « spread_xx » : écart de taux à 10 ans avec l'Allemagne (mensuel), affichés ensemble
///   dans le panneau (groupe « spreads », 3 pays au choix parmi 7).
const DERIVED: [(&str, Frequency); 9] = [
    ("real_rate", Frequency::Monthly),
    ("slope", Frequency::Daily),
    ("spread_fr", Frequency::Monthly),
    ("spread_it", Frequency::Monthly),
    ("spread_es", Frequency::Monthly),
    ("spread_gr", Frequency::Monthly),
    ("spread_pt", Frequency::Monthly),
    ("spread_be", Frequency::Monthly),
    ("spread_nl", Frequency::Monthly),
];

/// Lignes masquées tant que l'utilisateur ne les affiche pas (écran « Indicateurs affichés ») :
/// 9 lignes par défaut, l'essentiel sans faire défiler le panneau. €STR (proche du taux de
/// dépôt), taux à 10 ans par pays (les écarts avec l'Allemagne disent l'essentiel) et pente
/// 2-10 ans (visible sur la ligne de la courbe) : masqués depuis la v0.6. Rubrique
/// « États-Unis » (v0.8) : masquée, à afficher au besoin.
const DEFAULT_HIDDEN: [&str; 19] = [
    "us_policy_rate",
    "us_cpi",
    "us_unemployment",
    "us_yield_10y",
    "estr",
    "yields",
    "slope",
    "gdp_yoy",
    "core_inflation",
    "services_inflation",
    "m3",
    "loans_nfc",
    "loans_hh",
    // Eurostat (v0.9) : le climat économique (« esi ») est affiché, les autres au choix.
    "energy_inflation",
    "food_inflation",
    "goods_inflation",
    "consumer_confidence",
    "industry",
    "retail",
];

/// Ordre par défaut de la rubrique « zone euro ou par pays » : prix, activité, emploi, taux.
const COUNTRY_ORDER: [&str; 14] = [
    "hicp",
    "core_inflation",
    "services_inflation",
    "goods_inflation",
    "food_inflation",
    "energy_inflation",
    "gdp_qoq",
    "gdp_yoy",
    "esi",
    "consumer_confidence",
    "industry",
    "retail",
    "unemployment",
    "yields",
];

/// Vrai si une ligne existe aussi par pays : toutes celles d'Eurostat.
fn has_countries(row: &str) -> bool {
    EUROSTAT.iter().any(|def| def.base == row)
}

/// Lignes dont l'utilisateur choisit les pays, avec le choix par défaut :
/// - « yields » : taux à 10 ans par pays (Allemagne, France, Italie) ;
/// - « spreads » : écarts de taux avec l'Allemagne (France, Italie, Espagne).
const CHOOSABLE: [(&str, [&str; 3]); 2] = [
    ("yields", ["yield_de", "yield_fr", "yield_it"]),
    ("spreads", ["spread_fr", "spread_it", "spread_es"]),
];

/// Nombre maximal de pays par ligne (place disponible, trois couleurs de courbe).
pub const MAX_MEMBERS: usize = 3;

/// Tous les membres possibles d'un groupe, dans l'ordre d'affichage (séries BCE, puis calculées).
fn group_members(group: &str) -> impl Iterator<Item = &'static str> + '_ {
    SERIES
        .iter()
        .map(|def| def.id)
        .chain(DERIVED.iter().map(|(id, _)| *id))
        .filter(move |id| group_of(id) == Some(group))
}

/// Pays par défaut d'une ligne à choix (vide pour un groupe inconnu).
fn default_members(group: &str) -> Vec<&'static str> {
    CHOOSABLE
        .iter()
        .find(|(id, _)| *id == group)
        .map(|(_, members)| members.to_vec())
        .unwrap_or_default()
}

/// Pays retenus pour une ligne à choix : identifiants connus, sans doublon, dans l'ordre
/// d'affichage, entre 1 et `MAX_MEMBERS` ; sinon, le choix par défaut.
fn arrange_members(group: &str, chosen: &[String]) -> Vec<&'static str> {
    let picked: Vec<&'static str> = group_members(group)
        .filter(|id| chosen.iter().any(|c| c == id))
        .take(MAX_MEMBERS)
        .collect();
    if picked.is_empty() {
        default_members(group)
    } else {
        picked
    }
}

/// Groupe d'affichage d'un indicateur (plusieurs indicateurs sur une même ligne du panneau) :
/// « yields » (taux à 10 ans par pays), « spreads » (écarts de taux) et « curve » (courbe AAA).
fn group_of(id: &str) -> Option<&'static str> {
    // Taux par pays : « yield_ » suivi d'un code pays (« yield_10y » est le taux zone euro).
    let country = |code: &str| code.len() == 2 && code.bytes().all(|b| b.is_ascii_lowercase());
    if id.starts_with("spread_") {
        Some("spreads")
    } else if id.starts_with("yc_") {
        Some("curve")
    } else if id.strip_prefix("yield_").is_some_and(country) {
        Some("yields")
    } else {
        None
    }
}

/// Échéances de la courbe des taux AAA, de la plus courte à la plus longue.
/// Même ordre que dans src/indicators.ts.
pub const CURVE: [&str; 11] = [
    "yc_3m", "yc_6m", "yc_1y", "yc_2y", "yc_3y", "yc_5y", "yc_7y", "yc_10y", "yc_15y", "yc_20y",
    "yc_30y",
];

/// Lignes du panneau dans l'ordre par défaut, rangées par rubrique (`Section`) : les séries
/// BCE affichées (un groupe, comme la courbe des taux, prend la place de son premier membre),
/// puis les indicateurs calculés par Glaux (les écarts de taux n'occupent qu'une ligne).
pub fn default_rows() -> Vec<&'static str> {
    let mut rows: Vec<&'static str> = Vec::new();
    let candidates = SERIES
        .iter()
        .filter(|def| !US_ROWS.contains(&def.id))
        .filter_map(|def| {
            if def.shown {
                Some(def.id)
            } else {
                group_of(def.id)
            }
        })
        .chain(EUROSTAT.iter().map(|def| def.base))
        .chain(DERIVED.iter().map(|(id, _)| group_of(id).unwrap_or(id)))
        .chain(US_ROWS);
    for row in candidates {
        if !rows.contains(&row) {
            rows.push(row);
        }
    }
    // Tri stable : ordre de SERIES dans chaque rubrique, sauf « par pays » (COUNTRY_ORDER).
    rows.sort_by_key(|row| {
        let place = COUNTRY_ORDER.iter().position(|id| id == row).unwrap_or(0);
        (section_of(row), place)
    });
    rows
}

/// Rubrique d'une ligne du panneau, dans l'ordre d'affichage.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Section {
    /// « Zone euro » : taux de la BCE, marchés, monnaie et crédit (zone euro seulement).
    Euro,
    /// « Zone euro ou par pays » : inflation, chômage (pays au choix), taux 10 ans par pays.
    Country,
    /// « Calculés par Glaux ».
    Derived,
    /// « États-Unis » (v0.8) : comparés à la zone euro.
    Us,
}

/// Rubrique d'une ligne : calculée par Glaux, disponible par pays, ou zone euro seulement.
fn section_of(row: &str) -> Section {
    let derived = DERIVED
        .iter()
        .any(|(id, _)| *id == row || group_of(id) == Some(row));
    if US_ROWS.contains(&row) {
        Section::Us
    } else if derived {
        Section::Derived
    } else if row == "yields" || has_countries(row) {
        Section::Country
    } else {
        Section::Euro
    }
}

/// Pays enregistrés pour une ligne à choix (None : groupe sans choix de pays).
fn chosen_in<'a>(prefs: &'a Prefs, group: &str) -> Option<&'a Vec<String>> {
    match group {
        "spreads" => Some(&prefs.spreads),
        "yields" => Some(&prefs.yields),
        _ => None,
    }
}

/// Une ligne du panneau telle qu'envoyée à l'interface : ordre et visibilité choisis.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct RowView {
    pub id: &'static str,
    /// Rubrique de la ligne (« euro », « country », « derived »).
    pub section: Section,
    pub hidden: bool,
}

/// Range les lignes selon le choix de l'utilisateur :
/// - identifiants inconnus ignorés (fichier modifié à la main, ligne retirée de Glaux) ;
/// - lignes absentes du choix (nouvelles dans une version de Glaux) : à la fin de leur rubrique ;
/// - rubriques toujours dans le même ordre : zone euro, zone euro ou par pays, calculés ;
/// - masquée : choisie comme telle (`hidden`), ou masquée par défaut et pas affichée (`shown`) ;
/// - jamais toutes masquées (sinon le panneau serait vide) : retour à l'affichage par défaut.
fn arrange_rows(order: &[String], hidden: &[String], shown: &[String]) -> Vec<RowView> {
    let listed = |list: &[String], id: &str| list.iter().any(|item| item == id);
    let is_hidden =
        |id: &str| listed(hidden, id) || (DEFAULT_HIDDEN.contains(&id) && !listed(shown, id));
    let rank = |row: &str| order.iter().position(|id| id == row).unwrap_or(usize::MAX);
    let mut rows: Vec<RowView> = default_rows()
        .into_iter()
        .map(|id| RowView {
            id,
            section: section_of(id),
            hidden: is_hidden(id),
        })
        .collect();
    // Tri stable : à rang égal (lignes absentes du choix), l'ordre par défaut est conservé.
    rows.sort_by_key(|row| (row.section, rank(row.id)));
    if rows.iter().all(|row| row.hidden) {
        rows.iter_mut()
            .for_each(|row| row.hidden = DEFAULT_HIDDEN.contains(&row.id));
    }
    rows
}

/// Nom sûr pour un fichier exporté : l'identifiant connu correspondant (série affichée,
/// série d'un pays, indicateur calculé ou groupe), jamais le texte reçu de l'interface.
pub fn export_name(id: &str) -> Option<&'static str> {
    SERIES
        .iter()
        .filter(|def| def.shown)
        .map(|def| def.id)
        .chain(eurostat::ids())
        .chain(US_SERIES.iter().map(|def| def.id))
        .chain(DERIVED.iter().map(|(derived, _)| *derived))
        .chain([
            "yields",
            "spreads",
            "curve",
            "today",
            "calendar",
            "map",
            "sheet",
            "journal",
            "taylor",
            "europe",
            "simulator",
            "banks",
            "debt",
            "time",
        ])
        .find(|known| *known == id)
}

/// Une courbe des taux à une date : un taux par échéance de `CURVE` (None si absent).
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct CurvePoint {
    pub date: String,
    pub values: Vec<Option<f64>>,
}

/// Courbe du jour et courbe de comparaison (`months` plus tôt), pour la vue détail.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct CurveView {
    pub latest: Option<CurvePoint>,
    pub past: Option<CurvePoint>,
}

/// Dernière observation au plus tard à `date` (séries triées par date, format « AAAA-MM-JJ »).
fn on_or_before<'a>(observations: &'a [Observation], date: &str) -> Option<&'a Observation> {
    let end = observations.partition_point(|o| o.date.as_str() <= date);
    end.checked_sub(1).map(|i| &observations[i])
}

/// Courbe à une date : pour chaque échéance, le dernier taux connu à cette date.
fn curve_at(cache: &CacheFile, date: &str) -> CurvePoint {
    CurvePoint {
        date: date.to_string(),
        values: CURVE
            .iter()
            .map(|id| on_or_before(cached(cache, id), date).map(|o| o.value))
            .collect(),
    }
}

/// Courbe du dernier jour publié et celle de `months` mois plus tôt (dernier jour ouvré
/// à cette date). La date de référence est celle du 10 ans AAA.
fn curve_view(cache: &CacheFile, months: u32) -> CurveView {
    let Some(last) = cached(cache, "yc_10y").last() else {
        return CurveView {
            latest: None,
            past: None,
        };
    };
    let past = NaiveDate::parse_from_str(&last.date, "%Y-%m-%d")
        .ok()
        .and_then(|d| d.checked_sub_months(Months::new(months)))
        .and_then(|target| on_or_before(cached(cache, "yc_10y"), &target.to_string()))
        .map(|o| curve_at(cache, &o.date));
    CurveView {
        latest: Some(curve_at(cache, &last.date)),
        past,
    }
}

/// Une série pour l'export Excel (src/excel.rs) : BCE (avec sa clé) ou calculée.
pub struct ExportSeries {
    pub id: &'static str,
    pub observations: Vec<Observation>,
    /// Taux en escalier : valeur en vigueur reportée sur chaque date.
    pub step: bool,
    /// Clé BCE complète (None pour un indicateur calculé par Glaux).
    pub key: Option<String>,
}

/// Un indicateur tel qu'envoyé à l'interface.
#[derive(Clone, Serialize)]
pub struct IndicatorView {
    pub id: &'static str,
    /// Vrai pour un indicateur calculé par Glaux (affiché dans une section à part).
    pub derived: bool,
    /// Groupe affiché sur une seule ligne (ex. « spreads » : écarts France, Italie, Espagne).
    pub group: Option<&'static str>,
    #[serde(flatten)]
    pub summary: Summary,
    /// Mini-courbe : valeurs de la dernière année, à intervalles réguliers.
    pub spark: Vec<f64>,
    /// PIB sur 1 trimestre (« gdp_qoq », « gdp_qoq_fr »…) : croissance sur 1 an du même
    /// trimestre, affichée à la place de la variation (l'écart entre deux taux de croissance
    /// trimestriels parle peu). Absente pour les autres indicateurs.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub annual: Option<Observation>,
}

/// Croissance sur 1 an du même trimestre que le dernier PIB sur 1 trimestre publié.
fn annual_growth(data: &CacheFile, id: &str, latest: Option<&Observation>) -> Option<Observation> {
    let yoy_id = id
        .strip_prefix("gdp_qoq")
        .map(|rest| format!("gdp_yoy{rest}"))?;
    let latest = latest?;
    let (observations, _, _) = series_data(data, &yoy_id)?;
    observations
        .iter()
        .rev()
        .find(|o| o.date == latest.date)
        .cloned()
}

/// Tout ce dont l'interface a besoin pour s'afficher.
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DashboardView {
    pub indicators: Vec<IndicatorView>,
    /// Dernière actualisation complète réussie (millisecondes, format JavaScript).
    pub updated_at: Option<i64>,
    pub refreshing: bool,
    /// Message de la dernière erreur, si la dernière actualisation a échoué.
    pub error: Option<String>,
    /// Lignes du panneau, dans l'ordre choisi, avec celles masquées (écran « Indicateurs affichés »).
    pub rows: Vec<RowView>,
    /// Pays affichés dans chaque ligne à choix (1 à 3) : « yields » → [« yield_de », …],
    /// « spreads » → [« spread_fr », …].
    pub selections: BTreeMap<&'static str, Vec<&'static str>>,
    /// Pays choisi pour les indicateurs « zone euro ou par pays » (ex. « hicp » → « fr ») ;
    /// absent : zone euro.
    pub countries: BTreeMap<&'static str, &'static str>,
    /// Prochaines décisions BCE et inflations flash.
    pub agenda: AgendaView,
    /// Taux de dépôt décidé mais pas encore en vigueur (None : rien en attente).
    pub announced: Option<AnnouncedRate>,
    /// Prévisions pour la zone euro : projections de la BCE, enquête auprès des prévisionnistes.
    pub forecasts: Vec<ForecastSet>,
    /// Notifications activées.
    pub notifications: bool,
    /// Refus ou erreur du système de notifications (Mac), rempli par main.rs.
    pub notification_error: Option<String>,
    /// Langue de l'interface (« fr » ou « en »).
    pub language: Lang,
    /// Version de Glaux installée (ex. « 0.1.0 »), remplie par main.rs.
    pub version: String,
    /// Nouvelle version disponible (ex. « 0.2.0 »), remplie par main.rs.
    pub update: Option<String>,
    /// Mise à jour en cours de téléchargement / d'installation.
    pub updating: bool,
    /// Échec de la dernière tentative de mise à jour.
    pub update_error: Option<String>,
    /// Premier lancement : l'écran d'accueil s'affiche tant qu'il n'a pas été validé.
    pub welcome: bool,
    /// Glaux s'ouvre au démarrage de la session (rempli par main.rs).
    pub autostart: bool,
}

pub struct Store {
    path: PathBuf,
    prefs_path: PathBuf,
    prefs: Mutex<Prefs>,
    agent: ureq::Agent,
    cache: Mutex<CacheFile>,
    /// Calendrier BCE / inflation en vigueur (dates intégrées ou agenda.json publié).
    calendar: Mutex<Calendar>,
    /// Copie locale du dernier agenda.json publié reçu (utilisée hors ligne).
    calendar_path: PathBuf,
    refreshing: AtomicBool,
    last_error: Mutex<Option<String>>,
    /// Dernière actualisation complète et ses requêtes en échec (voir `retry_only`).
    last_attempt: Mutex<Option<Attempt>>,
    /// Dernière demande des données américaines (voir `US_MIN_INTERVAL`).
    us_requested: Mutex<Option<Instant>>,
    /// Analyse écrite pour chaque note macro (« 2026-12 » → texte), dans notes.json.
    notes: Mutex<BTreeMap<String, String>>,
    notes_path: PathBuf,
    /// Historiques longs, lus dans history.json à la première demande (None : pas encore lus).
    long: Mutex<Option<LongHistories>>,
    /// Un seul téléchargement d'historique long à la fois : deux demandes de la même série n'en
    /// font qu'une. À part du verrou `long`, pour lire les autres historiques pendant ce temps.
    long_download: Mutex<()>,
    long_path: PathBuf,
    /// Nouveautés des dernières semaines (« Quoi de neuf »), dans news.json.
    news: Mutex<Vec<News>>,
    news_path: PathBuf,
    /// Prévisions de l'utilisateur, dans journal.json.
    journal: Mutex<Vec<journal::Entry>>,
    journal_path: PathBuf,
    /// Langue du système, utilisée tant que l'utilisateur n'en a pas choisi une.
    system_lang: Lang,
}

/// Remet l'indicateur « actualisation en cours » à faux, même en cas d'erreur.
pub struct RefreshGuard<'a>(&'a AtomicBool);

impl Drop for RefreshGuard<'_> {
    fn drop(&mut self) {
        self.0.store(false, Ordering::SeqCst);
    }
}

impl Store {
    /// Charge le cache s'il existe et s'il est lisible ; sinon, part de zéro.
    /// `system_lang` : langue du système (voir `Lang::system`).
    pub fn load(dir: PathBuf, system_lang: Lang) -> Self {
        let path = dir.join("cache.json");
        let prefs_path = dir.join("prefs.json");
        let prefs = fs::read_to_string(&prefs_path)
            .ok()
            .and_then(|text| serde_json::from_str::<Prefs>(&text).ok())
            .unwrap_or_default();
        let cache = fs::read_to_string(&path)
            .ok()
            .and_then(|text| serde_json::from_str::<CacheFile>(&text).ok())
            .filter(|c| c.version == CACHE_VERSION)
            .unwrap_or_default();
        // Dernier calendrier publié reçu, s'il va plus loin que les dates intégrées.
        let calendar_path = dir.join("agenda.json");
        let calendar = fs::read_to_string(&calendar_path)
            .ok()
            .and_then(|text| Calendar::parse(&text).ok())
            .map(|saved| Calendar::builtin().merged_with(&saved))
            .unwrap_or_else(Calendar::builtin);
        let notes_path = dir.join("notes.json");
        let notes = fs::read_to_string(&notes_path)
            .ok()
            .and_then(|text| serde_json::from_str::<BTreeMap<String, String>>(&text).ok())
            .unwrap_or_default();

        let news_path = dir.join("news.json");
        let news = fs::read_to_string(&news_path)
            .ok()
            .and_then(|text| serde_json::from_str::<Vec<News>>(&text).ok())
            .unwrap_or_default();

        let journal_path = dir.join("journal.json");

        Self {
            journal: Mutex::new(read_journal(&journal_path)),
            journal_path,
            long: Mutex::new(None),
            long_download: Mutex::new(()),
            news: Mutex::new(news),
            news_path,
            long_path: dir.join("history.json"),
            path,
            prefs_path,
            prefs: Mutex::new(prefs),
            agent: ecb::new_agent(),
            cache: Mutex::new(cache),
            calendar: Mutex::new(calendar),
            calendar_path,
            refreshing: AtomicBool::new(false),
            last_error: Mutex::new(None),
            last_attempt: Mutex::new(None),
            us_requested: Mutex::new(None),
            notes: Mutex::new(notes),
            notes_path,
            system_lang,
        }
    }

    /// Vrai si les données ont plus de 6 h, s'il n'y en a jamais eu, ou s'il manque une série
    /// (nouvelle version de Glaux qui suit une série de plus : téléchargée sans attendre 6 h).
    /// Un jour de publication (décision de la BCE, inflation, PIB), dès l'heure prévue.
    pub fn needs_refresh(&self) -> bool {
        let release = self.last_release_check();
        let Ok(cache) = self.cache.lock() else {
            return true;
        };
        let missing = SERIES.iter().any(|def| {
            !cache
                .series
                .iter()
                .any(|s| s.id == def.id && s.key == def.full_key())
        }) || EUROSTAT
            .iter()
            // La zone euro seulement : un pays sans donnée ne relance rien.
            .any(|def| cached(&cache, def.base).is_empty());
        match cache.last_success {
            None => true,
            Some(_) if missing => true,
            Some(t) if release.is_some_and(|check| t < check) => true,
            Some(t) => Utc::now().timestamp() - t > MAX_AGE.as_secs() as i64,
        }
    }

    /// Dernière heure de passage atteinte aujourd'hui (agenda.rs), en secondes Unix.
    fn last_release_check(&self) -> Option<i64> {
        let now = Local::now();
        let check = agenda::last_release_check(&self.calendar(), now.date_naive(), now.time())?;
        Local
            .from_local_datetime(&now.date_naive().and_time(check))
            .earliest()
            .map(|t| t.timestamp())
    }

    /// Une requête BCE : séries reçues, prêtes pour le cache, et séries de `SERIES` absentes
    /// de la réponse (signalées comme erreur ; un pays manquant ne l'est pas).
    fn download_task(
        &self,
        download: &ecb::Download,
        start: NaiveDate,
    ) -> Result<DownloadResult, String> {
        let (received, missing) = usa::fetch(&self.agent, download, start)
            .or_else(|| eurostat::fetch(&self.agent, download, start))
            .unwrap_or_else(|| ecb::fetch_download(&self.agent, download, start))?;
        let series = received
            .into_iter()
            .filter_map(|(id, observations)| {
                Some(CachedSeries {
                    id: id.to_string(),
                    key: ecb::series_info(id)?.key,
                    observations,
                })
            })
            .collect();
        Ok((series, missing))
    }

    /// Une ligne de la rubrique « États-Unis » est affichée.
    pub fn us_shown(&self) -> bool {
        self.rows()
            .iter()
            .any(|row| row.section == Section::Us && !row.hidden)
    }

    /// Rubrique « États-Unis » affichée sans données de la Fed ou du BLS en cache (elle vient
    /// d'être activée) : main.rs lance alors une actualisation.
    pub fn us_missing(&self) -> bool {
        let Ok(cache) = self.cache.lock() else {
            return false;
        };
        let missing = US_SERIES
            .iter()
            .any(|def| cached(&cache, def.id).is_empty());
        drop(cache);
        missing && self.us_shown()
    }

    /// Vrai si les données américaines peuvent être redemandées (voir `US_MIN_INTERVAL`) ;
    /// la demande est alors comptée, qu'elle réussisse ou non.
    fn us_due(&self) -> bool {
        let Ok(mut last) = self.us_requested.lock() else {
            return false;
        };
        if last.is_some_and(|t| t.elapsed() < US_MIN_INTERVAL) {
            return false;
        }
        *last = Some(Instant::now());
        true
    }

    /// Réserve l'actualisation. `None` si une actualisation est déjà en cours.
    pub fn try_begin_refresh(&self) -> Option<RefreshGuard<'_>> {
        self.refreshing
            .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
            .ok()
            .map(|_| RefreshGuard(&self.refreshing))
    }

    /// Télécharge toutes les séries (bloquant : à appeler hors du fil principal).
    /// Une série en échec garde ses anciennes données.
    /// Renvoie les alertes à afficher : changement du taux de dépôt, nouvelle inflation.
    pub fn download_all(&self) -> Vec<Alert> {
        let today = Local::now().date_naive();
        let start = today
            .checked_sub_months(Months::new(HISTORY_MONTHS))
            .unwrap_or(today);

        // Réseau d'abord, sans bloquer le cache (l'interface reste réactive) :
        // `PARALLEL_DOWNLOADS` fils se partagent les requêtes (séries seules ou groupées,
        // voir `ecb::downloads`), chacun prend la suivante libre.
        let mut plan = ecb::downloads();
        plan.extend(eurostat::downloads());
        // Fed de New York et BLS : seulement si une ligne « États-Unis » est affichée (sinon
        // Glaux ne se connecte qu'à la BCE et à GitHub).
        if self.us_shown() && self.us_due() {
            plan.extend(usa::downloads());
        }
        // La BCE n'a pas répondu à tout il y a quelques minutes : seulement ce qui manque.
        let now = Utc::now().timestamp();
        let release = self.last_release_check();
        let retry = self
            .last_attempt
            .lock()
            .ok()
            .and_then(|last| retry_only(last.as_ref(), release, now));
        if let Some(names) = &retry {
            plan.retain(|d| names.contains(&d.name) || d.name.starts_with("us_"));
        }
        let mut failed: Vec<&'static str> = Vec::new();
        let tasks = plan.len();
        let next = AtomicUsize::new(0);
        let (mut results, extras): (Vec<NumberedResult>, Extras) = std::thread::scope(|scope| {
            let extras = scope.spawn(|| self.download_extras(today));
            let workers: Vec<_> = (0..PARALLEL_DOWNLOADS)
                .map(|_| {
                    scope.spawn(|| {
                        let mut done = Vec::new();
                        loop {
                            let i = next.fetch_add(1, Ordering::SeqCst);
                            if i >= tasks {
                                break;
                            }
                            done.push((i, self.download_task(&plan[i], start)));
                        }
                        done
                    })
                })
                .collect();
            let results = workers
                .into_iter()
                .flat_map(|worker| worker.join().unwrap_or_default())
                .collect();
            (results, extras.join().unwrap_or_default())
        });
        results.sort_by_key(|(i, _)| *i);

        let mut fresh = Vec::new();
        let mut errors = Vec::new();
        for (i, result) in results {
            match result {
                Ok((series, missing)) => {
                    fresh.extend(series);
                    errors.extend(
                        missing
                            .iter()
                            .map(|id| format!("{id} : absente de la réponse")),
                    );
                }
                // États-Unis : échec discret (anciennes données gardées, rien dans le panneau).
                Err(e) if plan[i].name.starts_with("us_") => {
                    eprintln!(
                        "Données américaines non mises à jour ({}) : {e}",
                        plan[i].name
                    )
                }
                Err(e) => {
                    failed.push(plan[i].name);
                    errors.push(format!("{} : {e}", plan[i].name));
                }
            }
        }

        if let Ok(mut last) = self.last_attempt.lock() {
            let full_at = match (&retry, last.as_ref()) {
                (Some(_), Some(previous)) => previous.full_at,
                _ => now,
            };
            *last = Some(Attempt { full_at, failed });
        }

        // Calendrier publié (agenda.json sur GitHub) : facultatif, une erreur n'est pas signalée.
        if let Err(e) = self.refresh_calendar() {
            eprintln!("Calendrier publié non mis à jour : {e}");
        }

        let lang = self.lang();
        let mut alerts = Vec::new();
        let mut news = Vec::new();
        if let Ok(mut cache) = self.cache.lock() {
            // Dernières valeurs connues AVANT la mise à jour (aucune au tout premier lancement :
            // pas d'alerte pour des données que l'utilisateur n'avait jamais vues).
            let previous_rate = cached(&cache, "deposit_rate").last().cloned();
            let previous_inflation = cached(&cache, "hicp").last().cloned();
            let previous_gdp = cached(&cache, "gdp_qoq").last().cloned();

            cache.version = CACHE_VERSION;
            for series in &fresh {
                news.extend(series_news(&cache, series, now));
            }
            for series in fresh {
                cache.series.retain(|s| s.id != series.id);
                cache.series.push(series);
            }

            // Taux annoncé (avant sa date d'effet) : alerte à la première lecture. Quand il entre
            // en vigueur dans la série, l'alerte habituelle ne le répète pas.
            let already_known = cache.announced.clone();
            if let Some(announced) = extras.announced {
                cache.announced = Some(announced);
            }
            let current = cached(&cache, "deposit_rate");
            if let (Some(old), Some(new)) = (previous_rate, current.last()) {
                let told = already_known
                    .as_ref()
                    .is_some_and(|a| (a.value - new.value).abs() < 1e-9);
                if !told {
                    alerts.extend(rate_change_alert(&old, new, lang));
                }
                let pending = key_rates::pending(cache.announced.as_ref(), current);
                if let Some(announced) = pending.filter(|a| already_known.as_ref() != Some(*a)) {
                    alerts.extend(announced_rate_alert(new, announced, lang));
                    news.push(News {
                        at: now,
                        kind: NewsKind::Announced,
                        id: "deposit_rate".into(),
                        date: announced.effective.clone(),
                        value: Some(announced.value),
                        previous: Some(new.value),
                    });
                }
            }
            if let Some(sets) = extras.forecasts {
                // Une source en échec garde ses anciennes prévisions.
                for set in sets {
                    let known = cache.forecasts.iter().find(|old| old.source == set.source);
                    if known.is_some_and(|old| old.edition != set.edition) {
                        news.push(News {
                            at: now,
                            kind: NewsKind::Forecast,
                            id: set.source.id().into(),
                            date: set.edition.clone(),
                            value: None,
                            previous: None,
                        });
                    }
                    cache.forecasts.retain(|old| old.source != set.source);
                    cache.forecasts.push(set);
                }
                cache.forecasts.sort_by_key(|set| set.source as u8);
                if extras.forecasts_complete {
                    cache.forecasts_at = Some(Utc::now().timestamp());
                }
            }
            if let Some(old) = previous_inflation {
                alerts.extend(new_inflation_alert(&old, cached(&cache, "hicp"), lang));
            }
            if let Some(old) = previous_gdp {
                let annual = cached(&cache, "gdp_yoy").last();
                alerts.extend(new_gdp_alert(&old, cached(&cache, "gdp_qoq"), annual, lang));
            }
            if errors.is_empty() {
                cache.last_success = Some(Utc::now().timestamp());
            }
            if let Err(e) = self.save(&cache) {
                errors.push(format!("enregistrement du cache impossible : {e}"));
            }
        }

        self.add_news(news, now);
        // Résultat des prévisions noté dès la publication, même fenêtre fermée.
        if let Err(e) = self.journal(Local::now().date_naive()) {
            eprintln!("Journal de prévisions non mis à jour : {e}");
        }

        if let Ok(mut last_error) = self.last_error.lock() {
            *last_error = (!errors.is_empty()).then(|| errors.join(" ; "));
        }
        alerts
    }

    /// Compléments d'une actualisation, sans message d'erreur dans le panneau (anciennes données
    /// gardées) : taux annoncé dans les jours qui suivent une décision, prévisions une fois par
    /// jour (et de nouveau après une décision, jour où la BCE publie ses projections).
    fn download_extras(&self, today: NaiveDate) -> Extras {
        let mut extras = Extras::default();
        let decision = key_rates::recent_decision(&self.calendar(), today);
        if let Some(decided) = decision {
            match key_rates::fetch(&self.agent, decided) {
                Ok(announced) => extras.announced = announced,
                Err(e) => eprintln!("Taux annoncé non lu : {e}"),
            }
        }
        let forecasts_at = self.cache.lock().ok().and_then(|cache| cache.forecasts_at);
        let after_decision = (decision == Some(today))
            .then(|| self.last_release_check())
            .flatten();
        let due = forecasts_at.is_none_or(|t| {
            Utc::now().timestamp() - t > FORECASTS_MAX_AGE_SECS
                || after_decision.is_some_and(|check| t < check)
        });
        if due {
            let (sets, errors) = forecasts::fetch(&self.agent, today);
            extras.forecasts_complete = errors.is_empty();
            for e in errors {
                eprintln!("Prévisions non mises à jour : {e}");
            }
            extras.forecasts = (!sets.is_empty()).then_some(sets);
        }
        extras
    }

    /// Taille de la fenêtre « Conjoncture » à sa dernière fermeture.
    pub fn desk_size(&self) -> Option<(f64, f64)> {
        self.prefs.lock().ok().and_then(|p| p.desk_size)
    }

    pub fn set_desk_size(&self, width: f64, height: f64) -> Result<(), String> {
        let mut prefs = self.prefs.lock().map_err(|_| "préférences indisponibles")?;
        prefs.desk_size = Some((width.round(), height.round()));
        self.save_prefs(&prefs)
    }

    /// Notifications activées ?
    pub fn notifications_enabled(&self) -> bool {
        self.prefs.lock().map(|p| p.notifications).unwrap_or(true)
    }

    /// Active ou désactive les notifications (enregistré dans prefs.json).
    /// Écran d'accueil déjà validé ?
    pub fn welcomed(&self) -> bool {
        self.prefs.lock().map(|p| p.welcomed).unwrap_or(true)
    }

    /// Fin de l'écran d'accueil : alertes choisies, accueil marqué comme vu.
    pub fn finish_welcome(&self, notifications: bool) -> Result<(), String> {
        let mut prefs = self.prefs.lock().map_err(|_| "préférences indisponibles")?;
        prefs.notifications = notifications;
        prefs.welcomed = true;
        self.save_prefs(&prefs)
    }

    pub fn set_notifications(&self, enabled: bool) -> Result<(), String> {
        let mut prefs = self.prefs.lock().map_err(|_| "préférences indisponibles")?;
        prefs.notifications = enabled;
        self.save_prefs(&prefs)
    }

    /// Langue de Glaux : celle choisie dans le panneau, sinon celle du système.
    pub fn lang(&self) -> Lang {
        self.prefs
            .lock()
            .ok()
            .and_then(|p| p.language)
            .unwrap_or(self.system_lang)
    }

    /// Change la langue (enregistré dans prefs.json).
    pub fn set_language(&self, lang: Lang) -> Result<(), String> {
        let mut prefs = self.prefs.lock().map_err(|_| "préférences indisponibles")?;
        prefs.language = Some(lang);
        self.save_prefs(&prefs)
    }

    /// Lignes du panneau : ordre et visibilité choisis par l'utilisateur.
    pub fn rows(&self) -> Vec<RowView> {
        match self.prefs.lock() {
            Ok(prefs) => arrange_rows(&prefs.order, &prefs.hidden, &prefs.shown),
            Err(_) => arrange_rows(&[], &[], &[]),
        }
    }

    /// Enregistre l'ordre des lignes et celles masquées (prefs.json).
    /// `hidden` : toutes les lignes masquées à l'écran. Refuse de tout masquer.
    pub fn set_layout(&self, order: &[String], hidden: &[String]) -> Result<(), String> {
        let defaults = default_rows();
        if defaults.iter().all(|id| hidden.iter().any(|h| h == id)) {
            return Err("au moins un indicateur doit rester affiché".into());
        }
        // Tout ce qui n'est pas dans `hidden` est affiché, lignes masquées par défaut comprises.
        let shown: Vec<String> = DEFAULT_HIDDEN.iter().map(|id| id.to_string()).collect();
        let rows = arrange_rows(order, hidden, &shown);
        let mut prefs = self.prefs.lock().map_err(|_| "préférences indisponibles")?;
        // Ordre d'origine : rien d'enregistré, pour qu'une ligne ajoutée par une future
        // version de Glaux prenne sa place prévue.
        let default_order = rows.iter().map(|row| row.id).eq(defaults);
        prefs.order = if default_order {
            Vec::new()
        } else {
            rows.iter().map(|row| row.id.to_string()).collect()
        };
        // Écart avec l'affichage par défaut seulement : masquées d'habitude affichées (`shown`),
        // affichées d'habitude masquées (`hidden`).
        prefs.hidden = rows
            .iter()
            .filter(|row| row.hidden && !DEFAULT_HIDDEN.contains(&row.id))
            .map(|row| row.id.to_string())
            .collect();
        prefs.shown = rows
            .iter()
            .filter(|row| !row.hidden && DEFAULT_HIDDEN.contains(&row.id))
            .map(|row| row.id.to_string())
            .collect();
        self.save_prefs(&prefs)
    }

    /// « Par défaut » : ordre d'origine, lignes habituelles, pays par défaut.
    pub fn reset_layout(&self) -> Result<(), String> {
        let mut prefs = self.prefs.lock().map_err(|_| "préférences indisponibles")?;
        prefs.order.clear();
        prefs.hidden.clear();
        prefs.shown.clear();
        prefs.spreads.clear();
        prefs.yields.clear();
        prefs.countries.clear();
        self.save_prefs(&prefs)
    }

    /// Pays choisi pour chaque indicateur « zone euro ou par pays » (absent : zone euro).
    pub fn countries(&self) -> BTreeMap<&'static str, &'static str> {
        let Ok(prefs) = self.prefs.lock() else {
            return BTreeMap::new();
        };
        EUROSTAT
            .iter()
            .filter_map(|def| {
                let chosen = prefs.countries.get(def.base)?;
                let country = COUNTRIES.iter().find(|c| *c == chosen)?;
                Some((def.base, *country))
            })
            .collect()
    }

    /// Choisit le pays d'un indicateur (`None` : zone euro). Refuse un indicateur ou un
    /// pays inconnu.
    pub fn set_country(&self, row: &str, country: Option<&str>) -> Result<(), String> {
        if !has_countries(row) {
            return Err(format!("indicateur sans choix de pays : {row}"));
        }
        if country.is_some_and(|c| !COUNTRIES.contains(&c)) {
            return Err("pays inconnu".into());
        }
        let mut prefs = self.prefs.lock().map_err(|_| "préférences indisponibles")?;
        match country {
            Some(c) => prefs.countries.insert(row.to_string(), c.to_string()),
            None => prefs.countries.remove(row),
        };
        self.save_prefs(&prefs)
    }

    /// Pays affichés dans chaque ligne à choix (« yields », « spreads »).
    pub fn selections(&self) -> BTreeMap<&'static str, Vec<&'static str>> {
        let prefs = self.prefs.lock().ok();
        CHOOSABLE
            .iter()
            .map(|(group, _)| {
                let chosen = prefs
                    .as_deref()
                    .and_then(|p| chosen_in(p, group))
                    .map(Vec::as_slice)
                    .unwrap_or_default();
                (*group, arrange_members(group, chosen))
            })
            .collect()
    }

    /// Choisit les pays d'une ligne (1 à `MAX_MEMBERS`, identifiants connus de ce groupe).
    pub fn set_selection(&self, group: &str, chosen: &[String]) -> Result<(), String> {
        let known = chosen
            .iter()
            .filter(|id| group_members(group).any(|m| m == id.as_str()))
            .count();
        if known == 0 || known > MAX_MEMBERS {
            return Err(format!("choisir entre 1 et {MAX_MEMBERS} pays"));
        }
        let members: Vec<String> = arrange_members(group, chosen)
            .into_iter()
            .map(str::to_string)
            .collect();
        let mut prefs = self.prefs.lock().map_err(|_| "préférences indisponibles")?;
        match group {
            "spreads" => prefs.spreads = members,
            "yields" => prefs.yields = members,
            _ => return Err(format!("ligne sans choix de pays : {group}")),
        }
        self.save_prefs(&prefs)
    }

    /// Courbe des taux du jour et celle de `months` mois plus tôt (1 à 5 ans).
    pub fn curve(&self, months: u32) -> CurveView {
        let months = months.clamp(1, MAX_DETAIL_MONTHS);
        match self.cache.lock() {
            Ok(cache) => curve_view(&cache, months),
            Err(_) => CurveView {
                latest: None,
                past: None,
            },
        }
    }

    /// Calendrier BCE / inflation en vigueur.
    pub fn calendar(&self) -> Calendar {
        self.calendar
            .lock()
            .map(|c| c.clone())
            .unwrap_or_else(|_| Calendar::builtin())
    }

    /// Récupère le calendrier publié sur GitHub (agenda.json) ; s'il est valide, il est gardé
    /// en copie locale et remplace, liste par liste, les dates qui vont moins loin.
    /// En cas d'échec, le calendrier en vigueur ne change pas (rien n'est signalé : les
    /// dates intégrées suffisent).
    pub fn refresh_calendar(&self) -> Result<(), String> {
        let text = agenda::fetch_remote(&self.agent)?;
        let remote = Calendar::parse(&text)?;
        if let Some(dir) = self.calendar_path.parent() {
            fs::create_dir_all(dir).map_err(|e| e.to_string())?;
        }
        fs::write(&self.calendar_path, &text).map_err(|e| e.to_string())?;
        if let Ok(mut calendar) = self.calendar.lock() {
            *calendar = Calendar::builtin().merged_with(&remote);
        }
        Ok(())
    }

    /// Rappels du jour J à envoyer maintenant, chacun une seule fois (même après un redémarrage).
    pub fn take_due_reminders(&self, today: NaiveDate, now: NaiveTime) -> Vec<Alert> {
        let lang = self.lang();
        let Ok(mut prefs) = self.prefs.lock() else {
            return Vec::new();
        };
        let calendar = self.calendar();
        let fresh: Vec<_> = due_reminders(&calendar, today, now, lang)
            .into_iter()
            .filter(|r| !prefs.reminded.contains(&r.key))
            .collect();
        if fresh.is_empty() {
            return Vec::new();
        }
        prefs.reminded.extend(fresh.iter().map(|r| r.key.clone()));
        let excess = prefs.reminded.len().saturating_sub(MAX_REMINDED);
        prefs.reminded.drain(..excess);
        let _ = self.save_prefs(&prefs);
        fresh.into_iter().map(|r| r.alert).collect()
    }

    fn save_prefs(&self, prefs: &Prefs) -> Result<(), String> {
        if let Some(dir) = self.prefs_path.parent() {
            fs::create_dir_all(dir).map_err(|e| e.to_string())?;
        }
        let json = serde_json::to_string_pretty(prefs).map_err(|e| e.to_string())?;
        fs::write(&self.prefs_path, json).map_err(|e| e.to_string())
    }

    /// Écrit le cache dans un fichier temporaire puis le renomme :
    /// un arrêt brutal ne laisse jamais un cache.json à moitié écrit.
    fn save(&self, cache: &CacheFile) -> Result<(), String> {
        write_json(&self.path, cache)
    }

    /// Historique d'un indicateur pour la vue détail. Au-delà de 5 ans (« 10 ans », « Max »),
    /// l'historique long est d'abord téléchargé s'il manque (bloquant : hors du fil principal).
    /// `until` : fin de la période (« 2026-11 »), pour comparer deux séries sur la même
    /// fenêtre ; None : dernière donnée de la série.
    pub fn history(
        &self,
        id: &str,
        months: u32,
        today: NaiveDate,
        until: Option<&str>,
    ) -> Result<Vec<Observation>, String> {
        if months > MAX_DETAIL_MONTHS {
            return self.long_history(id, months, today, until.and_then(parse_period));
        }
        let cache = self
            .cache
            .lock()
            .map_err(|_| "cache indisponible".to_string())?;
        chart_points(
            &cache,
            id,
            months.clamp(1, MAX_DETAIL_MONTHS),
            today,
            until.and_then(parse_period),
        )
    }

    /// Historique au-delà de 5 ans : historiques longs des séries utiles (deux pour un indicateur
    /// calculé), prolongés par les données à jour, puis même calcul que la vue habituelle.
    fn long_history(
        &self,
        id: &str,
        months: u32,
        today: NaiveDate,
        until: Option<NaiveDate>,
    ) -> Result<Vec<Observation>, String> {
        let sources = source_series(id).ok_or_else(|| format!("indicateur inconnu : {id}"))?;
        let long = self.long_series(&sources)?;
        let cache = self
            .cache
            .lock()
            .map_err(|_| "cache indisponible".to_string())?;
        let merged = CacheFile {
            series: long
                .into_iter()
                .map(|mut series| {
                    series.observations =
                        extend_history(series.observations, cached(&cache, &series.id));
                    series
                })
                .collect(),
            ..CacheFile::default()
        };
        drop(cache);
        chart_points(&merged, id, months.min(MAX_LONG_MONTHS), today, until)
    }

    /// Carte de conjoncture de la zone euro ou d'un pays (`country` : « fr »), depuis les données
    /// en cache et les historiques longs déjà téléchargés. Sans réseau.
    pub fn map(&self, country: Option<&str>) -> Result<MapView, String> {
        let country = known_country(country)?;
        let rows = conjuncture::map_rows(country);
        let merged = self.merged(
            rows.iter()
                .filter_map(|(_, id)| source_series(id))
                .flatten(),
        )?;

        let data: Vec<_> = rows
            .iter()
            .filter_map(|(theme, id)| Some((*theme, id.as_str(), series_data(&merged, id)?)))
            .collect();
        let monthly = data
            .iter()
            .filter(|(_, _, (_, frequency, _))| *frequency == Frequency::Monthly)
            .map(|(_, _, (observations, _, _))| observations.as_ref());
        let Some(last) = conjuncture::last_month(monthly) else {
            return Ok(MapView {
                country: country.map(str::to_string),
                months: Vec::new(),
                rows: Vec::new(),
            });
        };
        let rows = data
            .into_iter()
            .map(|(theme, id, (observations, frequency, step))| {
                let values = conjuncture::by_month(&observations, frequency, step, last);
                conjuncture::map_row(id, theme, &values, frequency, last)
            })
            .collect();
        Ok(MapView {
            country: country.map(str::to_string),
            months: conjuncture::map_columns(last),
            rows,
        })
    }

    /// Séries demandées, prolongées vers le passé quand leur historique long est là (sans réseau).
    fn merged(&self, ids: impl Iterator<Item = &'static str>) -> Result<CacheFile, String> {
        let known = self.long_on_disk();
        let cache = self
            .cache
            .lock()
            .map_err(|_| "cache indisponible".to_string())?;
        let mut merged = CacheFile::default();
        for id in ids {
            if merged.series.iter().any(|s| s.id == id) {
                continue;
            }
            let Some(key) = ecb::series_info(id).map(|info| info.key) else {
                continue;
            };
            let recent = cached(&cache, id);
            let observations = match known.get(id).filter(|long| long.key == key) {
                Some(long) => extend_history(long.observations.clone(), recent),
                None => recent.to_vec(),
            };
            merged.series.push(CachedSeries {
                id: id.to_string(),
                key,
                observations,
            });
        }
        Ok(merged)
    }

    /// Télécharge les historiques longs qui manquent à la carte (référence de 10 ans), puis la
    /// renvoie. Bloquant : hors du fil principal. Eurostat d'abord (rapide), la BCE ensuite si
    /// `all` ; au premier échec, on s'arrête : la carte garde 5 ans de référence pour le reste.
    pub fn complete_map(&self, country: Option<&str>, all: bool) -> Result<MapView, String> {
        let known = known_country(country)?;
        let sources: Vec<&'static str> = conjuncture::map_rows(known)
            .iter()
            .filter_map(|(_, id)| source_series(id))
            .flatten()
            .collect();
        self.complete_sources(sources, all);
        self.map(country)
    }

    /// Règle de Taylor : chiffres mensuels de la zone euro sur 10 ans. `complete` : télécharge
    /// d'abord les historiques qui manquent (Some(false) : Eurostat, Some(true) : BCE aussi).
    pub fn taylor(&self, complete: Option<bool>) -> Result<taylor::TaylorView, String> {
        if let Some(all) = complete {
            self.complete_sources(taylor::SOURCES.to_vec(), all);
        }
        let merged = self.merged(taylor::SOURCES.into_iter())?;
        let deposit = cached(&merged, "deposit_rate");
        let announced = {
            let cache = self.cache.lock().map_err(|_| "cache indisponible")?;
            cache.announced.clone()
        };
        // Taux décidé, pas encore appliqué : c'est lui qu'on compare à la règle.
        let current = match key_rates::pending(announced.as_ref(), deposit) {
            Some(rate) => Some(Observation {
                date: rate.effective.clone(),
                value: rate.value,
            }),
            None => deposit.last().cloned(),
        };
        Ok(taylor::view(|id| cached(&merged, id), current))
    }

    /// Séries de la zone euro utiles aux projections (projections.rs) : chiffres à jour.
    pub fn outlook(
        &self,
        editions: Vec<Edition>,
        today: NaiveDate,
    ) -> Result<projections::Outlook, String> {
        let cache = self.cache.lock().map_err(|_| "cache indisponible")?;
        let series = |id: &str| cached(&cache, id);
        Ok(projections::outlook(
            editions,
            &self.calendar(),
            today,
            series,
        ))
    }

    /// Écran « Banques centrales » : `world`, les taux reçus de la BRI (None : pas encore, ou
    /// injoignable). `complete` : télécharge d'abord 10 ans de taux de dépôt s'ils manquent.
    pub fn banks(
        &self,
        world: Option<Dated<Vec<Bank>>>,
        complete: bool,
    ) -> Result<BanksView, String> {
        if complete {
            self.complete_sources(vec!["deposit_rate"], true);
        }
        let merged = self.merged(["deposit_rate", "yc_2y", "yc_10y"].into_iter())?;
        let deposit = cached(&merged, "deposit_rate");
        let announced = {
            let cache = self.cache.lock().map_err(|_| "cache indisponible")?;
            cache.announced.clone()
        };
        let pending = key_rates::pending(announced.as_ref(), deposit);
        let (at, world) = world.map_or((None, Vec::new()), |w| (Some(w.at), w.data));
        Ok(BanksView {
            at,
            banks: central_banks::ecb(deposit, pending)
                .into_iter()
                .chain(world)
                .collect(),
            reactions: central_banks::reactions(
                &self.calendar(),
                deposit,
                announced.as_ref(),
                cached(&merged, "yc_2y"),
                cached(&merged, "yc_10y"),
            ),
        })
    }

    /// Dernier mois d'inflation connu (« 2026-11 »).
    pub fn latest_inflation(&self) -> Option<String> {
        let cache = self.cache.lock().ok()?;
        Some(cached(&cache, "hicp").last()?.date.clone())
    }

    /// Écran « Aujourd'hui » : zone euro et chiffres inhabituels de tous les pays. `complete` :
    /// comme pour `taylor`.
    pub fn today(&self, complete: Option<bool>, today: NaiveDate) -> Result<TodayView, String> {
        let mut ids: Vec<String> = Vec::new();
        for country in std::iter::once(None).chain(COUNTRIES.into_iter().map(Some)) {
            ids.extend(conjuncture::map_rows(country).into_iter().map(|(_, id)| id));
        }
        ids.extend(today::ROWS.map(String::from));
        ids.sort();
        ids.dedup();
        let sources: Vec<&'static str> = ids
            .iter()
            .filter_map(|id| source_series(id))
            .flatten()
            .collect();
        if let Some(all) = complete {
            self.complete_sources(sources.clone(), all);
        }
        let merged = self.merged(sources.into_iter())?;
        let announced = {
            let cache = self.cache.lock().map_err(|_| "cache indisponible")?;
            key_rates::pending(cache.announced.as_ref(), cached(&cache, "deposit_rate")).cloned()
        };
        let monthly = |id: &str| {
            let (observations, frequency, step) = series_data(&merged, id)?;
            let values = conjuncture::by_month(&observations, frequency, step, today);
            (!values.is_empty()).then_some((observations, values, frequency, step))
        };
        let rows = today::ROWS
            .iter()
            .filter_map(|id| {
                let (observations, values, frequency, step) = monthly(id)?;
                let mut latest = observations.last()?.clone();
                let previous = if step {
                    // Taux directeur : décidé, pas encore appliqué ; « avant », le palier précédent.
                    if let Some(rate) = announced.as_ref().filter(|_| *id == "deposit_rate") {
                        latest = Observation {
                            date: rate.effective.clone(),
                            value: rate.value,
                        };
                    }
                    let other = |o: &&Observation| (o.value - latest.value).abs() > 1e-9;
                    observations.iter().rev().find(other).cloned()
                } else if frequency == Frequency::Daily {
                    let before = parse_period(&latest.date)?.checked_sub_months(Months::new(1))?;
                    on_or_before(&observations, &before.to_string()).cloned()
                } else {
                    observations.iter().rev().nth(1).cloned()
                };
                today::row(id, &values, frequency, latest, previous)
            })
            .collect();
        // PIB sur 1 an : la même information que sur 1 trimestre, comptée une fois.
        let series: Vec<(String, Vec<Observation>)> = ids
            .into_iter()
            .filter(|id| id != "gdp_yoy")
            .filter_map(|id| Some((id.clone(), monthly(&id)?.1)))
            .collect();
        let (unusual, extreme, compared) = today::unusual(&series, today);
        Ok(TodayView {
            rows,
            unusual,
            extreme,
            compared,
        })
    }

    /// Télécharge les historiques longs qui manquent : Eurostat, puis la BCE si `all`. Un échec
    /// n'est pas bloquant ; au deuxième, on s'arrête.
    fn complete_sources(&self, mut sources: Vec<&'static str>, all: bool) {
        let from_eurostat = |id: &str| eurostat::ids().any(|e| e == id);
        sources.sort_by_key(|id| long_download_rank(id)); // tri stable
        sources.dedup();
        let mut failures = 0;
        for id in sources.iter().filter(|id| all || from_eurostat(id)) {
            if let Err(e) = self.long_series(&[id]) {
                eprintln!("Conjoncture, historique incomplet ({id}) : {e}");
                failures += 1;
                if failures == MAX_LONG_FAILURES {
                    break;
                }
            }
        }
    }

    /// Fiche d'un pays (ou de la zone euro), depuis le cache.
    /// `compare` : pays de comparaison (None : la zone euro).
    pub fn sheet(&self, country: Option<&str>, compare: Option<&str>) -> Result<SheetView, String> {
        let country = known_country(country)?;
        let compare = known_country(compare)?;
        let cache = self
            .cache
            .lock()
            .map_err(|_| "cache indisponible".to_string())?;
        let get = |id: &str| {
            series_data(&cache, id)
                .map(|(observations, _, _)| observations.into_owned())
                .unwrap_or_default()
        };
        Ok(conjuncture::sheet(country, compare, &get))
    }

    /// Nouveautés récentes, la dernière en premier.
    pub fn news(&self) -> Vec<News> {
        self.news.lock().map(|n| n.clone()).unwrap_or_default()
    }

    fn add_news(&self, mut found: Vec<News>, now: i64) {
        if found.is_empty() {
            return;
        }
        let Ok(mut news) = self.news.lock() else {
            return;
        };
        found.append(&mut news);
        *news = conjuncture::keep_recent(found, now);
        if let Err(e) = write_json(&self.news_path, &*news) {
            eprintln!("Nouveautés non enregistrées : {e}");
        }
    }

    /// Journal de prévisions à jour : le résultat des périodes publiées depuis est enregistré.
    pub fn journal(&self, today: NaiveDate) -> Result<JournalView, String> {
        self.with_journal(today, |_, _| Ok(false))
    }

    /// Ajoute une prévision (`target` : série et période). Refusé si les données ont plus d'un
    /// jour : le chiffre à prévoir est peut-être déjà publié. L'erreur est alors « stale ».
    pub fn add_forecast(
        &self,
        target: (&str, &str),
        value: f64,
        reason: &str,
        today: NaiveDate,
    ) -> Result<JournalView, String> {
        let now = Utc::now().timestamp();
        if self
            .last_success()
            .is_none_or(|t| now - t > MAX_FORECAST_DATA_AGE)
        {
            return Err("stale".into());
        }
        self.with_journal(today, |entries, choices| {
            let entry = journal::new_entry(entries, choices, target, value, reason, today)?;
            entries.push(entry);
            Ok(true)
        })
    }

    /// Supprime une prévision du jour ; les autres restent, pour un bilan honnête.
    pub fn remove_forecast(&self, id: u32, today: NaiveDate) -> Result<JournalView, String> {
        self.with_journal(today, |entries, _| {
            let index = entries
                .iter()
                .position(|e| e.id == id && journal::removable(e, today))
                .ok_or("prévision déjà figée")?;
            entries.remove(index);
            Ok(true)
        })
    }

    /// Note les résultats arrivés, applique `change` (vrai : quelque chose a changé), enregistre
    /// et renvoie la vue. Si l'enregistrement échoue, le journal en mémoire ne change pas.
    fn with_journal(
        &self,
        today: NaiveDate,
        change: impl FnOnce(&mut Vec<journal::Entry>, &[journal::Choice]) -> Result<bool, String>,
    ) -> Result<JournalView, String> {
        let decisions = self.calendar().ecb;
        let mut saved = self.journal.lock().map_err(|_| "journal indisponible")?;
        let mut entries = saved.clone();
        let (settled, choices) = {
            let cache = self
                .cache
                .lock()
                .map_err(|_| "cache indisponible".to_string())?;
            let get = |id: &str| {
                series_data(&cache, id)
                    .map(|(observations, frequency, _)| (observations.into_owned(), frequency))
            };
            let pending =
                key_rates::pending(cache.announced.as_ref(), cached(&cache, "deposit_rate"));
            (
                // Le taux annoncé vaut résultat, même une fois entré en vigueur.
                journal::settle(&mut entries, &get, cache.announced.as_ref(), today),
                journal::choices(&get, &decisions, pending, today),
            )
        };
        if change(&mut entries, &choices)? || settled {
            write_json(&self.journal_path, &entries)?;
            saved.clone_from(&entries);
        }
        entries.reverse();
        Ok(JournalView {
            removable: entries
                .iter()
                .filter(|e| journal::removable(e, today))
                .map(|e| e.id)
                .collect(),
            score: journal::score(&entries),
            entries,
            choices,
        })
    }

    /// Historiques longs connus, lus dans history.json la première fois (copie).
    fn long_on_disk(&self) -> LongHistories {
        let Ok(mut guard) = self.long.lock() else {
            return LongHistories::default();
        };
        guard
            .get_or_insert_with(|| read_long(&self.long_path))
            .clone()
    }

    /// Historiques longs de ces séries : ceux gardés sur le disque s'ils ont moins d'une
    /// semaine, sinon téléchargés. Hors ligne, un historique plus ancien fait l'affaire.
    fn long_series(&self, ids: &[&'static str]) -> Result<Vec<CachedSeries>, String> {
        let _one_at_a_time = self
            .long_download
            .lock()
            .map_err(|_| "historique indisponible".to_string())?;
        let mut known = self.long_on_disk();
        let now = Utc::now().timestamp();
        let key_of = |id: &str| ecb::series_info(id).map(|info| info.key);
        let fresh = |known: &LongHistories, id: &str| {
            known.get(id).is_some_and(|series| {
                key_of(id).as_ref() == Some(&series.key)
                    && now - series.fetched_at < LONG_MAX_AGE_SECS
            })
        };
        let mut failure = None;
        let mut changed = false;
        for id in ids {
            if fresh(&known, id) {
                continue; // aussi : reçu avec le groupe de la série précédente
            }
            match self.download_long(id) {
                Ok(received) => {
                    for (id, observations) in received {
                        let Some(key) = key_of(id) else { continue };
                        let series = LongSeries {
                            key,
                            fetched_at: now,
                            observations,
                        };
                        known.insert(id.to_string(), series);
                        changed = true;
                    }
                }
                Err(e) => failure = Some(e),
            }
        }
        if changed {
            if let Err(e) = write_json(&self.long_path, &known) {
                eprintln!("Historique long non enregistré : {e}");
            }
            if let Ok(mut long) = self.long.lock() {
                *long = Some(known.clone());
            }
        }
        ids.iter()
            .map(|id| {
                let series = known
                    .get(*id)
                    .filter(|s| key_of(id).as_ref() == Some(&s.key));
                series
                    .map(|series| CachedSeries {
                        id: id.to_string(),
                        key: series.key.clone(),
                        observations: series.observations.clone(),
                    })
                    .ok_or_else(|| {
                        failure
                            .clone()
                            .unwrap_or_else(|| format!("historique absent : {id}"))
                    })
            })
            .collect()
    }

    /// Télécharge l'historique complet d'une série, avec celles de sa requête (les pays d'un
    /// même indicateur arrivent ensemble). Courbe des taux : seulement l'échéance demandée.
    fn download_long(&self, id: &str) -> Result<LongReceived, String> {
        let agent = ecb::new_patient_agent();
        let start = parse_period(LONG_START).ok_or("date de début invalide")?;
        let mut download = ecb::downloads()
            .into_iter()
            .chain(eurostat::downloads())
            .chain(usa::downloads())
            .find(|download| download.series.iter().any(|(series, _)| *series == id))
            .ok_or_else(|| format!("série inconnue : {id}"))?;
        if CURVE.contains(&id) {
            download.series.retain(|(series, _)| *series == id);
        }
        let (received, _) = usa::fetch_long(&agent, &download)
            .or_else(|| eurostat::fetch(&agent, &download, start))
            .unwrap_or_else(|| ecb::fetch_download(&agent, &download, start))?;
        Ok(received)
    }

    /// Toutes les séries (affichées, par pays, calculées) pour l'export Excel.
    pub fn export_series(&self) -> Vec<ExportSeries> {
        let Ok(cache) = self.cache.lock() else {
            return Vec::new();
        };
        SERIES
            .iter()
            .map(|def| def.id)
            .chain(eurostat::ids())
            .chain(DERIVED.iter().map(|(id, _)| *id))
            .chain(US_SERIES.iter().map(|def| def.id))
            .filter_map(|id| {
                let (observations, _, step) = series_data(&cache, id)?;
                Some(ExportSeries {
                    id,
                    observations: observations.into_owned(),
                    step,
                    key: ecb::series_info(id).map(|info| info.key),
                })
            })
            .collect()
    }

    /// Prévisions à afficher et à exporter (années passées retirées).
    pub fn forecasts(&self, today: NaiveDate) -> Vec<ForecastSet> {
        self.cache
            .lock()
            .map(|cache| forecasts::current(&cache.forecasts, today))
            .unwrap_or_default()
    }

    /// Note macro du mois de `today` : faits tirés du cache (séries BCE et calculées),
    /// calendrier en vigueur, analyse enregistrée pour ce mois.
    pub fn note(&self, today: NaiveDate) -> NoteView {
        let month = today.format("%Y-%m").to_string();
        let analysis = self
            .notes
            .lock()
            .ok()
            .and_then(|notes| notes.get(&month).cloned())
            .unwrap_or_default();
        let calendar = self.calendar();
        let lang = self.lang();
        let cache = self.cache.lock().ok();
        let empty = CacheFile::default();
        let data = cache.as_deref().unwrap_or(&empty);
        let get = |id: &str| {
            series_data(data, id)
                .map(|(observations, _, _)| observations.into_owned())
                .unwrap_or_default()
        };
        let outlook = Outlook {
            announced: key_rates::pending(data.announced.as_ref(), cached(data, "deposit_rate")),
            forecasts: &data.forecasts,
        };
        note::build(&get, &calendar, today, &analysis, &outlook, lang)
    }

    /// Enregistre l'analyse d'une note (`month` : « 2026-12 »), coupée à `MAX_ANALYSIS_CHARS`
    /// caractères. Une analyse vide est retirée de notes.json.
    pub fn set_note_analysis(&self, month: &str, text: &str) -> Result<(), String> {
        if NaiveDate::parse_from_str(&format!("{month}-01"), "%Y-%m-%d").is_err()
            || month.len() != 7
        {
            return Err(format!("mois invalide : {month}"));
        }
        let text: String = text.chars().take(MAX_ANALYSIS_CHARS).collect();
        let mut notes = self.notes.lock().map_err(|_| "notes indisponibles")?;
        if text.trim().is_empty() {
            notes.remove(month);
        } else {
            notes.insert(month.to_string(), text);
        }
        if let Some(dir) = self.notes_path.parent() {
            fs::create_dir_all(dir).map_err(|e| e.to_string())?;
        }
        let json = serde_json::to_string_pretty(&*notes).map_err(|e| e.to_string())?;
        fs::write(&self.notes_path, json).map_err(|e| e.to_string())
    }

    /// Dernier téléchargement complet réussi (secondes Unix).
    pub fn last_success(&self) -> Option<i64> {
        self.cache.lock().ok().and_then(|c| c.last_success)
    }

    /// Construit la vue envoyée à l'interface : les séries BCE du panneau, puis les indicateurs calculés.
    pub fn view(&self, today: NaiveDate) -> DashboardView {
        let cache = self.cache.lock().ok();
        let empty = CacheFile::default();
        let data = cache.as_deref().unwrap_or(&empty);

        // Séries BCE du panneau et membres de groupe (courbe des taux), séries par pays
        // (l'interface affiche celle du pays choisi, sans attendre Rust), puis calculées.
        let ids = SERIES
            .iter()
            .filter(|def| def.shown || group_of(def.id).is_some())
            .map(|def| (def.id, false))
            .chain(eurostat::ids().map(|id| (id, false)))
            .chain(DERIVED.iter().map(|(id, _)| (*id, true)))
            .chain(US_SERIES.iter().map(|def| (def.id, false)));
        let indicators = ids
            .filter_map(|(id, derived)| {
                let (observations, frequency, step) = series_data(data, id)?;
                let group = group_of(id);
                let summary = summarize(&observations, frequency, step, today);
                let annual = annual_growth(data, id, summary.latest.as_ref());
                Some(IndicatorView {
                    id,
                    derived,
                    group,
                    annual,
                    summary,
                    // Un membre de groupe n'a pas de mini-courbe propre : rien d'inutile à envoyer.
                    spark: match group {
                        Some(_) => Vec::new(),
                        None => sparkline(&observations, frequency, today),
                    },
                })
            })
            .collect();

        DashboardView {
            indicators,
            updated_at: data.last_success.map(|t| t * 1000),
            refreshing: self.refreshing.load(Ordering::SeqCst),
            error: self.last_error.lock().ok().and_then(|e| e.clone()),
            rows: self.rows(),
            selections: self.selections(),
            countries: self.countries(),
            agenda: agenda_view(&self.calendar(), today),
            announced: key_rates::pending(data.announced.as_ref(), cached(data, "deposit_rate"))
                .cloned(),
            forecasts: forecasts::current(&data.forecasts, today),
            notifications: self.notifications_enabled(),
            notification_error: None,
            language: self.lang(),
            version: String::new(),
            update: None,
            updating: false,
            update_error: None,
            welcome: !self.welcomed(),
            autostart: false,
        }
    }
}

/// Points de la courbe d'un indicateur (voir `history`), avec ses vrais extrêmes pour une série
/// quotidienne allégée. Pas pour un taux en escalier : ses paliers durent des semaines, et la
/// comparaison Fed / BCE demande les mêmes dates aux deux courbes.
fn chart_points(
    cache: &CacheFile,
    id: &str,
    months: u32,
    today: NaiveDate,
    until: Option<NaiveDate>,
) -> Result<Vec<Observation>, String> {
    let (observations, frequency, step) =
        series_data(cache, id).ok_or_else(|| format!("indicateur inconnu : {id}"))?;
    let points = history(&observations, frequency, months, today, until);
    if frequency == Frequency::Daily && !step {
        Ok(with_extremes(points, &observations))
    } else {
        Ok(points)
    }
}

/// Écrit un fichier JSON à côté puis le renomme : jamais de fichier à moitié écrit.
pub fn write_json<T: Serialize>(path: &Path, content: &T) -> Result<(), String> {
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    let json = serde_json::to_string(content).map_err(|e| e.to_string())?;
    let tmp = path.with_extension("json.tmp");
    fs::write(&tmp, json).map_err(|e| e.to_string())?;
    fs::rename(&tmp, path).map_err(|e| e.to_string())
}

/// Journal enregistré. Un fichier illisible est mis de côté, jamais écrasé : ces prévisions ne se
/// retéléchargent pas.
fn read_journal(path: &Path) -> Vec<journal::Entry> {
    let Ok(text) = fs::read_to_string(path) else {
        return Vec::new();
    };
    serde_json::from_str(&text).unwrap_or_else(|e| {
        eprintln!("Journal de prévisions illisible, mis de côté : {e}");
        let _ = fs::rename(path, path.with_extension("illisible.json"));
        Vec::new()
    })
}

/// Ordre de téléchargement des historiques longs de la carte : Eurostat (moins d'une seconde), puis
/// la BCE, et en dernier la courbe des taux (5 700 jours par échéance, jusqu'à 40 s chacune).
fn long_download_rank(id: &str) -> u8 {
    if eurostat::ids().any(|e| e == id) {
        0
    } else if CURVE.contains(&id) {
        2
    } else {
        1
    }
}

/// Historiques longs enregistrés (vide si le fichier manque ou est illisible).
fn read_long(path: &Path) -> LongHistories {
    fs::read_to_string(path)
        .ok()
        .and_then(|text| serde_json::from_str(&text).ok())
        .unwrap_or_default()
}

/// Code d'un pays suivi, ou None pour la zone euro ; erreur pour un code inconnu.
fn known_country(country: Option<&str>) -> Result<Option<&'static str>, String> {
    country
        .map(|code| {
            COUNTRIES
                .into_iter()
                .find(|known| *known == code)
                .ok_or_else(|| format!("pays inconnu : {code}"))
        })
        .transpose()
}

/// Nouveautés d'une série reçue, par rapport au cache. Séries quotidiennes de marché exclues :
/// elles changent tous les jours.
fn series_news(cache: &CacheFile, series: &CachedSeries, now: i64) -> Vec<News> {
    let Some(info) = ecb::series_info(&series.id) else {
        return Vec::new();
    };
    if info.frequency == Frequency::Daily && !info.step {
        return Vec::new();
    }
    let known = cached(cache, &series.id);
    conjuncture::changes(&series.id, known, &series.observations, info.step, now)
}

/// Une actualisation : heure de la dernière complète (secondes Unix), requêtes encore en échec.
struct Attempt {
    full_at: i64,
    failed: Vec<&'static str>,
}

/// Reprise des seules requêtes en échec pendant une heure, puis actualisation complète.
const RETRY_WINDOW_SECS: i64 = 60 * 60;

/// Requêtes à reprendre si la dernière actualisation complète, faite il y a moins d'une heure et
/// après la dernière publication attendue (`release`), en a laissé en échec. None : tout reprendre.
fn retry_only(last: Option<&Attempt>, release: Option<i64>, now: i64) -> Option<Vec<&'static str>> {
    let last = last?;
    let recent = now - last.full_at < RETRY_WINDOW_SECS;
    let after_release = release.is_none_or(|check| last.full_at >= check);
    (recent && after_release && !last.failed.is_empty()).then(|| last.failed.clone())
}

/// Compléments d'une actualisation (voir `Store::download_extras`).
#[derive(Default)]
struct Extras {
    announced: Option<AnnouncedRate>,
    forecasts: Option<Vec<ForecastSet>>,
    /// Les deux sources ont répondu (sinon : nouvel essai à la prochaine actualisation).
    forecasts_complete: bool,
}

/// Historique long suivi des données à jour, à partir de la première date de celles-ci.
fn extend_history(mut long: Vec<Observation>, recent: &[Observation]) -> Vec<Observation> {
    if let Some(first) = recent.first() {
        // Dates du même format dans une série (« 2026-11 », « 2026-Q3 »…) : ordre du texte.
        long.retain(|o| o.date < first.date);
        long.extend_from_slice(recent);
    }
    long
}

/// Séries téléchargées dont dépend un indicateur : lui-même, ou les deux d'un indicateur calculé.
fn source_series(id: &str) -> Option<Vec<&'static str>> {
    match id {
        "real_rate" => return Some(vec!["deposit_rate", "hicp"]),
        "slope" => return Some(vec!["yc_10y", "yc_2y"]),
        _ => {}
    }
    let downloaded = |id: &str| {
        SERIES
            .iter()
            .map(|def| def.id)
            .chain(eurostat::ids())
            .chain(US_SERIES.iter().map(|def| def.id))
            .find(|known| *known == id)
    };
    if let Some((own, other)) = country_pair(id) {
        return Some(vec![
            downloaded(&format!("yield_{own}"))?,
            downloaded(&format!("yield_{other}"))?,
        ]);
    }
    if let Some(country) = id.strip_prefix("spread_") {
        return Some(vec![downloaded(&format!("yield_{country}"))?, "yield_de"]);
    }
    downloaded(id).map(|id| vec![id])
}

/// Séries reçues : (identifiant, observations).
type LongReceived = Vec<(&'static str, Vec<Observation>)>;

/// Rang d'une requête dans le plan, et son résultat.
type NumberedResult = (usize, Result<DownloadResult, String>);

/// Résultat d'une requête : séries pour le cache, séries attendues mais absentes.
type DownloadResult = (Vec<CachedSeries>, Vec<&'static str>);

/// Observations en cache d'une série BCE, zone euro ou pays (vide si absente ou si sa clé
/// a changé).
fn cached<'a>(cache: &'a CacheFile, id: &str) -> &'a [Observation] {
    let Some(info) = ecb::series_info(id) else {
        return &[];
    };
    cache
        .series
        .iter()
        .find(|s| s.id == id && s.key == info.key)
        .map(|s| s.observations.as_slice())
        .unwrap_or_default()
}

/// Les deux pays d'un écart de taux au choix : « spread_fr_it » → (fr, it).
fn country_pair(id: &str) -> Option<(&'static str, &'static str)> {
    let (own, other) = id.strip_prefix("spread_")?.split_once('_')?;
    let known = |code: &str| COUNTRIES.into_iter().find(|country| *country == code);
    Some((known(own)?, known(other)?)).filter(|(own, other)| own != other)
}

/// Observations, fréquence et forme (escalier ou non) d'un indicateur, BCE ou calculé.
/// Les indicateurs calculés sont recalculés à la demande : rien de plus en cache.
fn series_data<'a>(
    cache: &'a CacheFile,
    id: &str,
) -> Option<(Cow<'a, [Observation]>, Frequency, bool)> {
    if let Some(info) = ecb::series_info(id) {
        return Some((Cow::Borrowed(cached(cache, id)), info.frequency, info.step));
    }
    // Écart entre deux pays au choix (fiche pays) : « spread_fr_it ».
    if let Some((own, other)) = country_pair(id) {
        let observations = spread(
            cached(cache, &format!("yield_{own}")),
            cached(cache, &format!("yield_{other}")),
        );
        return Some((Cow::Owned(observations), Frequency::Monthly, false));
    }
    let (_, frequency) = DERIVED.iter().find(|(derived, _)| *derived == id)?;
    let observations = match id {
        "real_rate" => real_rate(cached(cache, "deposit_rate"), cached(cache, "hicp")),
        "slope" => spread(cached(cache, "yc_10y"), cached(cache, "yc_2y")),
        // Écarts avec l'Allemagne (Bund) : mêmes mois des deux côtés.
        "spread_fr" => spread(cached(cache, "yield_fr"), cached(cache, "yield_de")),
        "spread_it" => spread(cached(cache, "yield_it"), cached(cache, "yield_de")),
        "spread_es" => spread(cached(cache, "yield_es"), cached(cache, "yield_de")),
        "spread_gr" => spread(cached(cache, "yield_gr"), cached(cache, "yield_de")),
        "spread_pt" => spread(cached(cache, "yield_pt"), cached(cache, "yield_de")),
        "spread_be" => spread(cached(cache, "yield_be"), cached(cache, "yield_de")),
        "spread_nl" => spread(cached(cache, "yield_nl"), cached(cache, "yield_de")),
        _ => return None,
    };
    Some((Cow::Owned(observations), *frequency, false))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn series(id: &str, data: &[(&str, f64)]) -> CachedSeries {
        CachedSeries {
            id: id.to_string(),
            key: ecb::series_info(id).unwrap().key,
            observations: data
                .iter()
                .map(|(date, value)| Observation {
                    date: date.to_string(),
                    value: *value,
                })
                .collect(),
        }
    }

    fn cache_with(series: Vec<CachedSeries>) -> CacheFile {
        CacheFile {
            version: CACHE_VERSION,
            series,
            ..CacheFile::default()
        }
    }

    #[test]
    fn indicateurs_calcules_depuis_le_cache() {
        let cache = CacheFile {
            version: CACHE_VERSION,
            series: vec![
                series("deposit_rate", &[("2025-06-11", 2.0)]),
                series("hicp", &[("2026-09", 3.8), ("2026-10", 4.0)]),
                series("yc_10y", &[("2026-11-23", 3.3209), ("2026-11-24", 3.3121)]),
                series("yc_2y", &[("2026-11-23", 3.03), ("2026-11-24", 3.0168)]),
            ],
            ..CacheFile::default()
        };

        let (real, frequency, step) = series_data(&cache, "real_rate").unwrap();
        assert_eq!(frequency, Frequency::Monthly);
        assert!(!step);
        assert_eq!(real.last().unwrap().value, -2.0);

        // Pente 2-10 ans de la courbe AAA (24/11/2026 : 3,3121 − 3,0168 = 29,5 pb).
        let (slope, frequency, _) = series_data(&cache, "slope").unwrap();
        assert_eq!(frequency, Frequency::Daily);
        assert_eq!(slope.last().unwrap().value, 0.2953);

        assert!(series_data(&cache, "inconnu").is_none());
    }

    #[test]
    fn noms_d_export_autorises() {
        assert_eq!(export_name("eurusd"), Some("eurusd"));
        assert_eq!(export_name("real_rate"), Some("real_rate")); // calculé : refusé avant la V2
        assert_eq!(export_name("spreads"), Some("spreads"));
        assert_eq!(export_name("yield_fr"), None); // membre de groupe : exporté avec « yields »
        assert_eq!(export_name("hicp_fr"), Some("hicp_fr")); // inflation française
        assert_eq!(export_name("../../etc"), None);
    }

    #[test]
    fn ecarts_de_taux_avec_l_allemagne() {
        let cache = CacheFile {
            version: CACHE_VERSION,
            series: vec![
                series("yield_de", &[("2026-09", 3.473), ("2026-10", 3.416)]),
                series("yield_fr", &[("2026-09", 4.44), ("2026-10", 4.89)]),
                series("yield_it", &[("2026-09", 4.362), ("2026-10", 4.68)]),
                series("yield_gr", &[("2026-10", 4.41)]),
            ],
            ..CacheFile::default()
        };
        let (fr, frequency, _) = series_data(&cache, "spread_fr").unwrap();
        assert_eq!(frequency, Frequency::Monthly);
        assert_eq!(fr.len(), 2);
        assert_eq!(fr[0].value, 0.967);
        assert_eq!(fr[1].value, 1.474); // 147 pb en octobre 2026
        let (it, _, _) = series_data(&cache, "spread_it").unwrap();
        assert_eq!(it.last().unwrap().value, 1.264);
        let (gr, _, _) = series_data(&cache, "spread_gr").unwrap();
        assert_eq!(gr.last().unwrap().value, 0.994); // Grèce : 99 pb, moins que la France
                                                     // Espagne absente du cache : pas de valeur, pas de plantage.
        assert!(series_data(&cache, "spread_es").unwrap().0.is_empty());

        assert_eq!(group_of("spread_fr"), Some("spreads"));
        assert_eq!(group_of("slope"), None);
    }

    #[test]
    fn vue_avec_les_groupes_de_pays() {
        let dir = temp_dir("vue-ecarts");
        let store = Store::load(dir.clone(), Lang::Fr);
        if let Ok(mut cache) = store.cache.lock() {
            cache.series = vec![
                series("yield_de", &[("2026-10", 3.416)]),
                series("yield_fr", &[("2026-10", 4.89)]),
            ];
        }
        let view = store.view(NaiveDate::from_ymd_opt(2026, 11, 25).unwrap());
        // Les taux par pays sont envoyés comme membres de la ligne « yields », sans mini-courbe.
        let fr_yield = view.indicators.iter().find(|i| i.id == "yield_fr").unwrap();
        assert_eq!(fr_yield.group, Some("yields"));
        assert!(!fr_yield.derived && fr_yield.spark.is_empty());
        assert_eq!(fr_yield.summary.latest.as_ref().unwrap().value, 4.89);
        assert_eq!(export_name("yields"), Some("yields"));
        assert!(view.indicators.iter().any(|i| i.id == "yield_10y")); // taux zone euro : affiché
        let fr = view
            .indicators
            .iter()
            .find(|i| i.id == "spread_fr")
            .unwrap();
        assert_eq!(fr.group, Some("spreads"));
        assert!(fr.derived);
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn pib_trimestriel_accompagne_de_sa_croissance_sur_1_an() {
        let dir = temp_dir("pib-annuel");
        let store = Store::load(dir.clone(), Lang::Fr);
        if let Ok(mut cache) = store.cache.lock() {
            cache.series = vec![
                series("gdp_qoq_fr", &[("2026-Q2", 0.0), ("2026-Q3", -0.13)]),
                series("gdp_yoy_fr", &[("2026-Q2", 0.53), ("2026-Q3", -0.07)]),
                series("gdp_qoq", &[("2026-Q3", 0.41)]),
                series("gdp_yoy", &[("2026-Q2", 1.2)]), // T3 pas encore là : rien
                series("hicp", &[("2026-10", 4.0)]),
            ];
        }
        let view = store.view(NaiveDate::from_ymd_opt(2026, 11, 29).unwrap());
        let find = |id: &str| view.indicators.iter().find(|i| i.id == id).unwrap();
        assert_eq!(
            find("gdp_qoq_fr").annual.as_ref().map(|o| o.value),
            Some(-0.07)
        );
        assert!(find("gdp_qoq").annual.is_none());
        assert!(find("hicp").annual.is_none());
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn etats_unis_telecharges_seulement_si_affiches() {
        let dir = temp_dir("etats-unis");
        let store = Store::load(dir.clone(), Lang::Fr);
        // Par défaut, rubrique masquée : ni Fed de New York ni BLS.
        assert!(!store.us_shown() && !store.us_missing());
        let rows = store.rows();
        let order: Vec<String> = rows.iter().map(|r| r.id.to_string()).collect();
        let hidden: Vec<String> = rows
            .iter()
            .filter(|r| r.hidden && r.id != "us_cpi")
            .map(|r| r.id.to_string())
            .collect();
        store.set_layout(&order, &hidden).unwrap();
        assert!(store.us_shown());
        assert!(store.us_missing()); // affichée, rien en cache : actualisation à lancer
                                     // Deux demandes rapprochées : la seconde attend (limite du BLS).
        assert!(store.us_due());
        assert!(!store.us_due());
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn accueil_au_premier_lancement_seulement() {
        let dir = temp_dir("accueil");
        let store = Store::load(dir.clone(), Lang::Fr);
        let today = NaiveDate::from_ymd_opt(2026, 11, 29).unwrap();
        assert!(store.view(today).welcome);
        assert!(store.notifications_enabled());
        // « C'est parti » sans les alertes : accueil vu, alertes désactivées, retenu.
        assert!(store.finish_welcome(false).is_ok());
        assert!(!store.view(today).welcome);
        let reopened = Store::load(dir.clone(), Lang::Fr);
        assert!(reopened.welcomed());
        assert!(!reopened.notifications_enabled());
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn note_du_mois_avec_analyse_enregistree() {
        let dir = temp_dir("note");
        let store = Store::load(dir.clone(), Lang::Fr);
        if let Ok(mut cache) = store.cache.lock() {
            cache.series = vec![
                series("deposit_rate", &[("2025-06-11", 2.0)]),
                series("hicp", &[("2026-09", 3.8), ("2026-10", 4.0)]),
            ];
        }
        let today = NaiveDate::from_ymd_opt(2026, 12, 3).unwrap();
        assert!(store.set_note_analysis("2026-12", "Mon analyse.").is_ok());
        assert!(store.set_note_analysis("décembre", "x").is_err());
        let note = store.note(today);
        assert_eq!(note.month, "2026-12");
        assert_eq!(note.analysis, "Mon analyse.");
        // Taux directeur réel calculé par Glaux (2,00 − 4,0), via les séries du cache.
        let rates = &note.sections[1];
        assert!(rates
            .figures
            .iter()
            .any(|f| f.value == "\u{2212}2,00\u{a0}%"));

        // Rechargée au lancement suivant ; une analyse vide est retirée.
        let reopened = Store::load(dir.clone(), Lang::Fr);
        assert_eq!(reopened.note(today).analysis, "Mon analyse.");
        assert!(reopened.set_note_analysis("2026-12", "  ").is_ok());
        assert_eq!(Store::load(dir.clone(), Lang::Fr).note(today).analysis, "");
        // Analyse trop longue : coupée.
        let long = "a".repeat(MAX_ANALYSIS_CHARS + 10);
        assert!(reopened.set_note_analysis("2026-12", &long).is_ok());
        assert_eq!(
            reopened.note(today).analysis.chars().count(),
            MAX_ANALYSIS_CHARS
        );
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn nouvelle_serie_absente_du_cache_declenche_un_telechargement() {
        let dir = temp_dir("serie-manquante");
        let store = Store::load(dir.clone(), Lang::Fr);
        if let Ok(mut cache) = store.cache.lock() {
            cache.last_success = Some(Utc::now().timestamp()); // données fraîches…
            cache.series = SERIES
                .iter()
                .filter(|d| d.shown) // … mais sans les taux par pays (cache de la v0.1)
                .map(|d| series(d.id, &[]))
                .collect();
        }
        assert!(store.needs_refresh());
        if let Ok(mut cache) = store.cache.lock() {
            cache.series = SERIES.iter().map(|d| series(d.id, &[])).collect();
        }
        assert!(store.needs_refresh()); // séries d'Eurostat absentes (cache de la v0.8)
        if let Ok(mut cache) = store.cache.lock() {
            for def in &EUROSTAT {
                cache.series.push(series(def.base, &[("2026-11", 1.0)]));
            }
        }
        assert!(!store.needs_refresh());
        let _ = fs::remove_dir_all(dir);
    }

    /// Dossier temporaire propre à un test.
    fn temp_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("glaux-test-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        dir
    }

    #[test]
    fn rappel_envoye_une_seule_fois_meme_apres_redemarrage() {
        let dir = temp_dir("rappels");
        let today = NaiveDate::from_ymd_opt(2026, 12, 17).unwrap();
        let morning = NaiveTime::from_hms_opt(9, 0, 0).unwrap();

        let store = Store::load(dir.clone(), Lang::Fr);
        assert_eq!(store.take_due_reminders(today, morning).len(), 1);
        assert!(store.take_due_reminders(today, morning).is_empty());

        // Redémarrage : prefs.json garde la trace du rappel envoyé.
        let reopened = Store::load(dir.clone(), Lang::Fr);
        assert!(reopened.take_due_reminders(today, morning).is_empty());
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn preference_notifications_enregistree() {
        let dir = temp_dir("prefs");
        let store = Store::load(dir.clone(), Lang::Fr);
        assert!(store.notifications_enabled()); // activées par défaut
        store.set_notifications(false).unwrap();
        assert!(!Store::load(dir.clone(), Lang::Fr).notifications_enabled());
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn langue_du_systeme_puis_choix_enregistre() {
        let dir = temp_dir("langue");
        let store = Store::load(dir.clone(), Lang::En);
        assert_eq!(store.lang(), Lang::En); // rien de choisi : langue du système
        store.set_language(Lang::Fr).unwrap();
        assert_eq!(store.lang(), Lang::Fr);
        // Redémarrage sur un système en anglais : le choix de l'utilisateur l'emporte.
        assert_eq!(Store::load(dir.clone(), Lang::En).lang(), Lang::Fr);
        let _ = fs::remove_dir_all(dir);
    }

    fn ids(rows: &[RowView]) -> Vec<&str> {
        rows.iter().map(|row| row.id).collect()
    }

    fn strings(list: &[&str]) -> Vec<String> {
        list.iter().map(|s| s.to_string()).collect()
    }

    #[test]
    fn lignes_par_defaut() {
        assert_eq!(
            default_rows(),
            [
                // Zone euro
                "deposit_rate",
                "estr",
                "yield_10y",
                "curve",
                "eurusd",
                "m3",
                "loans_nfc",
                "loans_hh",
                // Zone euro ou par pays
                "hicp",
                "core_inflation",
                "services_inflation",
                "goods_inflation",
                "food_inflation",
                "energy_inflation",
                "gdp_qoq",
                "gdp_yoy",
                "esi",
                "consumer_confidence",
                "industry",
                "retail",
                "unemployment",
                "yields",
                // Calculés par Glaux
                "real_rate",
                "slope",
                "spreads",
                // États-Unis (v0.8)
                "us_policy_rate",
                "us_cpi",
                "us_unemployment",
                "us_yield_10y"
            ]
        );
        let rows = arrange_rows(&[], &[], &[]);
        assert_eq!(ids(&rows), default_rows());
        // Affichées par défaut : 10 lignes, l'essentiel sans défiler (v0.6) ; les autres
        // s'ajoutent dans « Indicateurs affichés ».
        let visible: Vec<_> = rows.iter().filter(|r| !r.hidden).map(|r| r.id).collect();
        assert_eq!(
            visible,
            [
                "deposit_rate",
                "yield_10y",
                "curve",
                "eurusd",
                "hicp",
                "gdp_qoq",
                "esi",
                "unemployment",
                "real_rate",
                "spreads"
            ]
        );
        let section = |id: &str| rows.iter().find(|r| r.id == id).unwrap().section;
        assert_eq!(section("deposit_rate"), Section::Euro);
        assert_eq!(section("curve"), Section::Euro); // courbe AAA : zone euro seulement
        assert_eq!(section("m3"), Section::Euro);
        assert_eq!(section("hicp"), Section::Country);
        assert_eq!(section("unemployment"), Section::Country);
        assert_eq!(section("gdp_qoq"), Section::Country); // PIB : zone euro ou pays au choix
        assert_eq!(section("yields"), Section::Country);
        assert_eq!(section("real_rate"), Section::Derived); // calculé avec l'inflation zone euro
        assert_eq!(section("spreads"), Section::Derived);
        assert_eq!(section("us_cpi"), Section::Us);
        assert_eq!(section("us_yield_10y"), Section::Us); // série BCE, rubrique États-Unis
        assert_eq!(serde_json::to_string(&Section::Us).unwrap(), "\"us\"");
        assert_eq!(
            serde_json::to_string(&Section::Country).unwrap(),
            "\"country\""
        );
    }

    #[test]
    fn ordre_choisi_par_section_et_lignes_nouvelles_a_la_fin() {
        // L'utilisateur met les écarts en tête et l'inflation avant le taux de dépôt ;
        // « estr » et d'autres manquent (version plus ancienne), « inconnu » n'existe pas.
        let order = strings(&["spreads", "inconnu", "hicp", "deposit_rate", "slope"]);
        let rows = arrange_rows(&order, &[], &[]);
        assert_eq!(
            ids(&rows),
            [
                "deposit_rate",
                "estr", // absentes du choix : en fin de rubrique, ordre par défaut
                "yield_10y",
                "curve",
                "eurusd",
                "m3",
                "loans_nfc",
                "loans_hh",
                "hicp", // l'inflation reste dans sa rubrique « zone euro ou par pays »
                "core_inflation",
                "services_inflation",
                "goods_inflation",
                "food_inflation",
                "energy_inflation",
                "gdp_qoq",
                "gdp_yoy",
                "esi",
                "consumer_confidence",
                "industry",
                "retail",
                "unemployment",
                "yields",
                "spreads", // les calculés restent en dernier
                "slope",
                "real_rate",
                "us_policy_rate",
                "us_cpi",
                "us_unemployment",
                "us_yield_10y"
            ]
        );
    }

    #[test]
    fn jamais_toutes_les_lignes_masquees() {
        let all = strings(&default_rows());
        // Tout masqué (fichier abîmé) : retour à l'affichage par défaut.
        let rows = arrange_rows(&[], &all, &[]);
        assert_eq!(rows.iter().filter(|row| !row.hidden).count(), 10);
        let dir = temp_dir("tout-masque");
        let store = Store::load(dir.clone(), Lang::Fr);
        assert!(store.set_layout(&[], &all).is_err());
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn choix_d_affichage_enregistre_puis_reinitialise() {
        let dir = temp_dir("lignes");
        let store = Store::load(dir.clone(), Lang::Fr);
        let order = strings(&["eurusd", "deposit_rate", "spreads"]);
        store
            .set_layout(&order, &strings(&["unemployment", "slope", "inconnu"]))
            .unwrap();

        // Redémarrage : le choix est relu depuis prefs.json.
        let reopened = Store::load(dir.clone(), Lang::Fr);
        let rows = reopened.rows();
        assert_eq!(&ids(&rows)[..2], ["eurusd", "deposit_rate"]);
        assert_eq!(rows[22].id, "spreads");
        // Masquées : celles choisies ; les 5 nouvelles sont affichées (absentes de `hidden`).
        let hidden: Vec<_> = rows.iter().filter(|r| r.hidden).map(|r| r.id).collect();
        assert_eq!(hidden, ["unemployment", "slope"]);
        let view = reopened.view(NaiveDate::from_ymd_opt(2026, 11, 25).unwrap());
        assert_eq!(view.rows, rows);

        // « Par défaut » : rien d'enregistré, ordre d'origine, nouvelles lignes de nouveau masquées.
        reopened.reset_layout().unwrap();
        let rows = reopened.rows();
        assert_eq!(ids(&rows), default_rows());
        assert_eq!(
            rows.iter().filter(|r| r.hidden).count(),
            DEFAULT_HIDDEN.len()
        );
        let prefs = fs::read_to_string(dir.join("prefs.json")).unwrap();
        assert!(prefs.contains("\"order\": []"));
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn ligne_masquee_par_defaut_affichee_puis_retenue() {
        let dir = temp_dir("masquees-par-defaut");
        let store = Store::load(dir.clone(), Lang::Fr);
        let hidden_now: Vec<String> = store
            .rows()
            .iter()
            .filter(|r| r.hidden && r.id != "core_inflation")
            .map(|r| r.id.to_string())
            .collect();
        let order: Vec<String> = store.rows().iter().map(|r| r.id.to_string()).collect();
        store.set_layout(&order, &hidden_now).unwrap();

        let rows = Store::load(dir.clone(), Lang::Fr).rows();
        let core = rows.iter().find(|r| r.id == "core_inflation").unwrap();
        assert!(!core.hidden); // affichée par l'utilisateur, même après redémarrage
        assert!(rows.iter().find(|r| r.id == "m3").unwrap().hidden); // les autres restent masquées
        let prefs = fs::read_to_string(dir.join("prefs.json")).unwrap();
        assert!(prefs.contains("core_inflation") && prefs.contains("\"order\": []"));
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn courbe_du_jour_et_d_il_y_a_un_an() {
        fn day(d: &str, v: f64) -> (&str, f64) {
            (d, v)
        }
        let cache = cache_with(vec![
            series(
                "yc_2y",
                &[
                    day("2025-11-21", 2.05),
                    day("2025-11-24", 2.0),
                    day("2026-11-24", 3.2),
                ],
            ),
            series(
                "yc_10y",
                &[
                    day("2025-11-21", 2.62),
                    day("2025-11-24", 2.6),
                    day("2026-11-23", 3.95),
                    day("2026-11-24", 3.93),
                ],
            ),
            series("yc_30y", &[day("2025-11-24", 3.1), day("2026-11-20", 4.3)]),
        ]);
        let view = curve_view(&cache, 12);
        let latest = view.latest.unwrap();
        assert_eq!(latest.date, "2026-11-24");
        assert_eq!(latest.values.len(), CURVE.len());
        assert_eq!(latest.values[3], Some(3.2)); // 2 ans
        assert_eq!(latest.values[7], Some(3.93)); // 10 ans
        assert_eq!(latest.values[10], Some(4.3)); // 30 ans : dernier taux connu (20 nov.)
        assert_eq!(latest.values[0], None); // 3 mois absent du cache
        let past = view.past.unwrap();
        assert_eq!(past.date, "2025-11-24");
        assert_eq!(past.values[3], Some(2.0));
        assert_eq!(past.values[10], Some(3.1));

        // Pas assez d'historique : pas de courbe de comparaison.
        let view = curve_view(&cache, 60);
        assert!(view.latest.is_some() && view.past.is_none());
        assert_eq!(
            curve_view(&cache_with(vec![]), 12),
            CurveView {
                latest: None,
                past: None
            }
        );
    }

    #[test]
    fn membres_de_la_courbe_dans_la_vue_sans_mini_courbe() {
        let cache = cache_with(vec![
            series("yc_2y", &[("2026-11-23", 3.21), ("2026-11-24", 3.2)]),
            series("yc_10y", &[("2026-11-23", 3.32), ("2026-11-24", 3.31)]),
            series("yield_10y", &[("2026-11-23", 3.95), ("2026-11-24", 3.93)]),
        ]);
        let dir = temp_dir("courbe-vue");
        let store = Store::load(dir.clone(), Lang::Fr);
        *store.cache.lock().unwrap() = cache;
        let view = store.view(NaiveDate::from_ymd_opt(2026, 11, 25).unwrap());
        let member = view.indicators.iter().find(|i| i.id == "yc_2y").unwrap();
        assert_eq!(member.group, Some("curve"));
        assert!(member.spark.is_empty());
        let ten = view
            .indicators
            .iter()
            .find(|i| i.id == "yield_10y")
            .unwrap();
        assert_eq!(ten.group, None); // le 10 ans toutes notations garde sa ligne et sa mini-courbe
        assert!(!ten.spark.is_empty());
        let aaa = view.indicators.iter().find(|i| i.id == "yc_10y").unwrap();
        assert_eq!(aaa.group, Some("curve")); // le 10 ans AAA appartient à la courbe
        assert_eq!(export_name("curve"), Some("curve"));
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn pays_des_lignes_a_choix() {
        assert_eq!(
            arrange_members("spreads", &[]),
            ["spread_fr", "spread_it", "spread_es"]
        );
        assert_eq!(
            arrange_members("yields", &[]),
            ["yield_de", "yield_fr", "yield_it"]
        );
        // Ordre d'affichage, sans doublon ni inconnu, 3 au plus.
        let chosen = strings(&[
            "spread_nl",
            "spread_gr",
            "spread_gr",
            "spread_xx",
            "spread_fr",
        ]);
        assert_eq!(
            arrange_members("spreads", &chosen),
            ["spread_fr", "spread_gr", "spread_nl"]
        );
        // Un écart ne peut pas entrer dans la ligne des taux, et inversement.
        assert_eq!(
            arrange_members("yields", &strings(&["spread_fr", "yield_es"])),
            ["yield_es"]
        );
        assert_eq!(group_members("spreads").count(), 7);
        assert_eq!(group_members("yields").count(), 8); // Allemagne comprise
        assert_eq!(group_of("yield_10y"), None); // taux zone euro : sa propre ligne
        assert_eq!(group_of("yield_de"), Some("yields"));

        let dir = temp_dir("pays");
        let store = Store::load(dir.clone(), Lang::Fr);
        let defaults = store.selections();
        assert_eq!(defaults["spreads"], ["spread_fr", "spread_it", "spread_es"]);
        assert_eq!(defaults["yields"], ["yield_de", "yield_fr", "yield_it"]);
        store
            .set_selection("spreads", &strings(&["spread_gr", "spread_pt"]))
            .unwrap();
        store
            .set_selection("yields", &strings(&["yield_nl", "yield_gr"]))
            .unwrap();
        let reopened = Store::load(dir.clone(), Lang::Fr).selections();
        assert_eq!(reopened["spreads"], ["spread_gr", "spread_pt"]);
        assert_eq!(reopened["yields"], ["yield_gr", "yield_nl"]);
        assert!(store.set_selection("spreads", &[]).is_err());
        assert!(store
            .set_selection("yields", &strings(&["spread_fr"]))
            .is_err());
        assert!(store.set_selection("curve", &strings(&["yc_10y"])).is_err());
        assert!(store
            .set_selection(
                "spreads",
                &strings(&["spread_fr", "spread_it", "spread_es", "spread_gr"])
            )
            .is_err());
        store.reset_layout().unwrap();
        assert_eq!(store.selections(), defaults);
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn pays_choisi_par_indicateur() {
        let dir = temp_dir("pays-indicateur");
        let store = Store::load(dir.clone(), Lang::Fr);
        assert!(store.countries().is_empty()); // zone euro par défaut
        store.set_country("hicp", Some("fr")).unwrap();
        store.set_country("unemployment", Some("es")).unwrap();
        assert!(store.set_country("eurusd", Some("fr")).is_err()); // zone euro seulement
        assert!(store.set_country("hicp", Some("us")).is_err());
        let reopened = Store::load(dir.clone(), Lang::Fr);
        let countries = reopened.countries();
        assert_eq!(countries.get("hicp"), Some(&"fr"));
        assert_eq!(countries.get("unemployment"), Some(&"es"));
        reopened.set_country("hicp", None).unwrap(); // retour à la zone euro
        assert_eq!(reopened.countries().get("hicp"), None);
        reopened.reset_layout().unwrap();
        assert!(reopened.countries().is_empty());

        // Les séries par pays arrivent dans la vue, sans mini-courbe manquante.
        if let Ok(mut cache) = reopened.cache.lock() {
            cache.series = vec![
                series("hicp", &[("2026-09", 3.8), ("2026-10", 4.0)]),
                series("hicp_fr", &[("2026-09", 3.2), ("2026-10", 3.7)]),
            ];
        }
        let view = reopened.view(NaiveDate::from_ymd_opt(2026, 11, 25).unwrap());
        let fr = view.indicators.iter().find(|i| i.id == "hicp_fr").unwrap();
        assert_eq!(fr.summary.latest.as_ref().unwrap().value, 3.7);
        assert!(fr.group.is_none() && !fr.derived);
        assert!(view.indicators.iter().any(|i| i.id == "unemployment_nl")); // vide mais présent
        assert_eq!(
            reopened
                .history(
                    "hicp_fr",
                    12,
                    NaiveDate::from_ymd_opt(2026, 11, 25).unwrap(),
                    None
                )
                .unwrap()
                .len(),
            2
        );
        // Le taux réel reste calculé avec l'inflation de la zone euro (2,5 − 4,0), même si
        // l'utilisateur affiche l'inflation française.
        reopened.set_country("hicp", Some("fr")).unwrap();
        if let Ok(mut cache) = reopened.cache.lock() {
            cache
                .series
                .push(series("deposit_rate", &[("2026-09-17", 2.5)]));
            let (real, _, _) = series_data(&cache, "real_rate").unwrap();
            assert_eq!(real.last().unwrap().value, -1.5);
        }
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn calendrier_publie_garde_hors_ligne() {
        let dir = temp_dir("calendrier");
        fs::create_dir_all(&dir).unwrap();
        // Copie locale d'un agenda.json qui va jusqu'en 2028 : reprise au lancement suivant.
        fs::write(
            dir.join("agenda.json"),
            r#"{"ecb_decisions": ["2027-12-16", "2028-02-03"], "hicp_flash": ["2028-01-05", "2028-02-01"]}"#,
        )
        .unwrap();
        let store = Store::load(dir.clone(), Lang::Fr);
        let view = store.view(NaiveDate::from_ymd_opt(2028, 1, 10).unwrap());
        assert_eq!(view.agenda.ecb, ["2028-02-03"]);
        assert_eq!(view.agenda.hicp, ["2028-02-01"]);
        // Copie illisible : dates intégrées.
        fs::write(dir.join("agenda.json"), "{").unwrap();
        let store = Store::load(dir.clone(), Lang::Fr);
        assert_eq!(store.calendar(), Calendar::builtin());
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn une_cle_bce_modifiee_invalide_le_cache() {
        let mut stale = series("hicp", &[("2026-10", 4.0)]);
        stale.key = "ICP.M.U2.N.000000.4.ANR".to_string(); // ancienne série
        let cache = CacheFile {
            version: CACHE_VERSION,
            series: vec![stale],
            ..CacheFile::default()
        };
        assert!(cached(&cache, "hicp").is_empty());
    }

    #[test]
    fn taux_annonce_affiche_jusqu_a_son_entree_en_vigueur() {
        let dir = temp_dir("taux-annonce");
        let store = Store::load(dir.clone(), Lang::Fr);
        let today = NaiveDate::from_ymd_opt(2026, 12, 22).unwrap();
        if let Ok(mut cache) = store.cache.lock() {
            cache.series = vec![series("deposit_rate", &[("2026-12-22", 2.5)])];
            cache.announced = Some(AnnouncedRate {
                decided: "2026-12-17".into(),
                effective: "2026-12-23".into(),
                value: 2.75,
            });
        }
        assert_eq!(store.view(today).announced.unwrap().value, 2.75);
        let note = store.note(today);
        assert!(note.sections[1].sentences[1]
            .replace('\u{a0}', " ")
            .contains("23 décembre 2026"));
        // Le lendemain, la série contient le nouveau taux : plus rien en attente.
        if let Ok(mut cache) = store.cache.lock() {
            cache.series = vec![series(
                "deposit_rate",
                &[("2026-12-22", 2.5), ("2026-12-23", 2.75)],
            )];
        }
        assert!(store.view(today).announced.is_none());
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn cache_d_une_version_precedente_relu() {
        // cache.json de la v0.8 : sans taux annoncé ni prévisions.
        let old = r#"{"version":1,"lastSuccess":5,"series":[]}"#;
        let cache: CacheFile = serde_json::from_str(old).unwrap();
        assert_eq!(cache.last_success, Some(5));
        assert!(cache.announced.is_none() && cache.forecasts.is_empty());
    }

    #[test]
    fn historique_long_prolonge_par_les_donnees_a_jour() {
        let dir = temp_dir("historique-long");
        let long = |id: &str, data: &[(&str, f64)]| {
            let cached = series(id, data);
            let long = LongSeries {
                key: cached.key,
                fetched_at: Utc::now().timestamp(), // récent : pas de téléchargement
                observations: cached.observations,
            };
            (id.to_string(), long)
        };
        let histories: LongHistories = [
            long(
                "hicp",
                &[("1999-01", 0.8), ("2016-11", 0.6), ("2026-10", 9.9)],
            ),
            long(
                "deposit_rate",
                &[("1999-01-04", 2.75), ("2016-11-30", -0.4)],
            ),
        ]
        .into();
        write_json(&dir.join("history.json"), &histories).unwrap();

        let store = Store::load(dir.clone(), Lang::Fr);
        if let Ok(mut cache) = store.cache.lock() {
            cache.series = vec![
                series("hicp", &[("2026-10", 4.0), ("2026-11", 3.7)]),
                series("deposit_rate", &[("2026-10-01", 2.5)]),
            ];
        }
        let today = NaiveDate::from_ymd_opt(2026, 12, 22).unwrap();
        let dates = |points: &[Observation]| -> Vec<String> {
            points.iter().map(|o| o.date.clone()).collect()
        };
        let all = store.history("hicp", MAX_LONG_MONTHS, today, None).unwrap();
        assert_eq!(dates(&all), ["1999-01", "2016-11", "2026-10", "2026-11"]);
        assert_eq!(all[2].value, 4.0); // la donnée à jour remplace l'ancienne
        let ten_years = store.history("hicp", 120, today, None).unwrap();
        assert_eq!(dates(&ten_years), ["2016-11", "2026-10", "2026-11"]);
        // Indicateur calculé : recalculé sur les deux historiques longs.
        let real = store
            .history("real_rate", MAX_LONG_MONTHS, today, None)
            .unwrap();
        assert_eq!(real[0].value, 1.95);
        assert_eq!(real[1].value, -1.0);
        assert_eq!(real.last().unwrap().value, -1.2);
        assert!(store.history("inconnu", 120, today, None).is_err());
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn carte_de_conjoncture_depuis_le_cache_et_l_historique_long() {
        let dir = temp_dir("carte");
        let months = |from: i32, to: i32| -> Vec<Observation> {
            (from..=to)
                .flat_map(|year| (1..=12).map(move |month| (year, month)))
                .map(|(year, month)| Observation {
                    date: format!("{year}-{month:02}"),
                    value: f64::from(year - 2000),
                })
                .filter(|o| o.date.as_str() <= "2026-11")
                .collect()
        };
        let filled = |id: &str, observations| CachedSeries {
            observations,
            ..series(id, &[])
        };
        let long: LongHistories = [(
            "hicp_fr".to_string(),
            LongSeries {
                key: series("hicp_fr", &[]).key,
                fetched_at: 0, // périmé : sert quand même, hors ligne
                observations: months(2000, 2021),
            },
        )]
        .into();
        write_json(&dir.join("history.json"), &long).unwrap();
        let store = Store::load(dir.clone(), Lang::Fr);
        assert!(store.map(Some("it")).unwrap().rows.is_empty()); // aucune donnée
        if let Ok(mut cache) = store.cache.lock() {
            cache.series = vec![
                filled("hicp_fr", months(2022, 2026)),
                filled("esi_fr", months(2022, 2026)),
                series("yield_fr", &[("2026-10", 4.89), ("2026-11", 4.81)]),
                series("yield_de", &[("2026-10", 3.41), ("2026-11", 3.29)]),
            ];
        }
        let map = store.map(Some("fr")).unwrap();
        assert_eq!(map.months.last().map(String::as_str), Some("2026-11"));
        let row = |id: &str| map.rows.iter().find(|r| r.id == id).unwrap();
        // Référence de 10 ans avec l'historique long, sinon ce que contient le cache.
        assert_eq!(row("hicp_fr").from.as_deref(), Some("2016-12"));
        assert_eq!(row("esi_fr").from.as_deref(), Some("2022-01"));
        let spread = row("spread_fr").cells.last().unwrap();
        assert!((spread.value.unwrap() - 1.52).abs() < 1e-9);
        assert_eq!(spread.rank, None); // deux mois seulement
        assert!(store.map(Some("xx")).is_err());
        assert!(store.sheet(Some("xx"), None).is_err());
        let sheet = store.sheet(Some("fr"), None).unwrap();
        assert_eq!(sheet.rows[0].latest.as_ref().unwrap().date, "2026-11");
        // Écart entre deux pays au choix, avec son historique.
        let today = NaiveDate::from_ymd_opt(2026, 12, 22).unwrap();
        let pair = store.history("spread_de_fr", 60, today, None).unwrap();
        assert!((pair.last().unwrap().value + 1.52).abs() < 1e-9);
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn journal_enregistre_verifie_et_fige() {
        let dir = std::env::temp_dir().join(format!("glaux-journal-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        let store = Store::load(dir.clone(), Lang::Fr);
        let today = NaiveDate::from_ymd_opt(2026, 12, 23).unwrap();
        let target = ("hicp", "2026-12");
        // Jamais actualisé : on ne sait pas ce qui est déjà publié.
        assert_eq!(
            store.add_forecast(target, 3.4, "", today).unwrap_err(),
            "stale"
        );
        {
            let mut cache = store.cache.lock().unwrap();
            cache.last_success = Some(Utc::now().timestamp());
            cache.series.push(series("hicp", &[("2026-11", 3.7)]));
        }
        store.add_forecast(target, 3.4, "Énergie", today).unwrap();
        let view = store.add_forecast(target, 3.3, "", today).unwrap();
        assert_eq!(view.removable, [2, 1]);
        assert_eq!(store.remove_forecast(2, today).unwrap().entries.len(), 1);
        // Le lendemain, la prévision fait partie du bilan ; elle survit à un redémarrage.
        let tomorrow = NaiveDate::from_ymd_opt(2026, 12, 24).unwrap();
        assert!(store.remove_forecast(1, tomorrow).is_err());
        let store = Store::load(dir.clone(), Lang::Fr);
        {
            let mut cache = store.cache.lock().unwrap();
            cache
                .series
                .push(series("hicp", &[("2026-11", 3.7), ("2026-12", 3.5)]));
        }
        let view = store
            .journal(NaiveDate::from_ymd_opt(2027, 1, 6).unwrap())
            .unwrap();
        assert_eq!(view.entries[0].actual.as_ref().unwrap().value, 3.5);
        assert_eq!(view.score.unwrap().closer, 1);
        // Fichier abîmé : mis de côté, pas écrasé.
        fs::write(dir.join("journal.json"), "[{").unwrap();
        assert!(Store::load(dir.clone(), Lang::Fr)
            .journal(today)
            .unwrap()
            .entries
            .is_empty());
        assert!(dir.join("journal.illisible.json").exists());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn courbe_des_taux_telechargee_en_dernier() {
        let mut sources = vec!["yc_10y", "yc_2y", "deposit_rate", "m3", "hicp", "loans_nfc"];
        sources.sort_by_key(|id| long_download_rank(id));
        assert_eq!(
            sources,
            ["hicp", "deposit_rate", "m3", "loans_nfc", "yc_10y", "yc_2y"]
        );
    }

    #[test]
    fn nouveautes_reperees_et_gardees() {
        let dir = temp_dir("nouveautes");
        let store = Store::load(dir.clone(), Lang::Fr);
        let cache = cache_with(vec![
            series("hicp_fr", &[("2026-10", 3.7)]),
            series("yield_10y", &[("2026-12-21", 3.8)]),
        ]);
        let received = series("hicp_fr", &[("2026-10", 3.7), ("2026-11", 3.1)]);
        let now = Utc::now().timestamp();
        let found = series_news(&cache, &received, now);
        assert_eq!(found.len(), 1);
        // Taux de marché quotidien : jamais dans « Quoi de neuf ».
        let daily = series("yield_10y", &[("2026-12-22", 3.9)]);
        assert!(series_news(&cache, &daily, now).is_empty());
        store.add_news(found.clone(), now);
        assert_eq!(Store::load(dir.clone(), Lang::Fr).news(), found);
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn series_d_un_historique_long() {
        assert_eq!(source_series("hicp_fr"), Some(vec!["hicp_fr"]));
        assert_eq!(source_series("esi_gr"), Some(vec!["esi_gr"]));
        assert_eq!(source_series("us_cpi"), Some(vec!["us_cpi"]));
        assert_eq!(source_series("slope"), Some(vec!["yc_10y", "yc_2y"]));
        assert_eq!(
            source_series("spread_it"),
            Some(vec!["yield_it", "yield_de"])
        );
        assert_eq!(
            source_series("spread_fr_it"),
            Some(vec!["yield_fr", "yield_it"])
        );
        assert_eq!(source_series("spread_fr_fr"), None);
        assert_eq!(source_series("spread_fr_xx"), None);
        assert_eq!(source_series("spread_xx"), None);
        // Tout indicateur calculé a ses séries.
        assert!(DERIVED.iter().all(|(id, _)| source_series(id).is_some()));
    }

    #[test]
    fn reprise_des_seules_requetes_en_echec() {
        let attempt = |failed: &[&'static str]| Attempt {
            full_at: 10_000,
            failed: failed.to_vec(),
        };
        let slow = attempt(&["estr", "loans"]);
        assert_eq!(
            retry_only(Some(&slow), None, 10_300),
            Some(vec!["estr", "loans"])
        );
        // Une heure plus tard, ou après une publication attendue : tout est repris.
        assert_eq!(retry_only(Some(&slow), None, 14_000), None);
        assert_eq!(retry_only(Some(&slow), Some(10_200), 10_300), None);
        assert!(retry_only(Some(&slow), Some(9_000), 10_300).is_some());
        // Aucun échec, ou premier lancement : actualisation complète.
        assert_eq!(retry_only(Some(&attempt(&[])), None, 10_300), None);
        assert_eq!(retry_only(None, None, 10_300), None);
    }

    /// Test réel (nécessite Internet) : cargo test -- --ignored --nocapture
    #[test]
    #[ignore]
    fn telecharge_des_historiques_longs() {
        let dir = temp_dir("historique-reel");
        let store = Store::load(dir.clone(), Lang::Fr);
        let today = Local::now().date_naive();
        for id in [
            "hicp_fr",
            "real_rate",
            "slope",
            "spread_it",
            "esi",
            "us_cpi",
            "us_policy_rate",
        ] {
            let started = Instant::now();
            let points = store.history(id, MAX_LONG_MONTHS, today, None).unwrap();
            println!(
                "OK   {id:<16} {} points depuis {} ({:.1} s)",
                points.len(),
                points[0].date,
                started.elapsed().as_secs_f32()
            );
            assert!(points[0].date.as_str() < "2009");
        }
        let _ = fs::remove_dir_all(dir);
    }
}
