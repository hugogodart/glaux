// Fenêtre « Conjoncture » (v1.0) : carte de conjoncture et « Quoi de neuf ».
//
// Carte : une ligne par indicateur, une colonne par mois (13 mois), pour la zone euro ou un pays.
// La couleur d'une case dit où se place la valeur dans l'historique de l'indicateur : son rang
// centile sur les 10 dernières années (0 : la plus basse, 1 : la plus haute). Un rang plutôt
// qu'un écart à la moyenne : les trimestres du Covid (−11 %, +12 %) gonflent tellement l'écart
// type du PIB que toutes les autres cases paraîtraient neutres.
// Aucun jugement « bon / mauvais » : seulement haut ou bas pour cet indicateur.
//
// « Quoi de neuf » : nouvelles périodes publiées et révisions repérées à chaque actualisation,
// en comparant les données reçues à celles du cache.
//
// Aucun accès réseau ici : tout est testable avec `cargo test`.

use chrono::{Datelike, Months, NaiveDate};
use serde::{Deserialize, Serialize};

use crate::data::{parse_period, values_at_dates, Frequency, Observation};
use crate::ecb::COUNTRIES;

/// Mois affichés : un an, plus le même mois de l'année précédente.
pub const MAP_MONTHS: u32 = 13;

/// Période de référence des couleurs (10 ans).
pub const REFERENCE_MONTHS: u32 = 10 * 12;

/// Valeurs nécessaires pour donner une couleur : 2 ans de données au moins.
const MIN_MONTHS_COVERED: usize = 24;

/// Lignes de la carte, par thème. `{c}` : code du pays choisi.
/// PIB sur 1 an absent : la même information que le PIB sur 1 trimestre, en plus lissé.
const COMMON_ROWS: [(&str, &str); 12] = [
    ("prices", "hicp"),
    ("prices", "core_inflation"),
    ("prices", "services_inflation"),
    ("prices", "goods_inflation"),
    ("prices", "food_inflation"),
    ("prices", "energy_inflation"),
    ("activity", "gdp_qoq"),
    ("activity", "esi"),
    ("activity", "consumer_confidence"),
    ("activity", "industry"),
    ("activity", "retail"),
    ("jobs", "unemployment"),
];

/// Taux, monnaie et crédit : zone euro seulement.
const EURO_ROWS: [(&str, &str); 7] = [
    ("rates", "deposit_rate"),
    ("rates", "real_rate"),
    ("rates", "yield_10y"),
    ("rates", "slope"),
    ("rates", "m3"),
    ("rates", "loans_nfc"),
    ("rates", "loans_hh"),
];

/// Lignes de la carte : (thème, identifiant de la série affichée).
pub fn map_rows(country: Option<&str>) -> Vec<(&'static str, String)> {
    let Some(code) = country else {
        return COMMON_ROWS
            .iter()
            .chain(&EURO_ROWS)
            .map(|(theme, id)| (*theme, id.to_string()))
            .collect();
    };
    let mut rows: Vec<(&'static str, String)> = COMMON_ROWS
        .iter()
        .map(|(theme, id)| (*theme, format!("{id}_{code}")))
        .collect();
    rows.push(("rates", format!("yield_{code}")));
    // L'Allemagne est la référence des écarts de taux.
    if code != "de" {
        rows.push(("rates", format!("spread_{code}")));
    }
    rows
}

/// Une case : valeur du mois (ou du trimestre) et rang centile sur la période de référence.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct MapCell {
    /// Période de la donnée (« 2026-11 », « 2026-Q3 »).
    pub period: String,
    /// Colonnes occupées : 1, ou jusqu'à 3 pour un trimestre.
    pub span: u32,
    pub value: Option<f64>,
    /// De 0 (la plus basse) à 1 (la plus haute). None : trop peu d'historique.
    pub rank: Option<f64>,
}

/// Une ligne de la carte.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct MapRow {
    pub id: String,
    pub theme: &'static str,
    pub cells: Vec<MapCell>,
    /// Médiane, plus bas et plus haut de la période de référence (infobulle).
    pub median: Option<f64>,
    pub min: Option<f64>,
    pub max: Option<f64>,
    /// Début réel de la période de référence (« 2016-12 ») : plus court que 10 ans tant que
    /// l'historique long n'est pas téléchargé, ou si la série est récente.
    pub from: Option<String>,
}

/// La carte complète, telle qu'envoyée à l'interface.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct MapView {
    pub country: Option<String>,
    /// Mois des colonnes (« 2025-11 » … « 2026-11 »).
    pub months: Vec<String>,
    pub rows: Vec<MapRow>,
}

/// Premier jour du mois.
fn month_start(date: NaiveDate) -> NaiveDate {
    date.with_day(1).unwrap_or(date)
}

fn months_before(date: NaiveDate, months: u32) -> NaiveDate {
    date.checked_sub_months(Months::new(months)).unwrap_or(date)
}

fn month_text(date: NaiveDate) -> String {
    date.format("%Y-%m").to_string()
}

/// Dernière colonne : le mois le plus récent publié par une série mensuelle de la carte. Les
/// taux quotidiens du mois en cours n'ouvrent pas une colonne à eux seuls.
pub fn last_month<'a>(monthly: impl Iterator<Item = &'a [Observation]>) -> Option<NaiveDate> {
    monthly
        .filter_map(|observations| parse_period(&observations.last()?.date))
        .max()
}

/// Ramène une série à une valeur par mois :
/// - taux en escalier (taux de dépôt) : valeur en vigueur le dernier jour du mois ;
/// - autre série quotidienne : moyenne du mois ;
/// - série mensuelle ou trimestrielle : telle quelle.
pub fn by_month(
    observations: &[Observation],
    frequency: Frequency,
    step: bool,
    last: NaiveDate,
) -> Vec<Observation> {
    if frequency != Frequency::Daily {
        return observations.to_vec();
    }
    if step {
        let Some(first) = observations.first().and_then(|o| parse_period(&o.date)) else {
            return Vec::new();
        };
        let mut months = Vec::new();
        let mut month = month_start(first);
        while month <= last {
            months.push(month);
            match month.checked_add_months(Months::new(1)) {
                Some(next) => month = next,
                None => break,
            }
        }
        let ends: Vec<NaiveDate> = months
            .iter()
            .map(|m| {
                m.checked_add_months(Months::new(1))
                    .and_then(|next| next.pred_opt())
                    .unwrap_or(*m)
            })
            .collect();
        return months
            .iter()
            .zip(values_at_dates(observations, &ends))
            .filter_map(|(month, value)| {
                Some(Observation {
                    date: month_text(*month),
                    value: value?,
                })
            })
            .collect();
    }
    // Dates croissantes : les jours d'un même mois se suivent.
    let mut months: Vec<(String, f64, u32)> = Vec::new();
    for o in observations {
        let Some(month) = o.date.get(..7) else {
            continue;
        };
        match months.last_mut() {
            Some((current, sum, count)) if current == month => {
                *sum += o.value;
                *count += 1;
            }
            _ => months.push((month.to_string(), o.value, 1)),
        }
    }
    months
        .into_iter()
        .map(|(date, sum, count)| Observation {
            date,
            value: sum / f64::from(count),
        })
        .collect()
}

/// Rang centile de `value` dans `sorted` (croissant) : part des valeurs plus basses, les
/// égales comptées pour moitié.
fn rank_of(value: f64, sorted: &[f64]) -> f64 {
    let below = sorted.iter().filter(|v| **v < value - 1e-9).count() as f64;
    let equal = sorted
        .iter()
        .filter(|v| (**v - value).abs() <= 1e-9)
        .count() as f64;
    (below + equal / 2.0) / sorted.len() as f64
}

fn median_of(sorted: &[f64]) -> Option<f64> {
    let middle = sorted.len() / 2;
    match sorted.len() {
        0 => None,
        n if n % 2 == 1 => Some(sorted[middle]),
        _ => Some((sorted[middle - 1] + sorted[middle]) / 2.0),
    }
}

/// Une ligne : `observations` a une valeur par mois (voir `by_month`) ou par trimestre.
/// `last` : mois de la dernière colonne.
pub fn map_row(
    id: &str,
    theme: &'static str,
    observations: &[Observation],
    frequency: Frequency,
    last: NaiveDate,
) -> MapRow {
    let first_column = months_before(last, MAP_MONTHS - 1);
    let reference_start = months_before(last, REFERENCE_MONTHS - 1);
    let dated: Vec<(NaiveDate, &Observation)> = observations
        .iter()
        .filter_map(|o| Some((parse_period(&o.date)?, o)))
        .filter(|(date, _)| *date <= last)
        .collect();
    let reference: Vec<&(NaiveDate, &Observation)> = dated
        .iter()
        .filter(|(date, _)| *date >= reference_start)
        .collect();
    let mut sorted: Vec<f64> = reference.iter().map(|(_, o)| o.value).collect();
    sorted.sort_by(f64::total_cmp);
    let period_months = if frequency == Frequency::Quarterly {
        3
    } else {
        1
    };
    let enough = sorted.len() * period_months >= MIN_MONTHS_COVERED;

    let mut cells: Vec<MapCell> = Vec::new();
    for column in 0..MAP_MONTHS {
        let month = months_before(last, MAP_MONTHS - 1 - column);
        debug_assert!(month >= first_column);
        // Premier jour de la période qui contient ce mois (mois, ou trimestre).
        let start = if frequency == Frequency::Quarterly {
            NaiveDate::from_ymd_opt(month.year(), (month.month0() / 3) * 3 + 1, 1).unwrap_or(month)
        } else {
            month
        };
        let period = if frequency == Frequency::Quarterly {
            format!("{}-Q{}", start.year(), start.month0() / 3 + 1)
        } else {
            month_text(month)
        };
        if let Some(cell) = cells.last_mut().filter(|cell| cell.period == period) {
            cell.span += 1;
            continue;
        }
        let value = dated
            .iter()
            .find(|(date, _)| *date == start)
            .map(|(_, o)| o.value);
        cells.push(MapCell {
            period,
            span: 1,
            value,
            rank: value.filter(|_| enough).map(|v| rank_of(v, &sorted)),
        });
    }
    MapRow {
        id: id.to_string(),
        theme,
        cells,
        median: median_of(&sorted),
        min: sorted.first().copied(),
        max: sorted.last().copied(),
        from: reference.first().map(|(_, o)| o.date.clone()),
    }
}

/// Mois des colonnes.
pub fn map_columns(last: NaiveDate) -> Vec<String> {
    (0..MAP_MONTHS)
        .rev()
        .map(|back| month_text(months_before(last, back)))
        .collect()
}

// ---------- Fiche pays ----------

/// Valeur d'un pays.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct CountryValue {
    pub country: &'static str,
    pub value: f64,
}

/// Une ligne de la fiche. Toutes les comparaisons portent sur la période de `latest` : comparer
/// le chômage français d'octobre à celui de la zone euro de novembre serait faux.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct SheetRow {
    /// Série du pays ou de la zone euro (« hicp_fr », « hicp »).
    pub id: String,
    pub theme: &'static str,
    pub latest: Option<Observation>,
    /// Période précédente.
    pub previous: Option<Observation>,
    /// Pays : valeur de la zone euro, ou du pays de comparaison, à la même période.
    pub reference: Option<f64>,
    /// Pays : place parmi les pays qui ont publié cette période (1 : la valeur la plus élevée).
    pub rank: Option<usize>,
    /// Nombre de pays comparés.
    pub compared: usize,
    /// Pays aux valeurs la plus haute et la plus basse à cette période.
    pub highest: Option<CountryValue>,
    pub lowest: Option<CountryValue>,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct SheetView {
    pub country: Option<String>,
    /// Pays de comparaison (None : la zone euro).
    pub compare: Option<String>,
    pub rows: Vec<SheetRow>,
}

/// Pays comparés au minimum : en dessous, un classement n'a pas de sens.
const MIN_COMPARED: usize = 5;

/// Fiche d'un pays (ou de la zone euro). `get` : observations d'une série par son identifiant.
/// `compare` : pays de comparaison, à la place de la zone euro ; l'écart de taux se calcule alors
/// avec lui (« spread_fr_it ») et non avec l'Allemagne, référence habituelle des marchés.
pub fn sheet(
    country: Option<&str>,
    compare: Option<&str>,
    get: &dyn Fn(&str) -> Vec<Observation>,
) -> SheetView {
    // Un pays comparé à lui-même, ou une comparaison pour la zone euro : rien à comparer.
    let compare = compare.filter(|code| country.is_some_and(|own| own != *code));
    let mut rows = map_rows(country);
    if let (Some(own), Some(other)) = (country, compare.filter(|code| *code != "de")) {
        rows.retain(|(_, id)| !id.starts_with("spread_"));
        rows.push(("rates", format!("spread_{own}_{other}")));
    }
    // Le PIB sur 1 an, absent de la carte, suit le PIB sur 1 trimestre.
    if let Some(place) = rows.iter().position(|(_, id)| id.starts_with("gdp_qoq")) {
        let id = rows[place].1.replace("gdp_qoq", "gdp_yoy");
        rows.insert(place + 1, ("activity", id));
    }
    let rows = rows
        .into_iter()
        .map(|(theme, id)| {
            // « hicp_fr » → « hicp » ; les taux de la zone euro n'existent pas par pays.
            let base = country
                .and_then(|code| id.strip_suffix(&format!("_{code}")))
                .unwrap_or(&id)
                .to_string();
            let observations = get(&id);
            let latest = observations.last().cloned();
            let at = |series: &str| {
                let date = &latest.as_ref()?.date;
                get(series)
                    .iter()
                    .rev()
                    .find(|o| o.date == *date)
                    .map(|o| o.value)
            };
            let by_country = theme != "rates" || country.is_some();
            let mut values: Vec<CountryValue> = COUNTRIES
                .into_iter()
                .filter(|_| by_country)
                .filter_map(|code| {
                    let value = at(&format!("{base}_{code}"))?;
                    Some(CountryValue {
                        country: code,
                        value,
                    })
                })
                .collect();
            values.sort_by(|a, b| b.value.total_cmp(&a.value));
            if values.len() < MIN_COMPARED {
                values.clear();
            }
            let own = latest
                .as_ref()
                .filter(|_| country.is_some())
                .map(|o| o.value);
            SheetRow {
                theme,
                previous: observations.iter().rev().nth(1).cloned(),
                // Zone euro : pas de taux à 10 ans mensuel comparable à celui d'un pays.
                reference: match (country, compare) {
                    (Some(_), Some(other)) => at(&format!("{base}_{other}")),
                    (Some(_), None) if theme != "rates" => at(&base),
                    _ => None,
                },
                rank: own
                    .filter(|_| !values.is_empty())
                    // Ex æquo : même place.
                    .map(|v| 1 + values.iter().filter(|c| c.value > v + 1e-9).count()),
                compared: values.len(),
                highest: values.first().cloned(),
                lowest: values.last().cloned(),
                latest,
                id,
            }
        })
        .collect();
    SheetView {
        country: country.map(str::to_string),
        compare: compare.map(str::to_string),
        rows,
    }
}

// ---------- Quoi de neuf ----------

/// Ce qui a changé.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum NewsKind {
    /// Nouvelle période publiée ; `previous` : la période d'avant.
    New,
    /// Dernière période connue révisée ; `previous` : l'ancienne valeur.
    Revised,
    /// Taux de dépôt décidé, avant sa date d'effet ; `previous` : le taux en vigueur.
    Announced,
    /// Nouvelles prévisions (`id` : « ecb » ou « spf »), sans valeur.
    Forecast,
}

/// Une nouveauté, gardée dans news.json.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct News {
    /// Date de l'actualisation qui l'a repérée (secondes Unix).
    pub at: i64,
    pub kind: NewsKind,
    pub id: String,
    /// Période, date d'effet d'un taux, ou édition de prévisions.
    pub date: String,
    pub value: Option<f64>,
    pub previous: Option<f64>,
}

/// Durée de vie d'une nouveauté : 60 jours, et `MAX_NEWS` au plus.
const NEWS_MAX_AGE_SECS: i64 = 60 * 24 * 60 * 60;
const MAX_NEWS: usize = 600;

/// Vrai si les deux valeurs s'affichent différemment à une décimale près.
fn visibly_different(a: f64, b: f64) -> bool {
    let shown = |v: f64| (v * 10.0).round();
    (shown(a) - shown(b)).abs() > 0.5
}

/// Nouveautés d'une série entre le cache (`old`) et les données reçues (`new`). Rien si la série
/// n'était pas suivie : tout serait « nouveau ».
/// Taux en escalier : seulement un changement de niveau.
pub fn changes(
    id: &str,
    old: &[Observation],
    new: &[Observation],
    step: bool,
    at: i64,
) -> Vec<News> {
    let (Some(known), Some(latest)) = (old.last(), new.last()) else {
        return Vec::new();
    };
    let news = |kind, o: &Observation, previous| News {
        at,
        kind,
        id: id.to_string(),
        date: o.date.clone(),
        value: Some(o.value),
        previous,
    };
    if step {
        if (latest.value - known.value).abs() < 1e-9 {
            return Vec::new();
        }
        // Date du changement : premier jour au nouveau niveau.
        let first = new
            .iter()
            .rev()
            .take_while(|o| (o.value - latest.value).abs() < 1e-9)
            .last()
            .unwrap_or(latest);
        return vec![news(NewsKind::New, first, Some(known.value))];
    }
    let mut found = Vec::new();
    // Même format de date dans une série : ordre du texte.
    if latest.date > known.date {
        let previous = new.iter().rev().nth(1).map(|o| o.value);
        found.push(news(NewsKind::New, latest, previous));
    }
    let revised = new
        .iter()
        .rev()
        .find(|o| o.date == known.date)
        .filter(|o| visibly_different(o.value, known.value));
    if let Some(o) = revised {
        found.push(news(NewsKind::Revised, o, Some(known.value)));
    }
    found
}

/// Ajoute des nouveautés, retire les plus anciennes (la plus récente en premier).
pub fn keep_recent(mut all: Vec<News>, now: i64) -> Vec<News> {
    all.retain(|n| now - n.at < NEWS_MAX_AGE_SECS);
    all.sort_by_key(|n| std::cmp::Reverse(n.at)); // tri stable
    all.truncate(MAX_NEWS);
    all
}

#[cfg(test)]
mod tests {
    use super::*;

    fn obs(date: &str, value: f64) -> Observation {
        Observation {
            date: date.to_string(),
            value,
        }
    }

    fn day(text: &str) -> NaiveDate {
        parse_period(text).unwrap()
    }

    /// `count` mois se terminant en `last`, de valeur `value(k)` (k = 0 : le plus ancien).
    fn monthly(last: &str, count: u32, value: impl Fn(u32) -> f64) -> Vec<Observation> {
        (0..count)
            .map(|k| {
                obs(
                    &month_text(months_before(day(last), count - 1 - k)),
                    value(k),
                )
            })
            .collect()
    }

    #[test]
    fn lignes_de_la_carte_selon_le_pays() {
        let euro = map_rows(None);
        assert_eq!(euro.len(), 19);
        assert!(euro.contains(&("rates", "deposit_rate".to_string())));
        let france = map_rows(Some("fr"));
        assert_eq!(france.len(), 14);
        assert_eq!(france[0], ("prices", "hicp_fr".to_string()));
        assert_eq!(france[13], ("rates", "spread_fr".to_string()));
        // Pas d'écart de l'Allemagne avec elle-même.
        assert_eq!(map_rows(Some("de")).len(), 13);
    }

    #[test]
    fn colonnes_et_rangs_sur_dix_ans() {
        // 15 ans de données croissantes : seules les 10 dernières années comptent.
        let row = map_row(
            "hicp",
            "prices",
            &monthly("2026-11", 180, f64::from),
            Frequency::Monthly,
            day("2026-11"),
        );
        assert_eq!(row.cells.len(), 13);
        assert_eq!(row.cells[0].period, "2025-11");
        assert_eq!(row.cells[12].period, "2026-11");
        assert_eq!(row.from.as_deref(), Some("2016-12"));
        assert_eq!((row.min, row.max), (Some(60.0), Some(179.0)));
        assert_eq!(row.median, Some(119.5));
        // La dernière valeur est la plus haute des 120 : 119 plus basses, elle-même pour moitié.
        let top = row.cells[12].rank.unwrap();
        assert!((top - 119.5 / 120.0).abs() < 1e-9);
    }

    #[test]
    fn trimestre_etale_sur_ses_mois() {
        let gdp: Vec<Observation> = (2022..=2026)
            .flat_map(|y| (1..=4).map(move |q| obs(&format!("{y}-Q{q}"), f64::from(q))))
            .filter(|o| o.date.as_str() <= "2026-Q3")
            .collect();
        let row = map_row(
            "gdp_qoq",
            "activity",
            &gdp,
            Frequency::Quarterly,
            day("2026-11"),
        );
        let cells: Vec<(&str, u32, Option<f64>)> = row
            .cells
            .iter()
            .map(|c| (c.period.as_str(), c.span, c.value))
            .collect();
        assert_eq!(
            cells,
            [
                ("2025-Q4", 2, Some(4.0)),
                ("2026-Q1", 3, Some(1.0)),
                ("2026-Q2", 3, Some(2.0)),
                ("2026-Q3", 3, Some(3.0)),
                ("2026-Q4", 2, None), // pas encore publié
            ]
        );
        assert_eq!(row.cells.iter().map(|c| c.span).sum::<u32>(), MAP_MONTHS);
    }

    #[test]
    fn le_covid_n_ecrase_pas_les_autres_trimestres() {
        // Avec un écart type, −11 et +12 rendraient 0,7 indiscernable de la moyenne.
        let mut values: Vec<f64> = (0..40).map(|k| 0.2 + 0.01 * f64::from(k % 20)).collect();
        values[10] = -11.0;
        values[11] = 12.0;
        values[39] = 0.7;
        let gdp: Vec<Observation> = values
            .iter()
            .enumerate()
            .map(|(k, v)| obs(&format!("{}-Q{}", 2017 + k / 4, k % 4 + 1), *v))
            .collect();
        let row = map_row(
            "gdp_qoq",
            "activity",
            &gdp,
            Frequency::Quarterly,
            day("2026-12"),
        );
        assert!(row.cells.last().unwrap().rank.unwrap() > 0.9);
    }

    #[test]
    fn sans_historique_pas_de_couleur() {
        let row = map_row(
            "hicp",
            "prices",
            &monthly("2026-11", 14, f64::from),
            Frequency::Monthly,
            day("2026-11"),
        );
        assert!(row.cells[12].value.is_some() && row.cells[12].rank.is_none());
        let empty = map_row("hicp", "prices", &[], Frequency::Monthly, day("2026-11"));
        assert_eq!(empty.cells.len(), 13);
        assert_eq!((empty.median, empty.from), (None, None));
    }

    #[test]
    fn series_quotidiennes_ramenees_au_mois() {
        let yields = [
            obs("2026-10-30", 3.0),
            obs("2026-11-02", 3.2),
            obs("2026-11-03", 3.4),
        ];
        let months = by_month(&yields, Frequency::Daily, false, day("2026-11"));
        assert_eq!(months.len(), 2);
        assert!((months[1].value - 3.3).abs() < 1e-9);
        // Taux de dépôt : niveau en vigueur à la fin du mois, même sans observation ce mois-là.
        let rate = [obs("2026-09-15", 2.25), obs("2026-09-16", 2.5)];
        let months = by_month(&rate, Frequency::Daily, true, day("2026-11"));
        assert_eq!(
            months,
            [
                obs("2026-09", 2.5),
                obs("2026-10", 2.5),
                obs("2026-11", 2.5)
            ]
        );
    }

    #[test]
    fn fiche_compare_la_meme_periode() {
        // La zone euro a déjà novembre ; la France s'arrête à octobre.
        let get = |id: &str| match id {
            "unemployment" => vec![obs("2026-10", 6.5), obs("2026-11", 6.4)],
            "unemployment_fr" => vec![obs("2026-09", 8.4), obs("2026-10", 8.3)],
            "unemployment_es" => vec![obs("2026-10", 10.1), obs("2026-11", 7.0)],
            "unemployment_de" => vec![obs("2026-10", 4.1)],
            "unemployment_it" => vec![obs("2026-10", 6.3)],
            "unemployment_nl" => vec![obs("2026-10", 4.0)],
            _ => Vec::new(),
        };
        let view = sheet(Some("fr"), None, &get);
        let row = view
            .rows
            .iter()
            .find(|r| r.id == "unemployment_fr")
            .unwrap();
        assert_eq!(row.reference, Some(6.5));
        assert_eq!((row.rank, row.compared), (Some(2), 5));
        assert_eq!(row.highest.as_ref().unwrap().country, "es");
        assert_eq!(row.lowest.as_ref().unwrap().country, "nl");
        assert_eq!(row.previous.as_ref().unwrap().value, 8.4);
        // Zone euro : pas de place, mais la fourchette des pays ; moins de 5 pays en novembre.
        let view = sheet(None, None, &get);
        let row = view.rows.iter().find(|r| r.id == "unemployment").unwrap();
        assert_eq!((row.rank, row.compared, row.reference), (None, 0, None));
        assert!(view.rows.iter().any(|r| r.id == "gdp_yoy"));
        assert!(view
            .rows
            .iter()
            .all(|r| r.id != "gdp_yoy" || r.latest.is_none()));
    }

    #[test]
    fn fiche_comparee_a_un_autre_pays() {
        let get = |id: &str| match id {
            "hicp_fr" => vec![obs("2026-11", 3.1)],
            "hicp_it" => vec![obs("2026-11", 5.6)],
            "yield_fr" => vec![obs("2026-11", 4.81)],
            "yield_it" => vec![obs("2026-11", 4.50)],
            "spread_fr_it" => vec![obs("2026-11", 0.31)],
            _ => Vec::new(),
        };
        let row = |view: &SheetView, id: &str| view.rows.iter().find(|r| r.id == id).cloned();
        let view = sheet(Some("fr"), Some("it"), &get);
        assert_eq!(view.compare.as_deref(), Some("it"));
        assert_eq!(row(&view, "hicp_fr").unwrap().reference, Some(5.6));
        assert_eq!(row(&view, "yield_fr").unwrap().reference, Some(4.50));
        // L'écart avec l'Italie remplace celui avec l'Allemagne.
        assert!(row(&view, "spread_fr").is_none());
        assert_eq!(
            row(&view, "spread_fr_it").unwrap().latest.unwrap().value,
            0.31
        );
        // Avec l'Allemagne : la série habituelle. L'Allemagne face à un autre pays : un écart.
        assert!(row(&sheet(Some("fr"), Some("de"), &get), "spread_fr").is_some());
        assert!(row(&sheet(Some("de"), Some("it"), &get), "spread_de_it").is_some());
        assert!(row(&sheet(Some("de"), None, &get), "spread_de_it").is_none());
        // Comparaisons sans objet ignorées.
        assert_eq!(sheet(Some("fr"), Some("fr"), &get).compare, None);
        assert_eq!(sheet(None, Some("fr"), &get).compare, None);
    }

    #[test]
    fn nouvelle_periode_et_revision() {
        let old = [obs("2026-Q2", 0.5), obs("2026-Q3", 0.3)];
        let new = [
            obs("2026-Q2", 0.5),
            obs("2026-Q3", 0.4),
            obs("2026-Q4", 0.2),
        ];
        let news = changes("gdp_qoq", &old, &new, false, 10);
        assert_eq!(news.len(), 2);
        assert_eq!(
            (news[0].kind, news[0].value, news[0].previous),
            (NewsKind::New, Some(0.2), Some(0.4))
        );
        assert_eq!(
            (news[1].kind, news[1].date.as_str(), news[1].previous),
            (NewsKind::Revised, "2026-Q3", Some(0.3))
        );
        // Révision invisible à l'arrondi, série inconnue avant : rien.
        assert!(changes(
            "hicp",
            &[obs("2026-11", 2.31)],
            &[obs("2026-11", 2.33)],
            false,
            0
        )
        .is_empty());
        assert!(changes("hicp", &[], &new, false, 0).is_empty());
    }

    #[test]
    fn taux_directeur_seulement_s_il_change() {
        let old = [obs("2026-12-21", 2.5)];
        let same = [obs("2026-12-21", 2.5), obs("2026-12-22", 2.5)];
        assert!(changes("deposit_rate", &old, &same, true, 0).is_empty());
        let raised = [
            obs("2026-12-22", 2.5),
            obs("2026-12-23", 2.75),
            obs("2026-12-24", 2.75),
        ];
        let news = changes("deposit_rate", &old, &raised, true, 0);
        assert_eq!(news.len(), 1);
        assert_eq!(
            (news[0].date.as_str(), news[0].previous),
            ("2026-12-23", Some(2.5))
        );
    }

    #[test]
    fn nouveautes_anciennes_retirees() {
        let item = |at| News {
            at,
            kind: NewsKind::New,
            id: "hicp".into(),
            date: "2026-11".into(),
            value: Some(2.0),
            previous: None,
        };
        let now = 100 * 24 * 60 * 60;
        let kept = keep_recent(vec![item(0), item(now - 10), item(now)], now);
        assert_eq!(
            kept.iter().map(|n| n.at).collect::<Vec<_>>(),
            [now, now - 10]
        );
    }
}
