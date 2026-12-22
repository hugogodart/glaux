// Taux de dépôt décidé mais pas encore en vigueur (v0.9). La BCE annonce sa décision le jeudi à
// 14 h 15 ; le nouveau taux ne s'applique que le mercredi suivant, et la série du portail de
// données (ecb.rs) ne change que ce jour-là. Entre les deux, Glaux lit la page officielle des
// taux directeurs, dont la première ligne donne déjà le taux à venir et sa date :
// https://www.ecb.europa.eu/stats/policy_and_exchange_rates/key_ecb_interest_rates/html/index.en.html
//
// La page n'est lue que dans les jours qui suivent une décision du calendrier. Si sa mise en
// forme change, rien n'est affiché de faux : la ligne est vérifiée, sinon ignorée, et le taux
// arrive par la série habituelle à sa date d'effet.

use chrono::{Datelike, Days, NaiveDate};
use serde::{Deserialize, Serialize};

use crate::agenda::Calendar;
use crate::data::{parse_period, Observation};

const PAGE_URL: &str = "https://www.ecb.europa.eu/stats/policy_and_exchange_rates/key_ecb_interest_rates/html/index.en.html";

/// Délai maximal entre la décision et son entrée en vigueur (6 jours d'habitude).
const MAX_DELAY_DAYS: i64 = 14;

/// Un taux de dépôt annoncé et sa date d'entrée en vigueur (« AAAA-MM-JJ »).
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct AnnouncedRate {
    /// Jour de la décision du Conseil des gouverneurs.
    pub decided: String,
    /// Jour où le taux s'applique.
    pub effective: String,
    pub value: f64,
}

/// Décision la plus récente du calendrier, si elle peut encore être en attente d'application.
pub fn recent_decision(calendar: &Calendar, today: NaiveDate) -> Option<NaiveDate> {
    calendar
        .ecb
        .iter()
        .filter_map(|text| parse_period(text))
        .filter(|date| *date <= today && (today - *date).num_days() <= MAX_DELAY_DAYS)
        .max()
}

/// Taux annoncé qui n'est pas encore dans la série du taux de dépôt (`series`, triée).
pub fn pending<'a>(
    announced: Option<&'a AnnouncedRate>,
    series: &[Observation],
) -> Option<&'a AnnouncedRate> {
    let announced = announced?;
    let latest = series.last()?;
    let known = latest.date >= announced.effective || (latest.value - announced.value).abs() < 1e-9;
    (!known).then_some(announced)
}

/// Lit la page des taux directeurs ; `Ok(None)` : la dernière décision n'a rien changé.
pub fn fetch(agent: &ureq::Agent, decided: NaiveDate) -> Result<Option<AnnouncedRate>, String> {
    let mut response = agent
        .get(PAGE_URL)
        .call()
        .map_err(|e| format!("page des taux directeurs injoignable ({e})"))?;
    let status = response.status().as_u16();
    if status != 200 {
        return Err(format!("page des taux directeurs : code HTTP {status}"));
    }
    let body = response
        .body_mut()
        .read_to_string()
        .map_err(|e| format!("page des taux directeurs interrompue ({e})"))?;
    let (effective, value) =
        first_row(&body).ok_or("page des taux directeurs : tableau non reconnu")?;
    // La première ligne date d'une décision précédente : taux inchangés cette fois.
    let latest_effect = decided + Days::new(MAX_DELAY_DAYS as u64);
    if effective <= decided || effective > latest_effect {
        return Ok(None);
    }
    Ok(Some(AnnouncedRate {
        decided: decided.to_string(),
        effective: effective.to_string(),
        value,
    }))
}

/// Première ligne du tableau (la plus récente) : date d'effet et taux de dépôt.
/// Colonnes : année, jour et mois (« 23 Dec. »), facilité de dépôt, refinancement…
fn first_row(html: &str) -> Option<(NaiveDate, f64)> {
    let table = &html[html.find("<table")?..];
    // Le tableau doit bien commencer par la facilité de dépôt.
    let body_start = table.find("<tbody")?;
    let head = &table[..body_start];
    if head.find("Deposit facility")? > head.find("Main refinancing")? {
        return None;
    }
    let row = &table[body_start..];
    let row = &row[row.find("<tr")?..row.find("</tr>")?];
    let cells: Vec<String> = row
        .split("<td")
        .skip(1)
        .map(|cell| text_of(&cell[cell.find('>').map_or(0, |i| i + 1)..]))
        .collect();
    let year: i32 = cells.first()?.parse().ok()?;
    let mut day_month = cells.get(1)?.split_whitespace();
    let day: u32 = day_month.next()?.parse().ok()?;
    let month = month_number(day_month.next()?)?;
    let effective = NaiveDate::from_ymd_opt(year, month, day)?;
    let value: f64 = cells.get(2)?.replace('\u{2212}', "-").parse().ok()?;
    // Garde-fous : date plausible, taux par pas de 0,05 point entre −2 et 15 %.
    let plausible = (1999..=2100).contains(&effective.year())
        && (-2.0..=15.0).contains(&value)
        && ((value * 20.0) - (value * 20.0).round()).abs() < 1e-6;
    plausible.then_some((effective, value))
}

/// Texte d'une cellule, sans ses balises.
fn text_of(html: &str) -> String {
    let mut text = String::new();
    let mut in_tag = false;
    for c in html.chars() {
        match c {
            '<' => in_tag = true,
            '>' => in_tag = false,
            _ if !in_tag => text.push(c),
            _ => {}
        }
    }
    text.replace("&nbsp;", " ").trim().to_string()
}

/// « Dec. », « Sep. », « June » → numéro du mois.
fn month_number(name: &str) -> Option<u32> {
    const MONTHS: [&str; 12] = [
        "jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec",
    ];
    let short: String = name.chars().take(3).collect::<String>().to_lowercase();
    MONTHS
        .iter()
        .position(|m| *m == short)
        .map(|i| i as u32 + 1)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Début du tableau réel, relevé le 22/12/2026.
    const PAGE: &str = r#"<main><table>
        <thead><tr class="notitle"><th colspan="2">Date (with effect from)</th>
        <th>Deposit facility</th><th colspan="2">Main refinancing operations</th></tr></thead>
        <tbody>
            <tr>
                <td class="number"><strong>2026</strong></td>
                <td class="number">23 Dec.</td>
                <td class="number">2.75</td>
                <td class="number">2.90</td>
                <td class="number">-</td>
                <td class="number">3.15</td>
            </tr>
            <tr><td class="number"><strong>2026</strong></td><td class="number">16 Sep.</td>
                <td class="number">2.50</td></tr>
        </tbody></table></main>"#;

    fn day(s: &str) -> NaiveDate {
        parse_period(s).unwrap()
    }

    #[test]
    fn lit_le_taux_a_venir() {
        assert_eq!(first_row(PAGE), Some((day("2026-12-23"), 2.75)));
        // Taux négatif avec un vrai signe moins, note de bas de page dans la cellule.
        let negative = PAGE
            .replace("2.75", "\u{2212}0.50<sup>1</sup>")
            .replace("<sup>1</sup>", "");
        assert_eq!(first_row(&negative).unwrap().1, -0.5);
    }

    #[test]
    fn page_modifiee_ignoree() {
        assert_eq!(first_row("<html></html>"), None);
        assert_eq!(first_row(&PAGE.replace("2.75", "n/a")), None);
        assert_eq!(first_row(&PAGE.replace("2.75", "2.77")), None); // pas un taux directeur
        assert_eq!(first_row(&PAGE.replace("23 Dec.", "soon")), None);
        // Colonnes dans un autre ordre : on ne devine pas.
        let swapped = PAGE
            .replace("Deposit facility", "X")
            .replace("Main refinancing operations", "Deposit facility")
            .replace("<th>X</th>", "<th>Main refinancing</th>");
        assert_eq!(first_row(&swapped), None);
    }

    #[test]
    fn decision_recente_seulement() {
        let calendar = Calendar::builtin();
        assert_eq!(recent_decision(&calendar, day("2026-12-16")), None);
        assert_eq!(
            recent_decision(&calendar, day("2026-12-22")),
            Some(day("2026-12-17"))
        );
        assert_eq!(recent_decision(&calendar, day("2027-01-05")), None);
    }

    #[test]
    fn en_attente_jusqu_a_la_date_d_effet() {
        let obs = |date: &str, value: f64| Observation {
            date: date.into(),
            value,
        };
        let announced = AnnouncedRate {
            decided: "2026-12-17".into(),
            effective: "2026-12-23".into(),
            value: 2.75,
        };
        assert!(pending(Some(&announced), &[obs("2026-12-22", 2.5)]).is_some());
        assert!(pending(Some(&announced), &[obs("2026-12-23", 2.75)]).is_none());
        assert!(pending(Some(&announced), &[]).is_none()); // premier lancement
        assert!(pending(None, &[obs("2026-12-22", 2.5)]).is_none());
    }

    /// Test réel (nécessite Internet) : cargo test -- --ignored --nocapture
    #[test]
    #[ignore]
    fn lit_la_page_des_taux_directeurs() {
        let agent = crate::ecb::new_agent();
        let mut response = agent.get(PAGE_URL).call().unwrap();
        let body = response.body_mut().read_to_string().unwrap();
        let (effective, value) = first_row(&body).expect("tableau non reconnu");
        println!("OK   taux de dépôt {value} % à partir du {effective}");
    }
}
