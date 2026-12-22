// Prévisions pour la zone euro (v0.9), affichées sous la courbe des indicateurs concernés :
// - projections macroéconomiques des services de l'Eurosystème et de la BCE, publiées 4 fois par
//   an le jour de la décision de mars, juin, septembre et décembre (jeu « MPD ») ;
// - enquête de la BCE auprès des prévisionnistes professionnels (« SPF »), trimestrielle :
//   moyenne des réponses d'une cinquantaine de banques et d'instituts.
// Moyennes annuelles : inflation, inflation sous-jacente, croissance du PIB, taux de chômage.
//
// Demandées une fois par jour au plus (elles changent 8 fois par an) et gardées dans le cache.

use chrono::{Datelike, Months, NaiveDate};
use serde::{Deserialize, Serialize};

const API_BASE: &str = "https://data-api.ecb.europa.eu/service/data";

/// Années affichées au plus, à partir de l'année en cours.
const YEARS: i32 = 4;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Source {
    /// Projections de l'Eurosystème et de la BCE.
    Ecb,
    /// Enquête auprès des prévisionnistes professionnels.
    Spf,
}

/// Prévision d'un indicateur pour une année.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Forecast {
    /// Indicateur de Glaux : « hicp », « core_inflation », « gdp_yoy », « unemployment ».
    pub indicator: String,
    pub year: i32,
    pub value: f64,
    /// Valeur de l'édition précédente (None : année pas encore prévue alors).
    pub previous: Option<f64>,
}

impl Source {
    /// Nom court, comme dans l'interface.
    pub fn id(self) -> &'static str {
        match self {
            Source::Ecb => "ecb",
            Source::Spf => "spf",
        }
    }
}

/// Une édition des prévisions d'une source.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ForecastSet {
    pub source: Source,
    /// Date de l'édition : « 2026-12 » (projections) ou « 2026-Q4 » (enquête).
    pub edition: String,
    pub previous_edition: Option<String>,
    pub values: Vec<Forecast>,
}

/// Une valeur lue dans une réponse : (indicateur, édition, année, valeur).
type Point = (&'static str, String, i32, f64);

/// Télécharge les deux sources ; une source en échec est rapportée sans bloquer l'autre.
pub fn fetch(agent: &ureq::Agent, today: NaiveDate) -> (Vec<ForecastSet>, Vec<String>) {
    let mut sets = Vec::new();
    let mut errors = Vec::new();
    for (source, url) in [
        (Source::Ecb, projections_url(today)),
        (Source::Spf, survey_url(today)),
    ] {
        let set = get(agent, &url)
            .and_then(|body| parse(&body, source))
            .and_then(|points| {
                latest_edition(source, &points).ok_or_else(|| "aucune prévision reçue".to_string())
            });
        match set {
            Ok(set) => sets.push(set),
            Err(e) => errors.push(format!("prévisions {source:?} : {e}")),
        }
    }
    (sets, errors)
}

/// Prévisions à afficher : de l'année en cours aux `YEARS` suivantes.
pub fn current(sets: &[ForecastSet], today: NaiveDate) -> Vec<ForecastSet> {
    let years = today.year()..today.year() + YEARS;
    sets.iter()
        .map(|set| ForecastSet {
            values: set
                .values
                .iter()
                .filter(|f| years.contains(&f.year))
                .cloned()
                .collect(),
            ..set.clone()
        })
        .filter(|set| !set.values.is_empty())
        .collect()
}

fn get(agent: &ureq::Agent, url: &str) -> Result<String, String> {
    let mut response = agent
        .get(url)
        .call()
        .map_err(|e| format!("BCE injoignable ({e})"))?;
    match response.status().as_u16() {
        200 => response
            .body_mut()
            .read_to_string()
            .map_err(|e| format!("réponse interrompue ({e})")),
        code => Err(format!("code HTTP {code}")),
    }
}

/// Éditions des projections : code du jeu MPD et mois de publication. Les lettres sont celles de
/// la BCE (hiver, printemps, été, automne ; « G » pour le printemps).
const EDITIONS: [(char, u32); 4] = [('W', 3), ('G', 6), ('S', 9), ('A', 12)];

/// Les 3 dernières éditions possibles à cette date, de la plus récente à la plus ancienne. La
/// première peut ne pas être encore publiée (1er décembre) : d'où 3, pour en avoir 2.
fn editions(today: NaiveDate) -> Vec<String> {
    (0..12)
        .filter_map(|back| {
            let month = today.checked_sub_months(Months::new(back))?;
            let (letter, _) = EDITIONS.iter().find(|(_, m)| *m == month.month())?;
            Some(format!("{letter}{:02}", month.year() % 100))
        })
        .take(3)
        .collect()
}

fn projections_url(today: NaiveDate) -> String {
    format!(
        "{API_BASE}/MPD/A.U2.HIC+HEF+YER+URX..{}.0000?format=csvdata&detail=dataonly&startPeriod={}",
        editions(today).join("+"),
        today.year()
    )
}

fn survey_url(today: NaiveDate) -> String {
    // 8 mois : au moins les deux dernières enquêtes.
    let start = today
        .checked_sub_months(Months::new(8))
        .unwrap_or(today)
        .format("%Y-%m-01");
    format!(
        "{API_BASE}/SPF/Q.U2.HICP+CORE+RGDP+UNEM.POINT..Q.AVG?format=csvdata&detail=dataonly&startPeriod={start}"
    )
}

/// Lit une réponse CSV : seules les prévisions annuelles des 4 indicateurs sont gardées.
fn parse(body: &str, source: Source) -> Result<Vec<Point>, String> {
    let mut reader = csv::ReaderBuilder::new()
        .flexible(true)
        .from_reader(body.as_bytes());
    let headers = reader
        .headers()
        .map_err(|e| format!("CSV illisible : {e}"))?
        .clone();
    let column = |name: &str| {
        headers
            .iter()
            .position(|h| h.trim().trim_start_matches('\u{feff}') == name)
            .ok_or_else(|| format!("colonne {name} absente"))
    };
    let (key, period, value) = (column("KEY")?, column("TIME_PERIOD")?, column("OBS_VALUE")?);
    Ok(reader
        .records()
        .flatten()
        .filter_map(|record| {
            let value: f64 = record.get(value)?.trim().parse().ok()?;
            let (key, period) = (record.get(key)?.trim(), record.get(period)?.trim());
            let (indicator, edition, year) = match source {
                Source::Ecb => projection(key, period)?,
                Source::Spf => survey(key, period)?,
            };
            value
                .is_finite()
                .then_some((indicator, edition, year, value))
        })
        .collect())
}

/// « MPD.A.U2.HIC.A.A26.0000 » en 2027 → inflation, édition « 2026-12 », 2027.
/// « A » : croissance annuelle ; « F » : niveau (taux de chômage).
fn projection(key: &str, period: &str) -> Option<(&'static str, String, i32)> {
    let parts: Vec<&str> = key.split('.').collect();
    let [_, _, _, item, measure, edition, _] = parts[..] else {
        return None;
    };
    let indicator = match (item, measure) {
        ("HIC", "A") => "hicp",
        ("HEF", "A") => "core_inflation",
        ("YER", "A") => "gdp_yoy",
        ("URX", "F") => "unemployment",
        _ => return None,
    };
    let (_, month) = EDITIONS
        .iter()
        .find(|(letter, _)| edition.starts_with(*letter))?;
    let year: i32 = edition.get(1..)?.parse().ok()?;
    Some((
        indicator,
        format!("20{year:02}-{month:02}"),
        period.parse().ok()?,
    ))
}

/// « SPF.Q.U2.HICP.POINT.2027.Q.AVG » au 4e trimestre 2026 → inflation, « 2026-Q4 », 2027.
/// Horizons glissants (« P12M ») et long terme (« LT », et la même valeur sous une année à
/// 5 ans) : ignorés.
fn survey(key: &str, period: &str) -> Option<(&'static str, String, i32)> {
    let parts: Vec<&str> = key.split('.').collect();
    let [_, _, _, item, _, horizon, _, _] = parts[..] else {
        return None;
    };
    let indicator = match item {
        "HICP" => "hicp",
        "CORE" => "core_inflation",
        "RGDP" => "gdp_yoy",
        "UNEM" => "unemployment",
        _ => return None,
    };
    let year: i32 = horizon.parse().ok()?;
    let survey_year: i32 = period.split_once("-Q")?.0.parse().ok()?;
    (year - survey_year < 4).then(|| (indicator, period.to_string(), year))
}

/// Dernière édition, avec la valeur de la précédente pour montrer les révisions.
fn latest_edition(source: Source, points: &[Point]) -> Option<ForecastSet> {
    let mut editions: Vec<&String> = points.iter().map(|(_, edition, _, _)| edition).collect();
    editions.sort();
    editions.dedup();
    let latest = editions.pop()?.clone();
    let previous = editions.pop().cloned();
    let find = |edition: &str, indicator: &str, year: i32| {
        points
            .iter()
            .find(|(i, e, y, _)| *i == indicator && e == edition && *y == year)
            .map(|(_, _, _, value)| *value)
    };
    let mut values: Vec<Forecast> = points
        .iter()
        .filter(|(_, edition, _, _)| *edition == latest)
        .map(|(indicator, _, year, value)| Forecast {
            indicator: indicator.to_string(),
            year: *year,
            value: *value,
            previous: previous
                .as_deref()
                .and_then(|edition| find(edition, indicator, *year)),
        })
        .collect();
    values.sort_by(|a, b| (&a.indicator, a.year).cmp(&(&b.indicator, b.year)));
    Some(ForecastSet {
        source,
        edition: latest,
        previous_edition: previous,
        values,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn day(s: &str) -> NaiveDate {
        crate::data::parse_period(s).unwrap()
    }

    fn value(set: &ForecastSet, indicator: &str, year: i32) -> Option<(f64, Option<f64>)> {
        set.values
            .iter()
            .find(|f| f.indicator == indicator && f.year == year)
            .map(|f| (f.value, f.previous))
    }

    #[test]
    fn projections_de_la_bce_et_leur_revision() {
        let csv = "KEY,FREQ,TIME_PERIOD,OBS_VALUE\r\n\
            MPD.A.U2.HIC.A.S26.0000,A,2026,3\r\n\
            MPD.A.U2.HIC.A.S26.0000,A,2027,2.5\r\n\
            MPD.A.U2.HIC.A.A26.0000,A,2026,3.1\r\n\
            MPD.A.U2.HIC.A.A26.0000,A,2027,3.1\r\n\
            MPD.A.U2.HIC.A.A26.0000,A,2029,2\r\n\
            MPD.A.U2.URX.F.A26.0000,A,2026,6.3\r\n\
            MPD.A.U2.YER.P.A26.0000,A,2026,9\r\n";
        let set = latest_edition(Source::Ecb, &parse(csv, Source::Ecb).unwrap()).unwrap();
        assert_eq!(set.edition, "2026-12");
        assert_eq!(set.previous_edition.as_deref(), Some("2026-09"));
        assert_eq!(value(&set, "hicp", 2027), Some((3.1, Some(2.5))));
        assert_eq!(value(&set, "hicp", 2029), Some((2.0, None)));
        assert_eq!(value(&set, "unemployment", 2026), Some((6.3, None)));
        assert_eq!(value(&set, "gdp_yoy", 2026), None); // autre mesure : ignorée
    }

    #[test]
    fn enquete_aupres_des_previsionnistes() {
        let csv = "KEY,TIME_PERIOD,OBS_VALUE\n\
            SPF.Q.U2.HICP.POINT.2027.Q.AVG,2026-Q3,2.3\n\
            SPF.Q.U2.HICP.POINT.2027.Q.AVG,2026-Q4,2.63\n\
            SPF.Q.U2.HICP.POINT.2031.Q.AVG,2026-Q4,2.02\n\
            SPF.Q.U2.HICP.POINT.LT.Q.AVG,2026-Q4,2.02\n\
            SPF.Q.U2.RGDP.POINT.P21M.Q.AVG,2027-Q1,1.4\n\
            SPF.Q.U2.UNEM.POINT.2026.Q.AVG,2026-Q4,6.4\n";
        let set = latest_edition(Source::Spf, &parse(csv, Source::Spf).unwrap()).unwrap();
        assert_eq!(set.edition, "2026-Q4"); // l'horizon glissant daté de 2027 ne compte pas
        assert_eq!(value(&set, "hicp", 2027), Some((2.63, Some(2.3))));
        assert_eq!(value(&set, "hicp", 2031), None); // long terme
        assert_eq!(set.values.len(), 2);
    }

    #[test]
    fn editions_demandees() {
        assert_eq!(editions(day("2026-12-22")), ["A26", "S26", "G26"]);
        assert_eq!(editions(day("2027-02-10")), ["A26", "S26", "G26"]);
        assert_eq!(editions(day("2027-03-01")), ["W27", "A26", "S26"]);
        assert!(survey_url(day("2026-12-22")).ends_with("startPeriod=2026-04-01"));
    }

    #[test]
    fn annees_passees_retirees() {
        let forecast = |year| Forecast {
            indicator: "hicp".into(),
            year,
            value: 2.0,
            previous: None,
        };
        let sets = [ForecastSet {
            source: Source::Ecb,
            edition: "2026-12".into(),
            previous_edition: None,
            values: vec![forecast(2026), forecast(2027)],
        }];
        let shown = current(&sets, day("2027-01-02"));
        assert_eq!(shown[0].values.len(), 1);
        assert!(current(&sets, day("2028-01-02")).is_empty());
    }

    /// Test réel (nécessite Internet) : cargo test -- --ignored --nocapture
    #[test]
    #[ignore]
    fn telecharge_les_previsions() {
        let today = chrono::Local::now().date_naive();
        let (sets, errors) = fetch(&crate::ecb::new_agent(), today);
        for set in &sets {
            println!(
                "{:?} {} (avant : {:?})",
                set.source, set.edition, set.previous_edition
            );
            for f in &set.values {
                println!(
                    "OK   {:<16} {} : {:.2} (avant {:?})",
                    f.indicator, f.year, f.value, f.previous
                );
            }
        }
        assert!(errors.is_empty(), "{errors:?}");
    }
}
