// Projections trimestrielles de la BCE (v2.0) : trajectoire de l'inflation (et de ses 4
// composantes), de la sous-jacente, du PIB et du chômage, et scénarios alternatifs.
//
// Le portail de données (forecasts.rs) n'a que des moyennes annuelles. Les trimestres sont dans le
// fichier Excel joint à chaque édition, 4 fois par an :
// https://www.ecb.europa.eu/press/projections/html/index.en.html
// Éditions intégrées : projections.json (décembre 2025 à décembre 2026). Les suivantes sont lues
// sur le site de la BCE ; si le fichier change de forme, il est ignoré et rien de faux n'apparaît.
//
// Elles servent à dire, avant une publication, ce que la BCE attend, et après, la surprise.

use std::io::{Cursor, Read};

use chrono::{Datelike, Days, NaiveDate};
use serde::{Deserialize, Serialize};

use crate::agenda::Calendar;
use crate::data::{parse_period, Observation};
use crate::xml::{attribute, elements, text_of};

const SITE: &str = "https://www.ecb.europa.eu";
const INDEX: &str = "/press/projections/html/index.en.html";
const BUILTIN: &str = include_str!("../projections.json");

/// Taille maximale d'une feuille une fois décompressée (garde-fou).
const MAX_SHEET_BYTES: u64 = 20 * 1024 * 1024;

/// Mois de publication des projections.
const MONTHS: [u32; 4] = [3, 6, 9, 12];

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Quarter {
    /// « 2027-Q1 ».
    pub period: String,
    /// Inflation, sous-jacente et composantes : sur 1 an, en %.
    pub hicp: Option<f64>,
    pub core: Option<f64>,
    pub energy: Option<f64>,
    pub food: Option<f64>,
    pub goods: Option<f64>,
    pub services: Option<f64>,
    /// PIB sur 1 trimestre, en %.
    pub gdp: Option<f64>,
    pub unemployment: Option<f64>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Scenario {
    /// « milder », « adverse » ou « severe ».
    pub name: String,
    pub quarters: Vec<Quarter>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Edition {
    /// « 2026-12 ».
    pub edition: String,
    pub quarters: Vec<Quarter>,
    #[serde(default)]
    pub scenarios: Vec<Scenario>,
}

pub fn builtin() -> Vec<Edition> {
    serde_json::from_str(BUILTIN).unwrap_or_default()
}

/// Éditions intégrées complétées par celles déjà reçues, de la plus ancienne à la plus récente.
pub fn merged(saved: Vec<Edition>) -> Vec<Edition> {
    let mut editions = builtin();
    for edition in saved {
        if !editions.iter().any(|e| e.edition == edition.edition) {
            editions.push(edition);
        }
    }
    editions.sort_by(|a, b| a.edition.cmp(&b.edition));
    editions
}

/// Vrai si une édition plus récente que la dernière connue a pu paraître.
pub fn outdated(editions: &[Edition], today: NaiveDate) -> bool {
    let expected = (0..12)
        .filter_map(|back| today.checked_sub_months(chrono::Months::new(back)))
        .find(|date| MONTHS.contains(&date.month()))
        .map(|date| date.format("%Y-%m").to_string());
    editions.last().map(|e| &e.edition) < expected.as_ref()
}

// ---------- Lecture sur le site de la BCE ----------

/// Dernière édition publiée, si elle est plus récente que `known`. Trois pages : la liste, l'édition,
/// son fichier Excel.
pub fn fetch(agent: &ureq::Agent, known: &[Edition]) -> Result<Option<Edition>, String> {
    let index = String::from_utf8_lossy(&get(agent, &format!("{SITE}{INDEX}"))?).into_owned();
    let (edition, page) = latest_page(&index).ok_or("liste des projections non reconnue")?;
    if known.iter().any(|e| e.edition >= edition) {
        return Ok(None);
    }
    let page = String::from_utf8_lossy(&get(agent, &format!("{SITE}{page}"))?).into_owned();
    let file = links(&page)
        .find(|link| link.contains("_annex") && link.ends_with(".xlsx"))
        .ok_or("fichier des projections introuvable")?;
    let bytes = get(agent, &format!("{SITE}{file}"))?;
    parse_workbook(edition, bytes).map(Some)
}

fn get(agent: &ureq::Agent, url: &str) -> Result<Vec<u8>, String> {
    let mut response = agent
        .get(url)
        .call()
        .map_err(|e| format!("BCE injoignable ({e})"))?;
    match response.status().as_u16() {
        200 => response
            .body_mut()
            .read_to_vec()
            .map_err(|e| format!("réponse interrompue ({e})")),
        code => Err(format!("code HTTP {code}")),
    }
}

/// Adresses internes (« /press/… ») des liens d'une page de la BCE.
fn links(html: &str) -> impl Iterator<Item = &str> {
    html.split("href=\"").skip(1).filter_map(|rest| {
        let link = rest.split('"').next()?;
        let link = link.strip_prefix(SITE).unwrap_or(link);
        link.starts_with('/').then_some(link)
    })
}

/// (édition, page) la plus récente : « /press/projections/html/ecb.projections202612_….en.html ».
fn latest_page(index: &str) -> Option<(String, String)> {
    links(index)
        .filter_map(|link| {
            let link = link.split('#').next()?;
            let digits = link.split("ecb.projections").nth(1)?.get(..6)?;
            let valid = link.ends_with(".en.html") && digits.bytes().all(|b| b.is_ascii_digit());
            valid.then(|| (format!("{}-{}", &digits[..4], &digits[4..]), link.into()))
        })
        .max()
}

type Row = Vec<(String, String)>;

fn parse_workbook(edition: String, bytes: Vec<u8>) -> Result<Edition, String> {
    let mut archive = zip::ZipArchive::new(Cursor::new(bytes))
        .map_err(|e| format!("fichier des projections illisible ({e})"))?;
    let mut read = |name: &str| -> Result<String, String> {
        let file = archive
            .by_name(name)
            .map_err(|e| format!("projections, {name} : {e}"))?;
        let mut text = String::new();
        file.take(MAX_SHEET_BYTES)
            .read_to_string(&mut text)
            .map_err(|e| format!("projections, {name} : {e}"))?;
        Ok(text)
    };
    let strings: Vec<String> = elements(&read("xl/sharedStrings.xml")?, "si")
        .map(|(_, si)| {
            elements(si, "t")
                .map(|(_, t)| crate::xml::unescape(t))
                .collect::<String>()
        })
        .collect();
    let workbook = read("xl/workbook.xml")?;
    let relations = read("xl/_rels/workbook.xml.rels")?;
    let mut sheet = |name: &str| -> Result<Vec<Row>, String> {
        let id = elements(&workbook, "sheet")
            .find(|(a, _)| attribute(a, "name").is_some_and(|n| n.trim() == name))
            .and_then(|(a, _)| attribute(a, "r:id"))
            .ok_or_else(|| format!("projections : feuille « {name} » absente"))?;
        let target = elements(&relations, "Relationship")
            .find(|(a, _)| attribute(a, "Id").as_ref() == Some(&id))
            .and_then(|(a, _)| attribute(a, "Target"))
            .ok_or_else(|| format!("projections : feuille « {name} » introuvable"))?;
        let path = target
            .trim_start_matches('/')
            .trim_start_matches("xl/")
            .to_string();
        Ok(rows(&read(&format!("xl/{path}"))?, &strings))
    };
    let prices = sheet("Prices (quarterly)")?;
    let economy = sheet("Real Economy (quarterly)")?;
    // Absente de certaines éditions.
    let scenarios = sheet("Alternative scenarios").unwrap_or_default();
    build(edition, &prices, &economy, &scenarios)
}

/// Lignes d'une feuille : (colonne, texte) des cellules remplies.
fn rows(xml: &str, strings: &[String]) -> Vec<Row> {
    elements(xml, "row")
        .map(|(_, row)| {
            elements(row, "c")
                .filter_map(|(attributes, content)| {
                    let reference = attribute(attributes, "r")?;
                    let column = reference.trim_end_matches(|c: char| c.is_ascii_digit());
                    let value = text_of(content, "v").or_else(|| text_of(content, "t"))?;
                    let text = match attribute(attributes, "t").as_deref() {
                        Some("s") => strings.get(value.parse::<usize>().ok()?)?.clone(),
                        _ => value,
                    };
                    Some((column.to_string(), text))
                })
                .collect()
        })
        .collect()
}

fn cell<'a>(row: &'a Row, column: &str) -> Option<&'a str> {
    row.iter()
        .find(|(c, _)| c == column)
        .map(|(_, text)| text.as_str())
}

/// Rang d'une colonne : « A » → 1, « AA » → 27.
fn column_number(column: &str) -> u32 {
    column
        .bytes()
        .fold(0, |n, b| n * 26 + u32::from(b.saturating_sub(b'A')) + 1)
}

/// Trimestre d'une date Excel (dernier jour du trimestre) : 46387 → « 2026-Q4 ».
fn quarter_of(serial: &str) -> Option<String> {
    let days: u64 = serial
        .parse::<f64>()
        .ok()
        .filter(|d| (30_000.0..80_000.0).contains(d))? as u64;
    let date = NaiveDate::from_ymd_opt(1899, 12, 30)?.checked_add_days(Days::new(days))?;
    Some(format!("{}-Q{}", date.year(), date.month0() / 3 + 1))
}

/// Un tableau d'une feuille : colonne des dates, puis colonnes reconnues à leur titre exact. Le
/// même titre revient à droite pour l'édition précédente : la première colonne après `from` compte.
struct Table<'a> {
    rows: &'a [Row],
    dates: String,
}

impl<'a> Table<'a> {
    /// `title` : début du titre du bloc, en première ligne (« December 2026 staff projections »).
    fn find(rows: &'a [Row], matches: impl Fn(&str) -> bool) -> Option<Self> {
        let (dates, _) = rows.first()?.iter().find(|(_, text)| matches(text))?;
        Some(Self {
            rows,
            dates: dates.clone(),
        })
    }

    fn column(&self, titles: &[&str]) -> Option<String> {
        let from = column_number(&self.dates);
        self.rows
            .get(1)?
            .iter()
            .filter(|(column, _)| column_number(column) > from)
            .find(|(_, text)| titles.contains(&text.trim()))
            .map(|(column, _)| column.clone())
    }

    fn values(&self, titles: &[&str]) -> Vec<(String, f64)> {
        let Some(column) = self.column(titles) else {
            return Vec::new();
        };
        self.rows
            .iter()
            .skip(3)
            .filter_map(|row| {
                let period = quarter_of(cell(row, &self.dates)?)?;
                let value: f64 = cell(row, &column)?.parse().ok()?;
                let value = (value * 100.0).round() / 100.0;
                value.is_finite().then_some((period, value))
            })
            .collect()
    }
}

/// Un trimestre avant l'édition, puis tout l'horizon.
fn build(
    edition: String,
    prices: &[Row],
    economy: &[Row],
    scenarios: &[Row],
) -> Result<Edition, String> {
    let own = |text: &str| text.contains("staff projections");
    let prices = Table::find(prices, own).ok_or("projections : prix non reconnus")?;
    let economy = Table::find(economy, own).ok_or("projections : activité non reconnue")?;
    let hicp = prices.values(&["HICP inflation", "HICP"]);
    let start = parse_period(&edition)
        .and_then(|date| date.checked_sub_months(chrono::Months::new(3)))
        .map(|date| format!("{}-Q{}", date.year(), date.month0() / 3 + 1))
        .ok_or("édition invalide")?;
    let find = |values: &[(String, f64)], period: &str| {
        values.iter().find(|(p, _)| p == period).map(|(_, v)| *v)
    };
    let columns = [
        prices.values(&["HICP excluding energy and food"]),
        prices.values(&["HICP energy"]),
        prices.values(&["HICP food"]),
        prices.values(&["HICP non-energy industrial goods"]),
        prices.values(&["HICP services"]),
        economy.values(&["Real GDP growth", "Real GDP"]),
        economy.values(&["Unemployment rate"]),
    ];
    let quarters: Vec<Quarter> = hicp
        .iter()
        .filter(|(period, _)| *period >= start)
        .map(|(period, value)| {
            let at = |k: usize| find(&columns[k], period);
            Quarter {
                period: period.clone(),
                hicp: Some(*value),
                core: at(0),
                energy: at(1),
                food: at(2),
                goods: at(3),
                services: at(4),
                gdp: at(5),
                unemployment: at(6),
            }
        })
        .collect();
    // Contrôle : un an de prévisions au moins, avec le PIB et la sous-jacente, valeurs plausibles.
    let complete = quarters
        .iter()
        .filter(|q| q.core.is_some() && q.gdp.is_some());
    let plausible = quarters
        .iter()
        .all(|q| q.hicp.is_some_and(|v| (-10.0..30.0).contains(&v)));
    if complete.count() < 5 || !plausible {
        return Err("projections : trajectoire non reconnue".into());
    }
    let scenarios = ["milder", "adverse", "severe"]
        .into_iter()
        .filter_map(|name| {
            let table = Table::find(scenarios, |text| text.to_lowercase().contains(name))?;
            let (core, gdp) = (
                table.values(&["HICP excluding energy and food"]),
                table.values(&["Real GDP"]),
            );
            let quarters: Vec<Quarter> = table
                .values(&["HICP"])
                .into_iter()
                .map(|(period, value)| Quarter {
                    hicp: Some(value),
                    core: find(&core, &period),
                    gdp: find(&gdp, &period),
                    period,
                    ..Quarter::default()
                })
                .collect();
            (!quarters.is_empty()).then(|| Scenario {
                name: name.into(),
                quarters,
            })
        })
        .collect();
    Ok(Edition {
        edition,
        quarters,
        scenarios,
    })
}

// ---------- Attendu et surprises ----------

/// Série suivie : identifiant de Glaux, et sa valeur dans les projections de la BCE.
type Field = (&'static str, fn(&Quarter) -> Option<f64>);

const FIELDS: [Field; 3] = [
    ("hicp", |q| q.hicp),
    ("core_inflation", |q| q.core),
    ("gdp_qoq", |q| q.gdp),
];

/// Publications passées montrées (mois).
const PAST_MONTHS: usize = 12;
const PAST_QUARTERS: usize = 4;

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Release {
    pub indicator: &'static str,
    /// « 2026-12 » ou « 2026-Q4 ».
    pub period: String,
    /// Jour de publication, pour une publication à venir.
    pub date: Option<String>,
    pub expected: Option<f64>,
    /// Édition des projections utilisée.
    pub edition: Option<String>,
    /// Chiffre de la période précédente.
    pub previous: Option<f64>,
    pub actual: Option<f64>,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Outlook {
    pub upcoming: Vec<Release>,
    /// De la plus ancienne à la plus récente, série par série.
    pub past: Vec<Release>,
    pub editions: Vec<Edition>,
}

/// Ce que la BCE attend pour `period`, avec la dernière édition parue avant la publication.
///
/// Mois : la BCE prévoit la moyenne du trimestre ; on en retire les mois déjà connus et on partage
/// le reste entre les mois qui manquent. Trimestre : sa prévision telle quelle.
fn expected(
    editions: &[Edition],
    value: fn(&Quarter) -> Option<f64>,
    period: &str,
    known: &[Observation],
) -> Option<(f64, String)> {
    let start = parse_period(period)?;
    let monthly = !period.contains("-Q");
    // Dernier mois de la période : une édition parue ce mois-là précède la publication.
    let last_month = match monthly {
        true => start,
        false => start.checked_add_months(chrono::Months::new(2))?,
    };
    let last_month = last_month.format("%Y-%m").to_string();
    let edition = editions.iter().rfind(|e| e.edition <= last_month)?;
    let quarter = format!("{}-Q{}", start.year(), start.month0() / 3 + 1);
    let mean = value(edition.quarters.iter().find(|q| q.period == quarter)?)?;
    if !monthly {
        return Some((mean, edition.edition.clone()));
    }
    let before: Vec<f64> = (0..start.month0() % 3)
        .map(|k| {
            let month = start.checked_sub_months(chrono::Months::new(k + 1))?;
            let month = month.format("%Y-%m").to_string();
            known.iter().find(|o| o.date == month).map(|o| o.value)
        })
        .collect::<Option<_>>()?;
    let missing = 3.0 - before.len() as f64;
    let value = (3.0 * mean - before.iter().sum::<f64>()) / missing;
    Some(((value * 10.0).round() / 10.0, edition.edition.clone()))
}

fn release(
    editions: &[Edition],
    (indicator, value): Field,
    period: String,
    date: Option<String>,
    known: &[Observation],
) -> Release {
    let expected = expected(editions, value, &period, known);
    let place = known.iter().position(|o| o.date == period);
    Release {
        indicator,
        actual: place.map(|i| known[i].value),
        previous: match place {
            Some(i) => i.checked_sub(1).map(|i| known[i].value),
            None => known.last().map(|o| o.value),
        },
        expected: expected.as_ref().map(|(value, _)| *value),
        edition: expected.map(|(_, edition)| edition),
        period,
        date,
    }
}

/// Publications à venir (la prochaine de chaque série) et résultats passés. `series(id)` :
/// observations de la zone euro.
pub fn outlook<'a>(
    editions: Vec<Edition>,
    calendar: &Calendar,
    today: NaiveDate,
    series: impl Fn(&str) -> &'a [Observation],
) -> Outlook {
    let next = |dates: &[String]| {
        dates
            .iter()
            .find(|date| parse_period(date).is_some_and(|d| d >= today))
            .cloned()
    };
    let mut upcoming = Vec::new();
    let mut past = Vec::new();
    for field in FIELDS {
        let known = series(field.0);
        let quarterly = field.0 == "gdp_qoq";
        let date = next(if quarterly {
            &calendar.gdp
        } else {
            &calendar.hicp
        });
        // L'estimation rapide porte sur le mois, ou le trimestre, précédent.
        let period = date.as_deref().and_then(parse_period).and_then(|day| {
            let back = if quarterly { 3 } else { 1 };
            let start = day.checked_sub_months(chrono::Months::new(back))?;
            Some(match quarterly {
                true => format!("{}-Q{}", start.year(), start.month0() / 3 + 1),
                false => start.format("%Y-%m").to_string(),
            })
        });
        if let Some(period) = period {
            upcoming.push(release(&editions, field, period, date, known));
        }
        let shown = if quarterly {
            PAST_QUARTERS
        } else {
            PAST_MONTHS
        };
        let results = known[known.len().saturating_sub(shown)..].iter();
        past.extend(
            results
                .map(|o| release(&editions, field, o.date.clone(), None, known))
                .filter(|r| r.expected.is_some()),
        );
    }
    Outlook {
        upcoming,
        past,
        editions,
    }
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

    fn day(text: &str) -> NaiveDate {
        parse_period(text).unwrap()
    }

    #[test]
    fn editions_integrees() {
        let editions = merged(Vec::new());
        assert_eq!(editions.len(), 5);
        let last = editions.last().unwrap();
        assert_eq!(
            (last.edition.as_str(), last.scenarios.len()),
            ("2026-12", 3)
        );
        // Moyenne 2027 des 4 trimestres : 3,1 %, comme la prévision annuelle publiée.
        let mean = last
            .quarters
            .iter()
            .filter(|q| q.period.starts_with("2027"))
            .filter_map(|q| q.hicp)
            .sum::<f64>()
            / 4.0;
        assert!((mean - 3.1).abs() < 0.05);
        assert!(!outdated(&editions, day("2027-02-28")));
        assert!(outdated(&editions, day("2027-03-01")));
        assert!(outdated(&[], day("2026-12-23")));
    }

    #[test]
    fn attendu_du_mois_et_surprise() {
        let hicp = points(&[
            ("2026-08", 3.2),
            ("2026-09", 3.8),
            ("2026-10", 4.0),
            ("2026-11", 3.7),
        ]);
        let core = points(&[("2026-09", 2.5), ("2026-10", 2.6), ("2026-11", 2.4)]);
        let gdp = points(&[("2026-Q2", 0.7), ("2026-Q3", 0.4)]);
        let view = outlook(
            builtin(),
            &Calendar::builtin(),
            day("2026-12-23"),
            |id| match id {
                "hicp" => &hicp,
                "core_inflation" => &core,
                _ => &gdp,
            },
        );
        // Moyenne du T4 à 3,8 %, avec 4,0 et 3,7 : il reste 3,7 % pour décembre.
        let next = &view.upcoming[0];
        assert_eq!((next.indicator, next.period.as_str()), ("hicp", "2026-12"));
        assert_eq!(
            (next.date.as_deref(), next.expected),
            (Some("2027-01-06"), Some(3.7))
        );
        assert_eq!((next.previous, next.actual), (Some(3.7), None));
        let gdp_next = &view.upcoming[2];
        assert_eq!(
            (gdp_next.period.as_str(), gdp_next.expected),
            ("2026-Q4", Some(0.3))
        );

        // Novembre : édition de septembre (T4 à 3,6 %), octobre connu à 4,0 → 3,4 attendu.
        let november = view
            .past
            .iter()
            .find(|r| r.indicator == "hicp" && r.period == "2026-11");
        let november = november.unwrap();
        assert_eq!((november.expected, november.actual), (Some(3.4), Some(3.7)));
        assert_eq!(november.edition.as_deref(), Some("2026-09"));
        // Septembre : juillet manque, l'attendu ne se calcule pas.
        assert!(!view
            .past
            .iter()
            .any(|r| r.indicator == "hicp" && r.period == "2026-09"));
        let third = view.past.iter().find(|r| r.period == "2026-Q3").unwrap();
        assert_eq!(
            (third.expected, third.edition.as_deref()),
            (Some(0.3), Some("2026-09"))
        );
    }

    #[test]
    fn page_et_fichier_de_la_derniere_edition() {
        let index = r##"<a href="/press/projections/html/ecb.projections202612_eurosystemstaff~871a.en.html#toc3">
            <a href="https://www.ecb.europa.eu/press/projections/html/ecb.projections202612_eurosystemstaff~871a.en.html">
            <a href="/press/projections/html/ecb.projections202609_ecbstaff~8e34.en.html">
            <a href="/pub/pdf/other/ecb.projections202703_annex.en.xlsx">"##;
        let (edition, page) = latest_page(index).unwrap();
        assert_eq!(edition, "2026-12");
        assert_eq!(
            page,
            "/press/projections/html/ecb.projections202612_eurosystemstaff~871a.en.html"
        );
        assert!(latest_page("<a href=\"/autre.html\">").is_none());
        assert_eq!(quarter_of("46387").as_deref(), Some("2026-Q4"));
        assert_eq!(
            (column_number("A"), column_number("Z"), column_number("AA")),
            (1, 26, 27)
        );
    }

    /// Un petit classeur de même forme que celui de la BCE : colonnes de l'édition précédente à
    /// droite, titres dans un autre ordre, cellules vides.
    #[test]
    fn lit_un_classeur() {
        let row = |cells: &[(&str, &str)]| -> Row {
            cells
                .iter()
                .map(|(c, t)| (c.to_string(), t.to_string()))
                .collect()
        };
        let serials = ["46203", "46295", "46387", "46477", "46568", "46660"];
        let mut prices = vec![
            row(&[
                ("A", "December 2026 staff projections"),
                ("E", "September 2026 staff projections"),
            ]),
            row(&[
                ("B", "HICP inflation"),
                ("C", "Import deflator"),
                ("D", "HICP excluding energy and food"),
                ("F", "HICP inflation"),
                ("G", "HICP energy"),
            ]),
            row(&[("B", "annual percentage change")]),
        ];
        let mut economy = vec![
            row(&[("A", "December 2026 staff projections")]),
            row(&[("B", "Real GDP growth"), ("C", "Unemployment rate  ")]),
            row(&[]),
        ];
        for serial in serials {
            prices.push(row(&[
                ("A", serial),
                ("B", "3.7999999999999998"),
                ("D", "2.5"),
                ("F", "9"),
            ]));
            economy.push(row(&[("A", serial), ("B", "0.3"), ("C", "6.5")]));
        }
        prices.push(row(&[("A", "Note: …")]));
        let scenarios = vec![
            row(&[("A", "… - Milder scenario"), ("F", "… - Adverse scenario")]),
            row(&[
                ("B", "Real GDP"),
                ("C", "HICP"),
                ("G", "Real GDP"),
                ("H", "HICP"),
            ]),
            row(&[]),
            row(&[
                ("A", "46477"),
                ("B", "0.3"),
                ("C", "3.6"),
                ("F", "46477"),
                ("G", "0.1"),
                ("H", "4.3"),
            ]),
        ];
        let edition = build("2026-12".into(), &prices, &economy, &scenarios).unwrap();
        // Un trimestre avant l'édition, pas plus.
        assert_eq!(edition.quarters[0].period, "2026-Q3");
        assert_eq!(
            (edition.quarters[1].hicp, edition.quarters[1].core),
            (Some(3.8), Some(2.5))
        );
        assert_eq!(edition.quarters[1].unemployment, Some(6.5));
        assert_eq!(edition.scenarios.len(), 2);
        assert_eq!(edition.scenarios[1].quarters[0].hicp, Some(4.3));
        assert!(build("2026-12".into(), &economy, &prices, &[]).is_err());
    }

    /// Test réel (nécessite Internet) : cargo test -- --ignored --nocapture
    /// Le fichier de décembre 2026 (ou plus récent), relu en entier.
    #[test]
    #[ignore]
    fn telecharge_les_projections_trimestrielles() {
        let edition = fetch(&crate::ecb::new_agent(), &[]).unwrap().unwrap();
        println!(
            "OK   édition {}, {} trimestres",
            edition.edition,
            edition.quarters.len()
        );
        if let Some(known) = builtin().iter().find(|e| e.edition == edition.edition) {
            assert_eq!(*known, edition);
        }
        assert!(edition
            .quarters
            .iter()
            .all(|q| q.energy.is_some() && q.services.is_some()));
    }
}
