// Règle de Taylor (v1.3) : données mensuelles de la zone euro pour l'onglet du même nom.
//
//   taux = taux neutre réel + inflation + a × (inflation − 2 %) + b × écart d'activité
//
// Écart d'activité : 2 × (chômage d'équilibre − chômage), approximation courante (loi d'Okun),
// car l'écart de PIB à son potentiel ne se mesure pas. Le calcul se fait dans l'interface
// (src/desk-taylor.ts), où les hypothèses se règlent ; ici, seulement les chiffres, mois par mois.
//
// Aucun accès réseau ici.

use chrono::{Datelike, Months, NaiveDate};
use serde::Serialize;

use crate::conjuncture::by_month;
use crate::data::{parse_period, Frequency, Observation};

/// Séries utilisées (Eurostat, puis BCE).
pub const SOURCES: [&str; 4] = ["hicp", "core_inflation", "unemployment", "deposit_rate"];

/// Mois affichés : 10 ans.
const MONTHS: u32 = 120;

/// Le chômage sort un mois après l'inflation : on garde le dernier chiffre connu, 3 mois au plus.
const MAX_CARRIED_MONTHS: u32 = 3;

/// Chômage d'équilibre (NAWRU) de la zone euro à 21 pays, en %, par année : Commission
/// européenne, base AMECO, série EA21.1.0.0.0.ZNAWRU. À mettre à jour en mai et en novembre,
/// avec les prévisions de la Commission.
const NATURAL_EDITION: &str = "2026-11";
const NATURAL_FIRST_YEAR: i32 = 2014;
const NATURAL: [f64; 15] = [
    8.8, 8.5, 8.3, 8.0, 7.7, 7.5, 7.3, 7.2, 6.9, 6.8, 6.6, 6.5, 6.5, 6.4, 6.4,
];

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Month {
    pub period: String,
    pub hicp: Option<f64>,
    pub core: Option<f64>,
    /// Chômage du mois, ou dernier chiffre connu (sa période le dit).
    pub unemployment: Option<Observation>,
    /// Chômage d'équilibre de l'année.
    pub natural: f64,
    /// Taux de dépôt en vigueur à la fin du mois.
    pub deposit: Option<f64>,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TaylorView {
    /// Du plus ancien au dernier mois d'inflation publié ; vide sans données.
    pub months: Vec<Month>,
    /// Taux de dépôt actuel, ou annoncé et pas encore appliqué (date d'effet).
    pub current: Option<Observation>,
    /// Date de l'estimation du chômage d'équilibre.
    pub natural_edition: &'static str,
}

fn natural(year: i32) -> f64 {
    let last = NATURAL.len() - 1;
    let index = usize::try_from(year - NATURAL_FIRST_YEAR).unwrap_or(0);
    NATURAL[index.min(last)]
}

/// `series(id)` : observations triées d'une série de `SOURCES`.
pub fn view<'a>(
    series: impl Fn(&str) -> &'a [Observation],
    current: Option<Observation>,
) -> TaylorView {
    let hicp = series("hicp");
    let last = hicp.last().and_then(|o| parse_period(&o.date));
    let months = last.map(|last| months(&series, last)).unwrap_or_default();
    TaylorView {
        months,
        current,
        natural_edition: NATURAL_EDITION,
    }
}

fn months<'a>(series: &impl Fn(&str) -> &'a [Observation], last: NaiveDate) -> Vec<Month> {
    let deposit = by_month(series("deposit_rate"), Frequency::Daily, true, last);
    let find = |list: &[Observation], period: &str| {
        list.iter().find(|o| o.date == period).map(|o| o.value)
    };
    (0..MONTHS)
        .rev()
        .filter_map(|back| last.checked_sub_months(Months::new(back)))
        .map(|date| {
            let period = date.format("%Y-%m").to_string();
            Month {
                hicp: find(series("hicp"), &period),
                core: find(series("core_inflation"), &period),
                unemployment: latest_unemployment(series("unemployment"), date),
                natural: natural(date.year()),
                deposit: find(&deposit, &period),
                period,
            }
        })
        .collect()
}

fn latest_unemployment(observations: &[Observation], date: NaiveDate) -> Option<Observation> {
    let oldest = date.checked_sub_months(Months::new(MAX_CARRIED_MONTHS))?;
    observations
        .iter()
        .rev()
        .find(|o| parse_period(&o.date).is_some_and(|d| d <= date && d >= oldest))
        .cloned()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn points(data: &[(&str, f64)]) -> Vec<Observation> {
        data.iter()
            .map(|(date, value)| Observation {
                date: date.to_string(),
                value: *value,
            })
            .collect()
    }

    #[test]
    fn chiffres_alignes_mois_par_mois() {
        let hicp = points(&[("2026-10", 4.0), ("2026-11", 3.7)]);
        let core = points(&[("2026-10", 2.6), ("2026-11", 2.4)]);
        let unemployment = points(&[("2026-09", 6.5), ("2026-10", 6.6)]);
        let deposit = points(&[
            ("2026-10-30", 2.25),
            ("2026-11-04", 2.5),
            ("2026-12-22", 2.5),
        ]);
        let view = view(
            |id| match id {
                "hicp" => &hicp[..],
                "core_inflation" => &core[..],
                "unemployment" => &unemployment[..],
                _ => &deposit[..],
            },
            None,
        );
        assert_eq!(view.months.len(), 120);
        assert_eq!(view.months[0].period, "2016-12");
        assert_eq!((view.months[0].hicp, view.months[0].deposit), (None, None));
        assert_eq!(view.months[0].natural, 8.3);
        let [before, last] = &view.months[118..] else {
            panic!()
        };
        assert_eq!((before.deposit, last.deposit), (Some(2.25), Some(2.5)));
        assert_eq!((last.hicp, last.core), (Some(3.7), Some(2.4)));
        // Chômage de novembre pas encore publié : celui d'octobre, daté.
        let carried = last.unemployment.as_ref().unwrap();
        assert_eq!((carried.date.as_str(), carried.value), ("2026-10", 6.6));
        assert_eq!(last.natural, 6.5);
    }

    #[test]
    fn chomage_trop_ancien_ou_donnees_absentes() {
        let old = points(&[("2026-05", 6.3)]);
        let november = NaiveDate::from_ymd_opt(2026, 11, 1).unwrap();
        assert_eq!(latest_unemployment(&old, november), None);
        assert!(view(|_| &[], None).months.is_empty());
        // Hors du tableau : première ou dernière estimation.
        assert_eq!((natural(2010), natural(2035)), (8.8, 6.4));
    }
}
