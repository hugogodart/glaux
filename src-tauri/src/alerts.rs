// Textes des notifications (français ou anglais) et détection des nouvelles données
// qui méritent une alerte : changement du taux de dépôt, nouvelle inflation, nouveau PIB.

use chrono::Datelike;

use crate::data::{parse_period, Observation};
use crate::i18n::{fr_of_month, month_name, number, Lang};
use crate::key_rates::AnnouncedRate;
use crate::note::quarter_label;

/// Une notification à afficher.
#[derive(Clone, Debug, PartialEq)]
pub struct Alert {
    pub title: String,
    pub body: String,
    /// Indicateur ouvert par un clic sur la notification (Mac) : « deposit_rate », « hicp » ;
    /// None : simple ouverture du panneau.
    pub indicator: Option<&'static str>,
}

/// Alerte si le taux de dépôt a changé entre l'ancien et le nouveau téléchargement.
pub fn rate_change_alert(old: &Observation, new: &Observation, lang: Lang) -> Option<Alert> {
    let change = new.value - old.value;
    if change.abs() < 1e-9 {
        return None;
    }
    let title = match (lang, change > 0.0) {
        (Lang::Fr, true) => "La BCE relève ses taux",
        (Lang::Fr, false) => "La BCE baisse ses taux",
        (Lang::En, true) => "The ECB raises rates",
        (Lang::En, false) => "The ECB cuts rates",
    };
    // Date d'entrée en vigueur : « 23 décembre » / « 23 December ».
    let effective = parse_period(&new.date)
        .map(|d| {
            let date = format!("{} {}", d.day(), month_name(d.month(), lang));
            lang.pick(
                format!(", en vigueur depuis le {date}"),
                format!(", effective {date}"),
            )
        })
        .unwrap_or_default();
    let rate = number(new.value, 2, false, lang);
    let change = number(change, 2, true, lang);
    Some(Alert {
        title: title.into(),
        body: lang.pick(
            format!("Taux de dépôt : {rate} % ({change} pt){effective}."),
            format!("Deposit rate: {rate}% ({change} pp){effective}."),
        ),
        indicator: Some("deposit_rate"),
    })
}

/// Alerte dès la décision, avant l'entrée en vigueur (key_rates.rs) : « Taux de dépôt : 2,75 %
/// (+0,25 pt) à partir du 23 décembre. » `current` : taux encore en vigueur.
pub fn announced_rate_alert(
    current: &Observation,
    announced: &AnnouncedRate,
    lang: Lang,
) -> Option<Alert> {
    let next = Observation {
        date: announced.effective.clone(),
        value: announced.value,
    };
    let title = rate_change_alert(current, &next, lang)?.title;
    let effective = parse_period(&announced.effective)?;
    let date = format!(
        "{} {}",
        effective.day(),
        month_name(effective.month(), lang)
    );
    let rate = number(announced.value, 2, false, lang);
    let change = number(announced.value - current.value, 2, true, lang);
    Some(Alert {
        title,
        body: lang.pick(
            format!("Taux de dépôt : {rate} % ({change} pt) à partir du {date}."),
            format!("Deposit rate: {rate}% ({change} pp) from {date}."),
        ),
        indicator: Some("deposit_rate"),
    })
}

/// Alerte si un nouveau mois d'inflation est apparu. `latest` est la série à jour
/// (triée), `previous_latest` la dernière valeur connue avant le téléchargement.
pub fn new_inflation_alert(
    previous_latest: &Observation,
    latest: &[Observation],
    lang: Lang,
) -> Option<Alert> {
    let newest = latest.last()?;
    let new_month = parse_period(&newest.date)?;
    if new_month <= parse_period(&previous_latest.date)? {
        return None;
    }
    let before = latest.iter().rev().nth(1);
    let comparison = before
        .and_then(|b| {
            let month = month_name(parse_period(&b.date)?.month(), lang);
            let change = number(newest.value - b.value, 1, true, lang);
            Some(lang.pick(
                format!(" ({change} pt par rapport à {month})"),
                format!(" ({change} pp vs {month})"),
            ))
        })
        .unwrap_or_default();
    let value = number(newest.value, 1, false, lang);
    Some(Alert {
        title: lang.pick(
            format!("Inflation {} : {value} %", fr_of_month(new_month.month())),
            format!(
                "{} inflation: {value}%",
                month_name(new_month.month(), lang)
            ),
        ),
        body: lang.pick(
            format!("Zone euro, sur 1 an{comparison}."),
            format!("Euro area, year on year{comparison}."),
        ),
        indicator: Some("hicp"),
    })
}

/// Alerte si un nouveau trimestre de PIB (zone euro, sur 1 trimestre) est apparu.
/// `annual` : croissance sur 1 an du même trimestre, si elle est déjà publiée.
pub fn new_gdp_alert(
    previous_latest: &Observation,
    latest: &[Observation],
    annual: Option<&Observation>,
    lang: Lang,
) -> Option<Alert> {
    let newest = latest.last()?;
    let quarter = parse_period(&newest.date)?;
    if quarter <= parse_period(&previous_latest.date)? {
        return None;
    }
    let value = number(newest.value, 1, true, lang);
    let year_on_year = annual
        .filter(|a| a.date == newest.date)
        .map(|a| {
            let value = number(a.value, 1, true, lang);
            lang.pick(
                format!(" ({value} % sur 1 an)"),
                format!(" ({value}% year on year)"),
            )
        })
        .unwrap_or_default();
    let label = quarter_label(quarter, lang);
    Some(Alert {
        title: lang.pick(
            format!("PIB du {label} : {value} %"),
            format!("{label} GDP: {value}%"),
        ),
        body: lang.pick(
            format!("Zone euro, sur 1 trimestre{year_on_year}."),
            format!("Euro area, quarter on quarter{year_on_year}."),
        ),
        indicator: Some("gdp_qoq"),
    })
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

    #[test]
    fn taux_annonce_avant_son_entree_en_vigueur() {
        let announced = AnnouncedRate {
            decided: "2026-12-17".into(),
            effective: "2026-12-23".into(),
            value: 2.75,
        };
        let alert = announced_rate_alert(&obs("2026-12-17", 2.5), &announced, Lang::Fr).unwrap();
        assert_eq!(alert.title, "La BCE relève ses taux");
        assert_eq!(
            alert.body.replace(['\u{a0}', '\u{202f}'], " "),
            "Taux de dépôt : 2,75 % (+0,25 pt) à partir du 23 décembre."
        );
        let same = AnnouncedRate {
            value: 2.5,
            ..announced
        };
        assert!(announced_rate_alert(&obs("2026-12-17", 2.5), &same, Lang::En).is_none());
    }

    #[test]
    fn hausse_et_baisse_de_taux() {
        let up =
            rate_change_alert(&obs("2026-09-16", 2.5), &obs("2026-12-23", 2.75), Lang::Fr).unwrap();
        assert_eq!(up.title, "La BCE relève ses taux");
        assert_eq!(
            up.body,
            "Taux de dépôt : 2,75 % (+0,25 pt), en vigueur depuis le 23 décembre."
        );
        let down =
            rate_change_alert(&obs("2026-09-16", 2.5), &obs("2026-12-23", 2.25), Lang::Fr).unwrap();
        assert_eq!(down.title, "La BCE baisse ses taux");
        assert!(
            rate_change_alert(&obs("2026-09-16", 2.5), &obs("2026-11-24", 2.5), Lang::Fr).is_none()
        );
    }

    #[test]
    fn nouvelle_inflation() {
        let series = [obs("2026-10", 4.0), obs("2026-11", 4.1)];
        let alert = new_inflation_alert(&obs("2026-10", 4.0), &series, Lang::Fr).unwrap();
        assert_eq!(alert.title, "Inflation de novembre : 4,1 %");
        assert_eq!(
            alert.body,
            "Zone euro, sur 1 an (+0,1 pt par rapport à octobre)."
        );
        // Même mois qu'avant : pas d'alerte.
        assert!(new_inflation_alert(&obs("2026-11", 4.1), &series, Lang::Fr).is_none());
        // Élision : « d'octobre ».
        let october = new_inflation_alert(&obs("2026-09", 3.8), &series[..1], Lang::Fr).unwrap();
        assert_eq!(october.title, "Inflation d'octobre : 4,0 %");
    }

    #[test]
    fn nouveau_pib() {
        let previous = obs("2026-Q2", 0.1);
        let series = [obs("2026-Q2", 0.1), obs("2026-Q3", 0.41)];
        let annual = obs("2026-Q3", 1.27);
        let alert = new_gdp_alert(&previous, &series, Some(&annual), Lang::Fr).unwrap();
        assert_eq!(alert.title, "PIB du 3e\u{a0}trimestre 2026 : +0,4 %");
        assert_eq!(alert.body, "Zone euro, sur 1 trimestre (+1,3 % sur 1 an).");
        assert_eq!(alert.indicator, Some("gdp_qoq"));
        let en = new_gdp_alert(&previous, &series, None, Lang::En).unwrap();
        assert_eq!(en.title, "Q3 2026 GDP: +0.4%");
        assert_eq!(en.body, "Euro area, quarter on quarter.");
        // Croissance sur 1 an d'un autre trimestre : pas affichée.
        let stale = obs("2026-Q2", 1.0);
        let alert = new_gdp_alert(&previous, &series, Some(&stale), Lang::Fr).unwrap();
        assert_eq!(alert.body, "Zone euro, sur 1 trimestre.");
        // Même trimestre (révision) : pas d'alerte.
        assert!(new_gdp_alert(&obs("2026-Q3", 0.3), &series, None, Lang::Fr).is_none());
    }

    #[test]
    fn alertes_en_anglais() {
        let up =
            rate_change_alert(&obs("2026-09-16", 2.5), &obs("2026-12-23", 2.75), Lang::En).unwrap();
        assert_eq!(up.title, "The ECB raises rates");
        assert_eq!(
            up.body,
            "Deposit rate: 2.75% (+0.25 pp), effective 23 December."
        );
        let down =
            rate_change_alert(&obs("2026-09-16", 2.5), &obs("2026-12-23", 2.25), Lang::En).unwrap();
        assert_eq!(down.title, "The ECB cuts rates");

        let series = [obs("2026-10", 4.0), obs("2026-11", 4.1)];
        let alert = new_inflation_alert(&obs("2026-10", 4.0), &series, Lang::En).unwrap();
        assert_eq!(alert.title, "November inflation: 4.1%");
        assert_eq!(alert.body, "Euro area, year on year (+0.1 pp vs October).");
    }
}
