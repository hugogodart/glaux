// Écran « Aujourd'hui » (v2.0) : place de chaque indicateur de la zone euro dans ses 10 dernières
// années, et chiffres inhabituels, pays compris. Aucun accès réseau ici.

use chrono::{Months, NaiveDate};
use serde::Serialize;

use crate::conjuncture::REFERENCE_MONTHS;
use crate::data::{parse_period, Frequency, Observation};

/// Lignes du tableau.
pub const ROWS: [&str; 12] = [
    "hicp",
    "core_inflation",
    "services_inflation",
    "energy_inflation",
    "gdp_yoy",
    "esi",
    "industry",
    "unemployment",
    "loans_nfc",
    "deposit_rate",
    "yield_10y",
    "spread_fr",
];

/// Mini-courbe : 5 ans.
const SPARK_MONTHS: u32 = 60;

/// Inhabituel : dans les 5 % les plus bas ou les 5 % les plus hauts des 10 dernières années…
const EXTREME: f64 = 0.05;
/// … et pas vu depuis 2 ans au moins.
const MIN_GAP_MONTHS: i32 = 24;
/// Historique minimal pour en juger.
const MIN_HISTORY_MONTHS: i32 = 60;
/// Un chiffre plus ancien n'est plus une nouvelle (trimestre publié, avec son délai).
const MAX_AGE_MONTHS: i32 = 6;

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct TodayRow {
    pub id: String,
    pub latest: Observation,
    pub previous: Option<Observation>,
    pub spark: Vec<f64>,
    pub min: f64,
    pub low: f64,
    pub high: f64,
    pub max: f64,
    /// Part des valeurs plus basses, de 0 à 1.
    pub rank: f64,
    /// Début de la période comparée : moins de 10 ans tant que l'historique long manque.
    pub from: String,
}

/// Un chiffre au plus haut, ou au plus bas, depuis longtemps.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Unusual {
    pub id: String,
    pub latest: Observation,
    pub highest: bool,
    /// Dernière période aussi haute (ou aussi basse) ; None : aucune depuis `from`.
    pub since: Option<String>,
    pub from: String,
    pub months: i32,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct TodayView {
    pub rows: Vec<TodayRow>,
    /// Du plus rare au moins rare.
    pub unusual: Vec<Unusual>,
    /// Séries dans leurs 10 % extrêmes, et séries comparées.
    pub extreme: usize,
    pub compared: usize,
}

fn months_between(a: NaiveDate, b: NaiveDate) -> i32 {
    use chrono::Datelike;
    (b.year() - a.year()) * 12 + b.month() as i32 - a.month() as i32
}

/// Valeurs des 10 ans qui précèdent `last`, triées, et leur première période.
fn reference(monthly: &[Observation], last: NaiveDate) -> (Vec<f64>, String) {
    let start = last
        .checked_sub_months(Months::new(REFERENCE_MONTHS - 1))
        .unwrap_or(last);
    let window: Vec<&Observation> = monthly
        .iter()
        .filter(|o| parse_period(&o.date).is_some_and(|d| d >= start && d <= last))
        .collect();
    let from = window.first().map(|o| o.date.clone()).unwrap_or_default();
    let mut values: Vec<f64> = window.iter().map(|o| o.value).collect();
    values.sort_by(f64::total_cmp);
    (values, from)
}

fn rank_in(value: f64, sorted: &[f64]) -> f64 {
    let below = sorted.iter().filter(|v| **v < value - 1e-9).count() as f64;
    let equal = sorted
        .iter()
        .filter(|v| (**v - value).abs() <= 1e-9)
        .count() as f64;
    (below + equal / 2.0) / (sorted.len().max(1)) as f64
}

/// `monthly` : une valeur par mois ou par trimestre ; `latest` : dernier chiffre (un taux
/// quotidien, ou un taux annoncé, est plus récent que son dernier mois).
pub fn row(
    id: &str,
    monthly: &[Observation],
    frequency: Frequency,
    latest: Observation,
    previous: Option<Observation>,
) -> Option<TodayRow> {
    let last = parse_period(&monthly.last()?.date)?;
    let (sorted, from) = reference(monthly, last);
    let at = |share: f64| sorted[(share * (sorted.len() - 1) as f64).round() as usize];
    let shown = SPARK_MONTHS
        / if frequency == Frequency::Quarterly {
            3
        } else {
            1
        };
    let start = monthly.len().saturating_sub(shown as usize);
    Some(TodayRow {
        id: id.into(),
        spark: monthly[start..].iter().map(|o| o.value).collect(),
        min: sorted[0].min(latest.value),
        low: at(0.25),
        high: at(0.75),
        max: sorted[sorted.len() - 1].max(latest.value),
        rank: rank_in(latest.value, &sorted),
        from,
        latest,
        previous,
    })
}

/// Rang du dernier chiffre d'une série, et ce qu'il a d'inhabituel. None : trop peu d'historique,
/// ou chiffre trop ancien.
fn judge(id: &str, monthly: &[Observation], today: NaiveDate) -> Option<(f64, Option<Unusual>)> {
    let (latest, before) = monthly.split_last()?;
    let last = parse_period(&latest.date)?;
    let first = parse_period(&monthly[0].date)?;
    if months_between(first, last) < MIN_HISTORY_MONTHS
        || months_between(last, today) > MAX_AGE_MONTHS
    {
        return None;
    }
    let (sorted, _) = reference(monthly, last);
    let rank = rank_in(latest.value, &sorted);
    let highest = rank > 0.5;
    if (EXTREME..=1.0 - EXTREME).contains(&rank) {
        return Some((rank, None));
    }
    // Mois identiques juste avant (« 6,6 %, 6,6 % ») : le même épisode, on regarde plus loin.
    let other = before
        .iter()
        .rev()
        .skip_while(|o| (o.value - latest.value).abs() < 1e-9)
        .find(|o| match highest {
            true => o.value >= latest.value - 1e-9,
            false => o.value <= latest.value + 1e-9,
        });
    let gap = months_between(
        other.and_then(|o| parse_period(&o.date)).unwrap_or(first),
        last,
    );
    let unusual = (gap >= MIN_GAP_MONTHS).then(|| Unusual {
        id: id.into(),
        latest: latest.clone(),
        highest,
        since: other.map(|o| o.date.clone()),
        from: monthly[0].date.clone(),
        months: gap,
    });
    Some((rank, unusual))
}

/// `series` : identifiant et valeurs mensuelles (ou trimestrielles) de chaque série comparée.
pub fn unusual(
    series: &[(String, Vec<Observation>)],
    today: NaiveDate,
) -> (Vec<Unusual>, usize, usize) {
    let judged: Vec<_> = series
        .iter()
        .filter_map(|(id, monthly)| judge(id, monthly, today))
        .collect();
    let extreme = judged
        .iter()
        .filter(|(rank, _)| !(EXTREME..=1.0 - EXTREME).contains(rank))
        .count();
    let compared = judged.len();
    let mut found: Vec<Unusual> = judged.into_iter().filter_map(|(_, u)| u).collect();
    found.sort_by_key(|u| -u.months);
    (found, extreme, compared)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// 12 ans de valeurs mensuelles jusqu'à novembre 2026.
    fn monthly(value: impl Fn(i32) -> f64) -> Vec<Observation> {
        let last = NaiveDate::from_ymd_opt(2026, 11, 1).unwrap();
        (0..144)
            .rev()
            .map(|back| Observation {
                date: last
                    .checked_sub_months(Months::new(back as u32))
                    .unwrap()
                    .format("%Y-%m")
                    .to_string(),
                value: value(back),
            })
            .collect()
    }

    #[test]
    fn au_plus_haut_depuis() {
        let today = NaiveDate::from_ymd_opt(2026, 12, 23).unwrap();
        // 5 il y a 100 mois (juillet 2018), entre 1 et 2 ensuite, puis 4 en octobre et novembre.
        let high = monthly(|back| match back {
            100 => 5.0,
            0 | 1 => 4.0,
            _ => 1.0 + f64::from(back % 10) / 10.0,
        });
        let calm = monthly(|back| f64::from(back % 10));
        let record = monthly(f64::from);
        let old: Vec<_> = high[..130].to_vec();
        let list = [
            ("spread_fr".to_string(), high.clone()),
            ("hicp".to_string(), calm),
            ("unemployment".to_string(), record),
            ("esi".to_string(), old),
        ];
        let (found, extreme, compared) = unusual(&list, today);
        assert_eq!((extreme, compared), (2, 3)); // série arrêtée : pas comparée
                                                 // Record depuis le début de la série : le plus rare, sans date.
        assert_eq!(
            (found[0].id.as_str(), found[0].highest),
            ("unemployment", false)
        );
        assert_eq!(
            (found[0].since.as_ref(), found[0].from.as_str()),
            (None, "2014-12")
        );
        assert_eq!(
            (found[1].since.as_deref(), found[1].months),
            (Some("2018-07"), 100)
        );
        assert!(found[1].highest);

        let latest = high.last().unwrap().clone();
        let row = row("spread_fr", &high, Frequency::Monthly, latest, None).unwrap();
        assert_eq!((row.spark.len(), row.from.as_str()), (60, "2016-12"));
        assert_eq!((row.min, row.max), (1.0, 5.0));
        assert!(row.rank > 0.95 && row.low < row.high);
    }
}
