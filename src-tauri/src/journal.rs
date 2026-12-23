// Journal de prévisions (v1.2) : l'utilisateur écrit une prévision datée, Glaux la compare au
// chiffre publié. Trois règles pour que le bilan soit honnête :
// - seulement une période qui n'est pas encore publiée (pour un taux de marché : pas commencée) ;
// - une prévision enregistrée ne se modifie plus ; elle ne se supprime que le jour même ;
// - le chiffre retenu est le premier reçu par Glaux : une révision ne change pas le bilan.
// Point de comparaison : « rien ne change », c'est-à-dire le dernier chiffre connu ce jour-là.
//
// Aucun accès réseau ici ; les prévisions sont dans journal.json (store.rs).

use chrono::{Datelike, Days, Months, NaiveDate};
use serde::{Deserialize, Serialize};

use crate::conjuncture::by_month;
use crate::data::{parse_period, values_at_dates, Frequency, Observation};
use crate::ecb::COUNTRIES;
use crate::key_rates::AnnouncedRate;

/// Longueur maximale de l'explication, en caractères.
pub const MAX_REASON_CHARS: usize = 400;

/// Périodes proposées au plus : 6 mois, 4 trimestres, 8 décisions de la BCE.
const MONTHS_AHEAD: u32 = 6;
const QUARTERS_AHEAD: u32 = 4;
const DECISIONS_AHEAD: usize = 8;

/// Une décision de la BCE s'applique 6 jours plus tard : le 7e jour, la série la contient.
const RATE_IN_FORCE_DAYS: u64 = 7;

/// Indicateurs à prévoir ; les quatre premiers existent aussi par pays.
const COMMON: [&str; 4] = ["hicp", "core_inflation", "gdp_qoq", "unemployment"];
const DEPOSIT: &str = "deposit_rate";
const EURO_YIELD: &str = "yield_10y";

/// Une prévision enregistrée.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Entry {
    pub id: u32,
    /// Jour de la prévision.
    pub made: String,
    /// Série prévue : « hicp », « hicp_fr », « deposit_rate », « yield_fr »…
    pub series: String,
    /// « 2026-12 », « 2026-Q4 », ou jour de la décision de la BCE.
    pub period: String,
    pub value: f64,
    #[serde(default)]
    pub reason: String,
    /// Dernier chiffre connu ce jour-là, et sa période.
    pub known: Observation,
    /// Premier chiffre publié, et jour où Glaux l'a reçu.
    #[serde(default)]
    pub actual: Option<Observation>,
}

/// Une série à prévoir, et les périodes possibles.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Choice {
    pub series: String,
    pub country: Option<&'static str>,
    pub periods: Vec<String>,
    pub latest: Observation,
}

/// Bilan des prévisions vérifiées (erreurs en points de pourcentage).
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Score {
    pub checked: usize,
    /// Écart moyen, sans le signe.
    pub error: f64,
    /// Écart moyen de « rien ne change ».
    pub known_error: f64,
    /// Prévisions plus proches du résultat que « rien ne change », et aussi proches.
    pub closer: usize,
    pub ties: usize,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct JournalView {
    /// De la plus récente à la plus ancienne.
    pub entries: Vec<Entry>,
    /// Prévisions du jour, encore supprimables.
    pub removable: Vec<u32>,
    pub choices: Vec<Choice>,
    pub score: Option<Score>,
}

/// Lit une série du cache : observations (triées) et fréquence. None : série inconnue.
pub type Get<'a> = dyn Fn(&str) -> Option<(Vec<Observation>, Frequency)> + 'a;

/// Séries et périodes à prévoir. `decisions` : jours de décision de la BCE.
pub fn choices(
    get: &Get,
    decisions: &[String],
    announced: Option<&AnnouncedRate>,
    today: NaiveDate,
) -> Vec<Choice> {
    let countries = std::iter::once(None).chain(COUNTRIES.into_iter().map(Some));
    let mut all = Vec::new();
    for country in countries {
        let mut series: Vec<String> = COMMON
            .iter()
            .map(|id| match country {
                Some(code) => format!("{id}_{code}"),
                None => id.to_string(),
            })
            .collect();
        match country {
            Some(code) => series.push(format!("yield_{code}")),
            None => series.extend([DEPOSIT.to_string(), EURO_YIELD.to_string()]),
        }
        for id in series {
            let Some((observations, frequency)) = get(&id) else {
                continue;
            };
            let Some(mut latest) = observations.last().cloned() else {
                continue;
            };
            // Taux décidé mais pas encore appliqué : c'est lui, le dernier chiffre connu.
            if let Some(rate) = announced.filter(|_| id == DEPOSIT) {
                latest = Observation {
                    date: rate.effective.clone(),
                    value: rate.value,
                };
            }
            let periods = periods(&id, frequency, &latest, decisions, today);
            if !periods.is_empty() {
                all.push(Choice {
                    series: id,
                    country,
                    periods,
                    latest,
                });
            }
        }
    }
    all
}

fn periods(
    id: &str,
    frequency: Frequency,
    latest: &Observation,
    decisions: &[String],
    today: NaiveDate,
) -> Vec<String> {
    if id == DEPOSIT {
        return decisions
            .iter()
            .filter(|day| parse_period(day).is_some_and(|date| date > today))
            .take(DECISIONS_AHEAD)
            .cloned()
            .collect();
    }
    let Some(last) = parse_period(&latest.date) else {
        return Vec::new();
    };
    if frequency == Frequency::Quarterly {
        return (1..=QUARTERS_AHEAD)
            .filter_map(|k| last.checked_add_months(Months::new(3 * k)))
            .map(|date| format!("{}-Q{}", date.year(), date.month0() / 3 + 1))
            .collect();
    }
    // Taux de marché : on les voit tous les jours, le mois en cours est déjà en partie connu.
    let from = if id.starts_with("yield_") {
        last.max(today)
    } else {
        last
    };
    (1..=MONTHS_AHEAD)
        .filter_map(|k| from.with_day(1)?.checked_add_months(Months::new(k)))
        .map(|date| date.format("%Y-%m").to_string())
        .collect()
}

/// Chiffre publié pour cette prévision (None : pas encore).
fn published(entry: &Entry, get: &Get, announced: Option<&AnnouncedRate>) -> Option<f64> {
    let (observations, frequency) = get(&entry.series)?;
    if entry.series == DEPOSIT {
        if let Some(rate) = announced.filter(|rate| rate.decided == entry.period) {
            return Some(rate.value);
        }
        let in_force = parse_period(&entry.period)? + Days::new(RATE_IN_FORCE_DAYS);
        let last = parse_period(&observations.last()?.date)?;
        return (last >= in_force)
            .then(|| values_at_dates(&observations, &[in_force]))?
            .first()
            .copied()?;
    }
    if frequency == Frequency::Daily {
        // Moyenne du mois, une fois le mois terminé.
        let next = parse_period(&entry.period)?.checked_add_months(Months::new(1))?;
        let last = parse_period(&observations.last()?.date)?;
        if last < next {
            return None;
        }
        return by_month(&observations, frequency, false, last)
            .iter()
            .find(|o| o.date == entry.period)
            .map(|o| o.value);
    }
    observations
        .iter()
        .find(|o| o.date == entry.period)
        .map(|o| o.value)
}

/// Note le résultat des prévisions dont le chiffre vient d'arriver. Vrai si quelque chose a changé.
pub fn settle(
    entries: &mut [Entry],
    get: &Get,
    announced: Option<&AnnouncedRate>,
    today: NaiveDate,
) -> bool {
    let mut changed = false;
    for entry in entries.iter_mut().filter(|entry| entry.actual.is_none()) {
        if let Some(value) = published(entry, get, announced) {
            entry.actual = Some(Observation {
                date: today.to_string(),
                value,
            });
            changed = true;
        }
    }
    changed
}

/// Nouvelle prévision, vérifiée : période proposée, valeur plausible.
pub fn new_entry(
    entries: &[Entry],
    choices: &[Choice],
    (series, period): (&str, &str),
    value: f64,
    reason: &str,
    today: NaiveDate,
) -> Result<Entry, String> {
    let choice = choices
        .iter()
        .find(|c| c.series == series)
        .ok_or_else(|| format!("indicateur inconnu : {series}"))?;
    if !choice.periods.iter().any(|p| p == period) {
        return Err(format!("période déjà publiée ou trop lointaine : {period}"));
    }
    if !value.is_finite() || value.abs() > 50.0 {
        return Err("valeur invalide".into());
    }
    Ok(Entry {
        id: entries.iter().map(|e| e.id).max().unwrap_or(0) + 1,
        made: today.to_string(),
        series: series.into(),
        period: period.into(),
        value,
        reason: reason.trim().chars().take(MAX_REASON_CHARS).collect(),
        known: choice.latest.clone(),
        actual: None,
    })
}

/// Supprimable : le jour même, et tant que le résultat n'est pas connu.
pub fn removable(entry: &Entry, today: NaiveDate) -> bool {
    entry.actual.is_none() && entry.made == today.to_string()
}

pub fn score(entries: &[Entry]) -> Option<Score> {
    let errors: Vec<(f64, f64)> = entries
        .iter()
        .filter_map(|e| {
            let actual = e.actual.as_ref()?.value;
            Some(((e.value - actual).abs(), (e.known.value - actual).abs()))
        })
        .collect();
    if errors.is_empty() {
        return None;
    }
    let count = errors.len() as f64;
    Some(Score {
        checked: errors.len(),
        error: errors.iter().map(|(own, _)| own).sum::<f64>() / count,
        known_error: errors.iter().map(|(_, known)| known).sum::<f64>() / count,
        closer: errors.iter().filter(|(o, k)| *o < k - 1e-9).count(),
        ties: errors.iter().filter(|(o, k)| (o - k).abs() <= 1e-9).count(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn day(text: &str) -> NaiveDate {
        parse_period(text).unwrap()
    }

    fn points(data: &[(&str, f64)]) -> Vec<Observation> {
        data.iter()
            .map(|(date, value)| Observation {
                date: date.to_string(),
                value: *value,
            })
            .collect()
    }

    /// Données au 23 décembre 2026.
    fn data(id: &str) -> Option<(Vec<Observation>, Frequency)> {
        Some(match id {
            "hicp" => (
                points(&[("2026-10", 4.0), ("2026-11", 3.7)]),
                Frequency::Monthly,
            ),
            "gdp_qoq" => (points(&[("2026-Q3", 0.4)]), Frequency::Quarterly),
            "yield_10y" => (
                points(&[("2026-12-21", 3.84), ("2026-12-22", 3.86)]),
                Frequency::Daily,
            ),
            "yield_fr" => (points(&[("2026-11", 4.8)]), Frequency::Monthly),
            "deposit_rate" => (points(&[("2026-12-22", 2.5)]), Frequency::Daily),
            _ => return None,
        })
    }

    fn announced() -> AnnouncedRate {
        AnnouncedRate {
            decided: "2026-12-17".into(),
            effective: "2026-12-23".into(),
            value: 2.75,
        }
    }

    fn entry(series: &str, period: &str, value: f64, known: f64) -> Entry {
        Entry {
            id: 1,
            made: "2026-12-23".into(),
            series: series.into(),
            period: period.into(),
            value,
            reason: String::new(),
            known: Observation {
                date: "2026-11".into(),
                value: known,
            },
            actual: None,
        }
    }

    #[test]
    fn seulement_des_periodes_a_venir() {
        let decisions = ["2026-12-17", "2027-02-04", "2027-03-18"].map(String::from);
        let all = choices(&data, &decisions, Some(&announced()), day("2026-12-23"));
        let of = |id: &str| all.iter().find(|c| c.series == id).unwrap();
        assert_eq!(of("hicp").periods[..2], ["2026-12", "2027-01"]);
        assert_eq!(of("gdp_qoq").periods[..2], ["2026-Q4", "2027-Q1"]);
        // Taux de marché : décembre est presque terminé, on ne peut plus le « prévoir ».
        assert_eq!(of("yield_10y").periods[0], "2027-01");
        assert_eq!(of("yield_fr").periods[0], "2027-01");
        assert_eq!(of("deposit_rate").periods, ["2027-02-04", "2027-03-18"]);
        // Taux décidé, pas encore appliqué : déjà connu.
        assert_eq!(of("deposit_rate").latest.value, 2.75);
        assert_eq!(of("yield_fr").country, Some("fr"));
    }

    #[test]
    fn prevision_refusee_si_deja_publiee() {
        let today = day("2026-12-23");
        let all = choices(&data, &[], None, today);
        let add = |period, value| new_entry(&[], &all, ("hicp", period), value, " Énergie ", today);
        assert!(add("2026-11", 3.7).is_err());
        assert!(add("2026-12", f64::NAN).is_err());
        assert!(add("2026-12", 80.0).is_err());
        let entry = add("2026-12", 3.4).unwrap();
        assert_eq!((entry.id, entry.reason.as_str()), (1, "Énergie"));
        assert_eq!(entry.known.value, 3.7);
        assert!(removable(&entry, today));
        assert!(!removable(&entry, day("2026-12-24")));
    }

    #[test]
    fn premier_chiffre_publie_garde_malgre_une_revision() {
        let mut entries = [entry("hicp", "2026-12", 3.4, 3.7)];
        assert!(!settle(&mut entries, &data, None, day("2026-12-23")));
        let with =
            |value: f64| move |_: &str| Some((points(&[("2026-12", value)]), Frequency::Monthly));
        assert!(settle(&mut entries, &with(3.5), None, day("2027-01-06")));
        assert!(!settle(&mut entries, &with(3.6), None, day("2027-01-19")));
        let actual = entries[0].actual.as_ref().unwrap();
        assert_eq!((actual.value, actual.date.as_str()), (3.5, "2027-01-06"));
    }

    #[test]
    fn taux_de_depot_et_moyenne_du_mois() {
        // Décision annoncée le jour même : connue sans attendre la série.
        let mut rate = [entry("deposit_rate", "2026-12-17", 2.75, 2.5)];
        assert!(settle(
            &mut rate,
            &data,
            Some(&announced()),
            day("2026-12-17")
        ));
        assert_eq!(rate[0].actual.as_ref().unwrap().value, 2.75);
        // Taux inchangé : connu une fois la date d'effet passée.
        let series = |last: &'static str| {
            move |_: &str| {
                Some((
                    points(&[("2027-02-04", 2.75), (last, 2.75)]),
                    Frequency::Daily,
                ))
            }
        };
        let mut kept = [entry("deposit_rate", "2027-02-04", 2.75, 2.75)];
        assert!(!settle(
            &mut kept,
            &series("2027-02-10"),
            None,
            day("2027-02-10")
        ));
        assert!(settle(
            &mut kept,
            &series("2027-02-11"),
            None,
            day("2027-02-11")
        ));
        // Taux à 10 ans : moyenne de janvier, une fois janvier terminé.
        let daily = |id: &str| {
            (id == "yield_10y").then(|| {
                let data = [
                    ("2027-01-04", 3.8),
                    ("2027-01-29", 4.0),
                    ("2027-02-01", 5.0),
                ];
                (points(&data), Frequency::Daily)
            })
        };
        let mut mean = [entry("yield_10y", "2027-01", 3.8, 3.86)];
        assert!(settle(&mut mean, &daily, None, day("2027-02-02")));
        assert!((mean[0].actual.as_ref().unwrap().value - 3.9).abs() < 1e-9);
    }

    #[test]
    fn bilan_compare_a_rien_ne_change() {
        assert_eq!(score(&[entry("hicp", "2026-12", 3.4, 3.7)]), None);
        let settled = |value, known, actual| Entry {
            actual: Some(Observation {
                date: "2027-01-06".into(),
                value: actual,
            }),
            ..entry("hicp", "2026-12", value, known)
        };
        // Meilleure, moins bonne, aussi bonne (de l'autre côté).
        let all = [
            settled(3.4, 3.7, 3.5),
            settled(1.0, 0.4, 0.3),
            settled(3.0, 3.2, 3.1),
        ];
        let score = score(&all).unwrap();
        assert_eq!((score.checked, score.closer, score.ties), (3, 1, 1));
        assert!((score.error - 0.9 / 3.0).abs() < 1e-9);
        assert!((score.known_error - 0.4 / 3.0).abs() < 1e-9);
    }
}
