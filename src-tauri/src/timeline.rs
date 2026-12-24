// Machine à remonter le temps (v3.0) : ce qui manque au cache principal pour revenir en 2001.
//
// - 5 indicateurs d'Eurostat pour les 27 pays de l'Union depuis 2000, et le taux à 10 ans moyen de
//   la zone euro depuis 1999. Six requêtes, moins d'une seconde chacune ;
// - prévisions de la BCE : celles de décembre 2000 à décembre 2026 sont dans l'app
//   (src/past-projections.json, relevées une fois : la base MPD met près d'une minute à les
//   donner toutes). Ici, seulement les éditions parues depuis.
//
// Les autres séries de la zone euro viennent des historiques de Glaux (get_history). Les calculs
// (épisodes proches, prévu et réel) sont dans src/timeline.ts.

use std::collections::BTreeMap;

use chrono::{Datelike, NaiveDate};
use serde::{Deserialize, Serialize};

use crate::data::Observation;
use crate::europe::{self, Europe, Indicator, Point};
use crate::eurostat;

const COUNTRIES: [Indicator; 5] = [
    ("hicp", "prc_hicp_minr?unit=RCH_A&coicop18=TOTAL", "2000-01"),
    (
        "unemployment",
        "une_rt_m?s_adj=SA&age=TOTAL&unit=PC_ACT&sex=T",
        "2000-01",
    ),
    (
        "gdp_yoy",
        "namq_10_gdp?unit=CLV_PCH_SM&s_adj=SCA&na_item=B1GQ",
        "2000-Q1",
    ),
    ("yield", "irt_lt_mcby_m?int_rt=MCBY", "2000-01"),
    (
        "debt",
        "gov_10q_ggdebt?unit=PC_GDP&sector=S13&na_item=GD",
        "2000-Q1",
    ),
];
/// Taux à 10 ans de la zone euro (composition de chaque époque).
const EURO_YIELD: &str = "irt_lt_mcby_m?int_rt=MCBY&geo=EA&sinceTimePeriod=1999-01";

/// Valeurs qui se suivent, mois par mois ou trimestre par trimestre à partir de `from` : bien plus
/// court que des dates répétées 40 000 fois.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Line {
    pub from: String,
    pub values: Vec<Option<f64>>,
}

/// Prévisions d'une édition, année par année : inflation, PIB, chômage.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct NewEdition {
    pub edition: String,
    pub values: BTreeMap<String, BTreeMap<String, f64>>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Timeline {
    pub countries: BTreeMap<String, BTreeMap<String, Line>>,
    /// Taux à 10 ans de la zone euro.
    pub euro_yield: Line,
    pub editions: Vec<NewEdition>,
}

/// Rang d'une période et nombre de périodes par an : « 2026-11 » → (2026 × 12 + 10, 12).
fn rank(period: &str) -> Option<(i32, i32)> {
    let (year, rest) = period.split_once('-')?;
    let year: i32 = year.parse().ok()?;
    let (number, per_year): (i32, i32) = match rest.strip_prefix('Q') {
        Some(quarter) => (quarter.parse().ok()?, 4),
        None => (rest.parse().ok()?, 12),
    };
    (1..=per_year)
        .contains(&number)
        .then_some((year * per_year + number - 1, per_year))
}

fn line(points: impl Iterator<Item = (String, f64)>) -> Option<Line> {
    let known: BTreeMap<i32, (String, f64)> = points
        .filter_map(|(period, value)| Some((rank(&period)?.0, (period, value))))
        .collect();
    let (first, (from, _)) = known.first_key_value()?;
    let last = *known.last_key_value()?.0;
    Some(Line {
        from: from.clone(),
        values: (*first..=last)
            .map(|k| known.get(&k).map(|(_, value)| *value))
            .collect(),
    })
}

fn points(line: &Line) -> Vec<Point> {
    let Some((first, per_year)) = rank(&line.from) else {
        return Vec::new();
    };
    let period = |k: i32| match per_year {
        4 => format!("{}-Q{}", k / 4, k % 4 + 1),
        _ => format!("{}-{:02}", k / 12, k % 12 + 1),
    };
    (first..)
        .zip(&line.values)
        .filter_map(|(k, value)| Some(Point(period(k), (*value)?)))
        .collect()
}

pub fn fetch(
    agent: &ureq::Agent,
    known: Option<&Timeline>,
    today: NaiveDate,
) -> Result<Timeline, String> {
    // Un indicateur en échec garde ses anciennes valeurs, remises sous la forme de la carte.
    let old: Option<Europe> = known.map(|k| {
        let country = |lines: &BTreeMap<String, Line>| {
            lines
                .iter()
                .map(|(code, line)| (code.clone(), points(line)))
                .collect()
        };
        k.countries
            .iter()
            .map(|(id, lines)| (id.clone(), country(lines)))
            .collect()
    });
    let europe = europe::fetch_all(agent, &COUNTRIES, old.as_ref())?;
    let countries = europe
        .into_iter()
        .map(|(id, countries)| {
            let lines = countries
                .into_iter()
                .filter_map(|(code, p)| {
                    Some((code, line(p.into_iter().map(|Point(d, v)| (d, v)))?))
                })
                .collect();
            (id, lines)
        })
        .collect();
    let euro_yield = eurostat::fetch_by(agent, EURO_YIELD, "geo")
        .and_then(|series| {
            let points: Vec<Observation> = series.into_iter().flat_map(|(_, p)| p).collect();
            line(points.into_iter().map(|o| (o.date, o.value)))
                .ok_or_else(|| "taux à 10 ans absents".to_string())
        })
        .or_else(|e| known.map(|k| k.euro_yield.clone()).ok_or(e))?;
    Ok(Timeline {
        countries,
        euro_yield,
        editions: new_editions(agent, today).unwrap_or_else(|e| {
            eprintln!("Nouvelles prévisions de la BCE : {e}");
            known.map(|k| k.editions.clone()).unwrap_or_default()
        }),
    })
}

/// Lettres de la BCE (voir forecasts.rs) et mois de publication.
const EDITIONS: [(char, u32); 4] = [('W', 3), ('G', 6), ('S', 9), ('A', 12)];
/// Dernière édition intégrée à l'app.
const EMBEDDED: (i32, u32) = (2026, 12);

/// Codes des éditions parues depuis celle de l'app, au plus tard ce mois-ci.
fn codes_until(today: NaiveDate) -> Vec<String> {
    (EMBEDDED.0..=today.year())
        .flat_map(|year| EDITIONS.map(|(letter, month)| (year, month, letter)))
        .filter(|&(year, month, _)| {
            (year, month) > EMBEDDED && (year, month) <= (today.year(), today.month())
        })
        .map(|(year, _, letter)| format!("{letter}{:02}", year % 100))
        .collect()
}

fn new_editions(agent: &ureq::Agent, today: NaiveDate) -> Result<Vec<NewEdition>, String> {
    let codes = codes_until(today);
    if codes.is_empty() {
        return Ok(Vec::new());
    }
    let url = format!(
        "https://data-api.ecb.europa.eu/service/data/MPD/A.U2.HIC+YER+URX..{}.0000?format=csvdata&detail=dataonly&startPeriod=2015",
        codes.join("+")
    );
    let mut response = agent
        .get(&url)
        .call()
        .map_err(|e| format!("BCE injoignable ({e})"))?;
    match response.status().as_u16() {
        200 => {}
        404 => return Ok(Vec::new()), // édition du mois pas encore parue
        code => return Err(format!("code HTTP {code}")),
    }
    let body = response
        .body_mut()
        .read_to_string()
        .map_err(|e| format!("réponse interrompue ({e})"))?;
    parse(&body)
}

fn parse(body: &str) -> Result<Vec<NewEdition>, String> {
    let mut reader = csv::ReaderBuilder::new()
        .flexible(true)
        .from_reader(body.as_bytes());
    let headers = reader.headers().map_err(|e| e.to_string())?.clone();
    let column = |name: &str| {
        headers
            .iter()
            .position(|h| h.trim().trim_start_matches('\u{feff}') == name)
            .ok_or_else(|| format!("colonne {name} absente"))
    };
    let (key, year, value) = (column("KEY")?, column("TIME_PERIOD")?, column("OBS_VALUE")?);
    let mut editions: BTreeMap<String, BTreeMap<String, BTreeMap<String, f64>>> = BTreeMap::new();
    for record in reader.records().flatten() {
        let field = |k: usize| record.get(k).unwrap_or_default().trim();
        let parts: Vec<&str> = field(key).split('.').collect();
        let [_, _, _, item, measure, code, _] = parts[..] else {
            continue;
        };
        let id = match (item, measure) {
            ("HIC", "A") => "hicp",
            ("YER", "A") => "gdp",
            ("URX", "F") => "unemployment",
            _ => continue,
        };
        let month = EDITIONS.iter().find(|(l, _)| code.starts_with(*l));
        let (Some((_, month)), Some(Ok(short)), Ok(value)) = (
            month,
            code.get(1..).map(str::parse::<i32>),
            field(value).parse::<f64>(),
        ) else {
            continue;
        };
        if !value.is_finite() {
            continue;
        }
        editions
            .entry(format!("20{short:02}-{month:02}"))
            .or_default()
            .entry(id.into())
            .or_default()
            .insert(field(year).into(), value);
    }
    Ok(editions
        .into_iter()
        .filter(|(_, values)| values.len() == 3)
        .map(|(edition, values)| NewEdition { edition, values })
        .collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn valeurs_qui_se_suivent_trous_compris() {
        let own = |list: &[(&str, f64)]| {
            line(
                list.iter()
                    .map(|(p, v)| (p.to_string(), *v))
                    .collect::<Vec<_>>()
                    .into_iter(),
            )
        };
        let months = own(&[("2009-01", 3.0), ("2008-11", 1.0), ("illisible", 9.0)]).unwrap();
        assert_eq!(months.from, "2008-11");
        assert_eq!(months.values, [Some(1.0), None, Some(3.0)]);
        assert_eq!(
            points(&months),
            [Point("2008-11".into(), 1.0), Point("2009-01".into(), 3.0)]
        );
        let quarters = own(&[("2008-Q4", 1.0), ("2009-Q1", -5.0)]).unwrap();
        assert_eq!(quarters.values.len(), 2);
        assert_eq!(points(&quarters)[1], Point("2009-Q1".into(), -5.0));
        assert_eq!(own(&[]), None);
    }

    #[test]
    fn nouvelles_editions_seulement() {
        let day = |y, m| NaiveDate::from_ymd_opt(y, m, 24).unwrap();
        assert!(codes_until(day(2026, 12)).is_empty());
        assert!(codes_until(day(2027, 2)).is_empty());
        assert_eq!(codes_until(day(2027, 7)), ["W27", "G27"]);
        assert_eq!(
            codes_until(day(2028, 3)),
            ["W27", "G27", "S27", "A27", "W28"]
        );
    }

    #[test]
    fn lit_les_previsions_de_la_bce() {
        let head =
            "KEY,FREQ,REF_AREA,PD_ITEM,SERIES_DENOM,PD_SEAS_EX,PD_ORIGIN,TIME_PERIOD,OBS_VALUE\r\n";
        let row = |item: &str, measure: &str, edition: &str, year: i32, value: &str| {
            format!("MPD.A.U2.{item}.{measure}.{edition}.0000,A,U2,{item},{measure},{edition},0000,{year},{value}\r\n")
        };
        let body = [
            head.to_string(),
            row("HIC", "A", "W27", 2026, "3.1"),
            row("HIC", "A", "W27", 2027, "2.9"),
            row("YER", "A", "W27", 2027, "1.2"),
            row("YER", "F", "W27", 2027, "15000"),
            row("URX", "F", "W27", 2027, "6.5"),
            row("URX", "F", "W27", 2028, "NaN"),
            row("HIC", "A", "G27", 2027, "2.8"), // incomplète : ignorée
        ]
        .concat();
        let editions = parse(&body).unwrap();
        assert_eq!(editions.len(), 1);
        assert_eq!(editions[0].edition, "2027-03");
        assert_eq!(editions[0].values["hicp"]["2026"], 3.1);
        assert_eq!(editions[0].values["gdp"]["2027"], 1.2);
        assert_eq!(editions[0].values["unemployment"].len(), 1);
        assert!(parse("a,b\n1,2").is_err());
    }

    /// Test réel (nécessite Internet) : cargo test -- --ignored --nocapture
    #[test]
    #[ignore]
    fn telecharge_25_ans() {
        let today = NaiveDate::from_ymd_opt(2026, 12, 24).unwrap();
        let timeline = fetch(&crate::ecb::new_agent(), None, today).unwrap();
        for (id, _, start) in COUNTRIES {
            let lines = &timeline.countries[id];
            let early = lines.values().filter(|l| l.from.starts_with(&start[..4]));
            println!("OK   {id:<14} {} pays", lines.len());
            assert!(lines.len() >= 26 && early.count() >= 14, "{id}");
        }
        assert_eq!(timeline.euro_yield.from, "1999-01");
    }
}
