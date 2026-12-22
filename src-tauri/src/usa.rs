// Données américaines (v0.8), pour comparer avec la zone euro. Sources officielles, gratuites,
// sans clé ni compte :
// - taux directeur de la Fed : haut de la fourchette cible des fonds fédéraux, publié chaque jour
//   ouvré par la Réserve fédérale de New York avec le taux effectif (EFFR) ;
//   https://markets.newyorkfed.org/static/docs/markets-api.html
// - inflation (indice CPI-U, glissement annuel calculé par Glaux sur l'indice brut, comme le
//   chiffre phare du BLS) et chômage (16 ans et plus, CVS) : Bureau of Labor Statistics, API
//   publique version 1 (sans inscription : 25 requêtes par jour et par adresse ; Glaux en fait
//   une par actualisation, les deux séries ensemble) ; https://www.bls.gov/developers/
// Le taux à 10 ans américain vient de la BCE (jeu FM, moyenne mensuelle) : voir ecb.rs.
//
// Ces séries passent par le même cache que celles de la BCE ; un échec ne bloque rien
// (anciennes données gardées, pas de message d'erreur dans le panneau).

use chrono::{Datelike, Local, NaiveDate};
use serde::Deserialize;

use crate::data::{Frequency, Observation};
use crate::ecb::{Download, Received, SeriesInfo};

const NYFED_URL: &str = "https://markets.newyorkfed.org/api/rates/unsecured/effr/search.json";
const BLS_URL: &str = "https://api.bls.gov/publicAPI/v1/timeseries/data/";
/// Indice des prix à la consommation, tous ménages urbains, non corrigé (CPI-U).
const BLS_CPI: &str = "CUUR0000SA0";
/// Taux de chômage, 16 ans et plus, corrigé des variations saisonnières.
const BLS_UNEMPLOYMENT: &str = "LNS14000000";

/// Une série américaine suivie par Glaux (hors taux à 10 ans, qui vient de la BCE).
pub struct UsDef {
    pub id: &'static str,
    /// Origine, enregistrée dans le cache et la feuille « Sources » de l'export Excel.
    pub key: &'static str,
    pub frequency: Frequency,
    pub step: bool,
}

/// Lignes de la rubrique « États-Unis », dans l'ordre du panneau (le taux à 10 ans vient de la BCE).
pub const US_ROWS: [&str; 4] = [
    "us_policy_rate",
    "us_cpi",
    "us_unemployment",
    "us_yield_10y",
];

pub const US_SERIES: [UsDef; 3] = [
    UsDef {
        id: "us_policy_rate",
        key: "NYFED.EFFR.TARGET_RATE_TO",
        frequency: Frequency::Daily,
        step: true,
    },
    UsDef {
        id: "us_cpi",
        key: "BLS.CUUR0000SA0.YOY",
        frequency: Frequency::Monthly,
        step: false,
    },
    UsDef {
        id: "us_unemployment",
        key: "BLS.LNS14000000",
        frequency: Frequency::Monthly,
        step: false,
    },
];

/// Clé, fréquence et forme d'une série américaine (None : pas une série de ce module).
pub fn series_info(id: &str) -> Option<SeriesInfo> {
    US_SERIES
        .iter()
        .find(|def| def.id == id)
        .map(|def| SeriesInfo {
            key: def.key.to_string(),
            frequency: def.frequency,
            step: def.step,
        })
}

/// Requêtes d'une actualisation : Fed de New York, puis BLS (inflation et chômage ensemble).
pub fn downloads() -> Vec<Download> {
    let pair = |id: &'static str| (id, series_info(id).map(|i| i.key).unwrap_or_default());
    vec![
        Download {
            name: "us_fed",
            series: vec![pair("us_policy_rate")],
        },
        Download {
            name: "us_bls",
            series: vec![pair("us_cpi"), pair("us_unemployment")],
        },
    ]
}

/// Exécute une requête américaine ; None si `download` n'en est pas une (requête BCE).
pub fn fetch(
    agent: &ureq::Agent,
    download: &Download,
    start: NaiveDate,
) -> Option<Result<Received, String>> {
    let today = Local::now().date_naive();
    match download.name {
        "us_fed" => Some(
            get_text(
                agent
                    .get(format!("{NYFED_URL}?startDate={start}&endDate={today}"))
                    .call(),
            )
            .and_then(|body| parse_fed(&body))
            .map(|rate| (vec![("us_policy_rate", rate)], Vec::new())),
        ),
        "us_bls" => Some(
            fetch_bls(agent, start, today.year()).map(|(cpi, unemployment)| {
                (
                    vec![("us_cpi", cpi), ("us_unemployment", unemployment)],
                    Vec::new(),
                )
            }),
        ),
        _ => None,
    }
}

/// Inflation et chômage du BLS, de `start` à la fin de l'année `last_year`.
fn fetch_bls(
    agent: &ureq::Agent,
    start: NaiveDate,
    last_year: i32,
) -> Result<(Vec<Observation>, Vec<Observation>), String> {
    // Un an de plus que la période affichée, pour le glissement annuel de l'inflation.
    let request = serde_json::json!({
        "seriesid": [BLS_CPI, BLS_UNEMPLOYMENT],
        "startyear": (start.year() - 1).to_string(),
        "endyear": last_year.to_string(),
    });
    get_text(
        agent
            .post(BLS_URL)
            .header("Content-Type", "application/json")
            .send(request.to_string()),
    )
    .and_then(|body| parse_bls(&body, start))
}

/// Années affichées par requête d'historique long : l'API du BLS sans inscription donne 10 ans
/// au plus, dont un sert de base au glissement annuel.
const BLS_BLOCK_YEARS: i32 = 9;
/// Requêtes d'historique long : 27 ans, comme les séries de la zone euro (depuis 1999-2000).
const BLS_BLOCKS: i32 = 3;

/// Historique long d'une requête américaine (vue « 10 ans » et « Max ») ; None si `download`
/// n'en est pas une. Fed de New York : depuis juillet 2000, début de sa série.
pub fn fetch_long(agent: &ureq::Agent, download: &Download) -> Option<Result<Received, String>> {
    match download.name {
        "us_fed" => fetch(agent, download, NaiveDate::from_ymd_opt(2000, 7, 3)?),
        "us_bls" => {
            let mut cpi = Vec::new();
            let mut unemployment = Vec::new();
            for (first_year, last_year) in bls_blocks(Local::now().year()) {
                match fetch_bls(agent, NaiveDate::from_ymd_opt(first_year, 1, 1)?, last_year) {
                    Ok((prices, jobless)) => {
                        cpi.extend(prices);
                        unemployment.extend(jobless);
                    }
                    Err(e) => return Some(Err(e)),
                }
            }
            Some(Ok((
                vec![("us_cpi", cpi), ("us_unemployment", unemployment)],
                Vec::new(),
            )))
        }
        _ => None,
    }
}

/// Années de chaque requête d'historique long, de la plus ancienne à la plus récente.
fn bls_blocks(this_year: i32) -> Vec<(i32, i32)> {
    (0..BLS_BLOCKS)
        .rev()
        .map(|back| {
            let last = this_year - back * BLS_BLOCK_YEARS;
            (last - BLS_BLOCK_YEARS + 1, last)
        })
        .collect()
}

/// Corps d'une réponse HTTP 200, sinon message d'erreur.
fn get_text(
    response: Result<ureq::http::Response<ureq::Body>, ureq::Error>,
) -> Result<String, String> {
    let mut response = response.map_err(|e| format!("injoignable ({e})"))?;
    let status = response.status().as_u16();
    if status != 200 {
        return Err(format!("réponse HTTP {status}"));
    }
    response
        .body_mut()
        .read_to_string()
        .map_err(|e| format!("réponse illisible ({e})"))
}

#[derive(Deserialize)]
struct FedResponse {
    #[serde(rename = "refRates")]
    ref_rates: Vec<FedRate>,
}

#[derive(Deserialize)]
struct FedRate {
    #[serde(rename = "effectiveDate")]
    date: String,
    /// Haut de la fourchette cible fixée par le FOMC (« 3,75-4,00 % » → 4,00).
    #[serde(rename = "targetRateTo")]
    target_to: Option<f64>,
    /// Bas de la fourchette ; avant le 16 décembre 2008, la cible unique (sans fourchette).
    #[serde(rename = "targetRateFrom")]
    target_from: Option<f64>,
}

/// Réponse de la Fed de New York : haut de la fourchette cible, un point par jour ouvré, trié.
pub fn parse_fed(body: &str) -> Result<Vec<Observation>, String> {
    let response: FedResponse =
        serde_json::from_str(body).map_err(|e| format!("réponse de la Fed illisible ({e})"))?;
    let mut observations: Vec<Observation> = response
        .ref_rates
        .into_iter()
        .filter_map(|rate| {
            NaiveDate::parse_from_str(&rate.date, "%Y-%m-%d").ok()?;
            Some(Observation {
                date: rate.date,
                value: rate.target_to.or(rate.target_from)?,
            })
        })
        .collect();
    observations.sort_by(|a, b| a.date.cmp(&b.date));
    observations.dedup_by(|a, b| a.date == b.date);
    if observations.is_empty() {
        return Err("aucun taux de la Fed reçu".into());
    }
    Ok(observations)
}

#[derive(Deserialize)]
struct BlsResponse {
    status: String,
    #[serde(default)]
    message: Vec<String>,
    #[serde(rename = "Results")]
    results: Option<BlsResults>,
}

#[derive(Deserialize)]
struct BlsResults {
    #[serde(default)]
    series: Vec<BlsSeries>,
}

#[derive(Deserialize)]
struct BlsSeries {
    #[serde(rename = "seriesID")]
    id: String,
    data: Vec<BlsPoint>,
}

#[derive(Deserialize)]
struct BlsPoint {
    year: String,
    /// « M01 » à « M12 » (« M13 » : moyenne annuelle, ignorée).
    period: String,
    /// Valeur, ou « - » quand le mois n'a pas été publié (octobre 2025 : budget fédéral voté
    /// en retard).
    value: String,
}

/// Mois d'un point du BLS, et sa valeur (None : moyenne annuelle ou valeur non publiée).
fn bls_month(point: &BlsPoint) -> Option<(NaiveDate, f64)> {
    let month: u32 = point.period.strip_prefix('M')?.parse().ok()?;
    let date = NaiveDate::from_ymd_opt(point.year.parse().ok()?, month, 1)?;
    let value: f64 = point.value.trim().parse().ok()?;
    value.is_finite().then_some((date, value))
}

/// Réponse du BLS : inflation sur 1 an (depuis l'indice) et chômage, depuis `start`.
pub fn parse_bls(
    body: &str,
    start: NaiveDate,
) -> Result<(Vec<Observation>, Vec<Observation>), String> {
    let response: BlsResponse =
        serde_json::from_str(body).map_err(|e| format!("réponse du BLS illisible ({e})"))?;
    if response.status != "REQUEST_SUCCEEDED" {
        // Ex. limite quotidienne atteinte : les anciennes données restent affichées.
        return Err(format!("BLS : {}", response.message.join(" ")));
    }
    let series = response.results.map(|r| r.series).unwrap_or_default();
    let months = |id: &str| -> Vec<(NaiveDate, f64)> {
        let mut points: Vec<(NaiveDate, f64)> = series
            .iter()
            .find(|s| s.id == id)
            .map(|s| s.data.iter().filter_map(bls_month).collect())
            .unwrap_or_default();
        points.sort_by_key(|(date, _)| *date);
        points
    };
    let first_month = NaiveDate::from_ymd_opt(start.year(), start.month(), 1).unwrap_or(start);
    let cpi = year_on_year(&months(BLS_CPI), first_month);
    let unemployment: Vec<Observation> = months(BLS_UNEMPLOYMENT)
        .into_iter()
        .filter(|(date, _)| *date >= first_month)
        .map(|(date, value)| Observation {
            date: date.format("%Y-%m").to_string(),
            value,
        })
        .collect();
    if cpi.is_empty() || unemployment.is_empty() {
        return Err("BLS : inflation ou chômage absents de la réponse".into());
    }
    Ok((cpi, unemployment))
}

/// Glissement annuel d'un indice mensuel, en % : (indice / indice un an plus tôt − 1) × 100.
/// Un mois sans indice un an plus tôt n'a pas de glissement (pas d'estimation).
fn year_on_year(index: &[(NaiveDate, f64)], from: NaiveDate) -> Vec<Observation> {
    index
        .iter()
        .filter(|(date, _)| *date >= from)
        .filter_map(|(date, value)| {
            let year_ago = NaiveDate::from_ymd_opt(date.year() - 1, date.month(), 1)?;
            let (_, base) = index.iter().find(|(d, _)| *d == year_ago)?;
            (*base > 0.0).then(|| Observation {
                date: date.format("%Y-%m").to_string(),
                value: (value / base - 1.0) * 100.0,
            })
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn day(s: &str) -> NaiveDate {
        NaiveDate::parse_from_str(s, "%Y-%m-%d").unwrap()
    }

    #[test]
    fn taux_de_la_fed_haut_de_fourchette() {
        let body = r#"{ "refRates": [
            { "effectiveDate": "2026-11-30", "type": "EFFR", "percentRate": 3.89, "targetRateFrom": 3.75, "targetRateTo": 4.00 },
            { "effectiveDate": "2026-11-27", "type": "EFFR", "percentRate": 3.88, "targetRateFrom": 3.75, "targetRateTo": 4.00 },
            { "effectiveDate": "2026-10-29", "type": "EFFR", "percentRate": 4.12, "targetRateFrom": 4.00, "targetRateTo": 4.25 },
            { "effectiveDate": "2026-10-28", "type": "EFFR", "percentRate": 4.12 }
        ] }"#;
        let rate = parse_fed(body).unwrap();
        assert_eq!(rate.len(), 3); // jour sans fourchette ignoré
        assert_eq!(rate[0].date, "2026-10-29");
        assert_eq!(rate[0].value, 4.25);
        assert_eq!(rate[2].value, 4.0);
        assert!(parse_fed(r#"{ "refRates": [] }"#).is_err());
        assert!(parse_fed("<html>").is_err());
    }

    #[test]
    fn inflation_et_chomage_du_bls() {
        let point = |year: &str, period: &str, value: &str| {
            format!(
                r#"{{ "year": "{year}", "period": "{period}", "value": "{value}", "footnotes": [{{}}] }}"#
            )
        };
        let cpi = [
            point("2026", "M10", "337.511"),
            point("2026", "M09", "336.940"),
            point("2025", "M10", "-"), // non publié
            point("2025", "M09", "324.800"),
            point("2025", "M08", "323.976"),
        ]
        .join(",");
        let unemployment = [
            point("2026", "M10", "4.1"),
            point("2026", "M09", "4.2"),
            point("2025", "M10", "-"),
            point("2025", "M09", "4.4"),
        ]
        .join(",");
        let body = format!(
            r#"{{ "status": "REQUEST_SUCCEEDED", "message": [], "Results": {{ "series": [
                {{ "seriesID": "CUUR0000SA0", "data": [{cpi}] }},
                {{ "seriesID": "LNS14000000", "data": [{unemployment}] }}
            ] }} }}"#
        );
        let (inflation, jobless) = parse_bls(&body, day("2025-09-15")).unwrap();
        // Septembre 2026 : 336,940 / 324,800 − 1. Octobre 2026 : pas d'indice d'octobre 2025.
        assert_eq!(inflation.len(), 1);
        assert_eq!(inflation[0].date, "2026-09");
        assert!((inflation[0].value - 3.7377).abs() < 1e-3);
        // Chômage depuis septembre 2025, octobre 2025 absent.
        let dates: Vec<&str> = jobless.iter().map(|o| o.date.as_str()).collect();
        assert_eq!(dates, ["2025-09", "2026-09", "2026-10"]);
        assert_eq!(jobless.last().unwrap().value, 4.1);
    }

    #[test]
    fn limite_du_bls_signalee() {
        let body = r#"{ "status": "REQUEST_NOT_PROCESSED", "message": ["daily threshold reached"], "Results": {} }"#;
        let err = parse_bls(body, day("2025-01-01")).unwrap_err();
        assert!(err.contains("daily threshold"));
    }

    /// Téléchargement réel (réseau) : `cargo test -- --ignored`.
    #[test]
    #[ignore]
    fn telecharge_les_donnees_americaines() {
        let agent = crate::ecb::new_agent();
        let start = Local::now().date_naive() - chrono::Days::new(5 * 365);
        for download in downloads() {
            let (received, _) = fetch(&agent, &download, start).unwrap().unwrap();
            for (id, observations) in received {
                let last = observations.last().unwrap();
                println!(
                    "{id} : {} observations, dernière {} = {}",
                    observations.len(),
                    last.date,
                    last.value
                );
                assert!(observations.len() > 40, "{id} : historique trop court");
                assert!((-5.0..20.0).contains(&last.value), "{id} : valeur suspecte");
            }
        }
    }

    #[test]
    fn historique_long_par_blocs_de_10_ans() {
        let blocks = bls_blocks(2026);
        assert_eq!(blocks, [(2000, 2008), (2009, 2017), (2018, 2026)]);
        // Avec l'année de base, jamais plus de 10 ans par requête.
        assert!(blocks.iter().all(|(first, last)| last - (first - 1) < 10));
        // Avant décembre 2008 : une cible unique, sans fourchette.
        let body = r#"{ "refRates": [
            { "effectiveDate": "2008-12-16", "targetRateFrom": 0.00, "targetRateTo": 0.25 },
            { "effectiveDate": "2008-12-15", "targetRateFrom": 1.00 }
        ] }"#;
        let rate = parse_fed(body).unwrap();
        assert_eq!((rate[0].value, rate[1].value), (1.0, 0.25));
    }

    #[test]
    fn series_et_requetes() {
        assert_eq!(series_info("us_cpi").unwrap().frequency, Frequency::Monthly);
        assert!(series_info("us_policy_rate").unwrap().step);
        assert!(series_info("hicp").is_none());
        let plan = downloads();
        assert_eq!(plan.len(), 2);
        assert_eq!(plan[1].series.len(), 2);
    }
}
