// Écran « Dette publique » (v2.2) : zone euro et 8 pays, par trimestre.
//
// Eurostat (5 requêtes) : dette, solde public et intérêts des administrations publiques, PIB en
// euros courants. Tout est ramené à 4 trimestres, ce qui efface les saisons :
//   taux payé  = intérêts des 4 derniers trimestres / dette un an plus tôt
//   croissance = PIB en valeur (inflation comprise) des 4 derniers trimestres, sur un an
// La dette de l'année suit alors : dette × (1 + taux) / (1 + croissance) − solde primaire.
// Le simulateur (src/debt.ts) prolonge cette relation.
//
// BCE (3 requêtes) : taux moyen des nouveaux emprunts à plus d'un an (12 derniers mois) et durée
// moyenne de la dette. Pas de réponse : les dernières valeurs connues, écrites ici.
//
// Contrôles du 24/12/2026 : dette calculée à 0,1 point près de celle publiée (Grèce : 0,9) ; taux
// payé par la France 2,13 %, contre 2,15 % mesurés par la BCE sur ses titres.

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

use crate::data::{parse_period, Observation};
use crate::{ecb, eurostat};

/// (code de Glaux, code d'Eurostat, code de la BCE).
const AREAS: [(&str, &str, &str); 9] = [
    ("EA", "EA21", "I10"),
    ("DE", "DE", "DE"),
    ("FR", "FR", "FR"),
    ("IT", "IT", "IT"),
    ("ES", "ES", "ES"),
    ("EL", "EL", "GR"),
    ("PT", "PT", "PT"),
    ("BE", "BE", "BE"),
    ("NL", "NL", "NL"),
];

/// Taux des nouveaux emprunts (novembre 2026) et durée moyenne (fin 2025), si la BCE ne répond
/// pas. Allemagne : durée des titres seulement, celle de toute la dette n'est pas publiée.
const KNOWN: [(&str, f64, f64); 9] = [
    ("EA", 3.29, 8.95),
    ("DE", 3.01, 8.19),
    ("FR", 3.64, 8.5),
    ("IT", 3.22, 8.0),
    ("ES", 3.28, 8.09),
    ("EL", 3.63, 18.37),
    ("PT", 3.27, 6.7),
    ("BE", 3.77, 10.8),
    ("NL", 3.13, 9.4),
];
const KNOWN_MONTH: &str = "2026-11";

const START: &str = "2001-Q1";
const QUERIES: [(&str, &str); 5] = [
    ("debt", "gov_10q_ggdebt?unit=PC_GDP&sector=S13&na_item=GD"),
    ("stock", "gov_10q_ggdebt?unit=MIO_EUR&sector=S13&na_item=GD"),
    (
        "balance",
        "gov_10q_ggnfa?unit=MIO_EUR&sector=S13&na_item=B9&s_adj=NSA",
    ),
    (
        "interest",
        "gov_10q_ggnfa?unit=MIO_EUR&sector=S13&na_item=D41PAY&s_adj=NSA",
    ),
    ("gdp", "namq_10_gdp?unit=CP_MEUR&s_adj=NSA&na_item=B1GQ"),
];

const GFS: &str = "https://data-api.ecb.europa.eu/service/data/GFS";
const ISSUANCE: &str = "W0.S13.S1.N.LI.LX.F3.L._Z.RT._T.F.V.A12._T";
const MATURITY: &str = "W0.S13.S1.C.L._Z.GD.TT._Z.YR._T.F.V.A1._T";
const MATURITY_SECURITIES: &str = "W0.S13.S1.N.L.LE.F3.TT._Z.YR._T.F.V.A1._T";

/// Un trimestre. Dette, solde et intérêts : en % du PIB ; taux et croissance : en %.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Quarter {
    pub period: String,
    pub debt: f64,
    pub balance: f64,
    pub interest: f64,
    pub rate: f64,
    pub growth: f64,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Area {
    pub code: String,
    pub quarters: Vec<Quarter>,
    /// Croissance moyenne du PIB en valeur sur 10 ans, en % par an.
    pub growth10: Option<f64>,
    /// Taux moyen des emprunts à plus d'un an des 12 derniers mois, et le dernier de ces mois.
    pub issuance: f64,
    pub issuance_month: String,
    /// Durée moyenne de la dette, en années.
    pub maturity: f64,
}

type Series = BTreeMap<i32, f64>;

/// Rang d'un trimestre : « 2026-Q2 » → 2026 × 4 + 1.
fn rank(period: &str) -> Option<i32> {
    let (year, quarter) = period.split_once("-Q")?;
    parse_period(period)?;
    Some(year.parse::<i32>().ok()? * 4 + quarter.parse::<i32>().ok()? - 1)
}

/// Somme des 4 trimestres terminés en `q` ; None s'il en manque un.
fn year_sum(series: &Series, q: i32) -> Option<f64> {
    (q - 3..=q).map(|k| series.get(&k).copied()).sum()
}

pub fn fetch(agent: &ureq::Agent) -> Result<Vec<Area>, String> {
    let geos: String = AREAS
        .iter()
        .map(|(_, geo, _)| format!("&geo={geo}"))
        .collect();
    let mut data: BTreeMap<(&str, String), Series> = BTreeMap::new();
    for (name, query) in QUERIES {
        let query = format!("{query}{geos}&sinceTimePeriod={START}");
        for (geo, points) in eurostat::fetch_by(agent, &query, "geo")? {
            data.insert((name, geo), by_rank(&points));
        }
    }
    let terms = terms(agent);
    let mut areas = Vec::new();
    for (code, geo, _) in AREAS {
        let series = |name: &str| {
            QUERIES
                .iter()
                .find(|(known, _)| *known == name)
                .and_then(|(known, _)| data.get(&(*known, geo.to_string())))
                .cloned()
                .unwrap_or_default()
        };
        let gdp = series("gdp");
        let quarters = quarters(
            &series("debt"),
            &series("stock"),
            &series("balance"),
            &series("interest"),
            &gdp,
        );
        if quarters.is_empty() {
            return Err(format!("Dette publique : {code} absent de la réponse"));
        }
        let (issuance, issuance_month, maturity) = terms[code].clone();
        areas.push(Area {
            code: code.into(),
            growth10: average_growth(&gdp, &quarters),
            quarters,
            issuance,
            issuance_month,
            maturity,
        });
    }
    Ok(areas)
}

fn by_rank(points: &[Observation]) -> Series {
    points
        .iter()
        .filter_map(|o| Some((rank(&o.date)?, o.value)))
        .collect()
}

/// `debt` : dette publiée, en % du PIB ; les autres séries : en millions d'euros.
fn quarters(
    debt: &Series,
    stock: &Series,
    balance: &Series,
    interest: &Series,
    gdp: &Series,
) -> Vec<Quarter> {
    debt.iter()
        .filter_map(|(&q, &debt)| {
            let (gdp_now, gdp_before) = (year_sum(gdp, q)?, year_sum(gdp, q - 4)?);
            let interest = year_sum(interest, q)?;
            Some(Quarter {
                period: format!("{}-Q{}", q.div_euclid(4), q.rem_euclid(4) + 1),
                debt,
                balance: year_sum(balance, q)? / gdp_now * 100.0,
                interest: interest / gdp_now * 100.0,
                rate: interest / stock.get(&(q - 4))? * 100.0,
                growth: (gdp_now / gdp_before - 1.0) * 100.0,
            })
        })
        .collect()
}

fn average_growth(gdp: &Series, quarters: &[Quarter]) -> Option<f64> {
    let last = rank(&quarters.last()?.period)?;
    let ratio = year_sum(gdp, last)? / year_sum(gdp, last - 40)?;
    Some((ratio.powf(0.1) - 1.0) * 100.0)
}

/// Par pays : taux des nouveaux emprunts, son mois, durée moyenne de la dette.
fn terms(agent: &ureq::Agent) -> BTreeMap<&'static str, (f64, String, f64)> {
    let mut terms: BTreeMap<_, _> = KNOWN
        .iter()
        .map(|(code, rate, years)| (*code, (*rate, KNOWN_MONTH.to_string(), *years)))
        .collect();
    let all = AREAS.map(|(_, _, code)| code).join("+");
    let latest = |frequency: &str, areas: &str, rest: &str| {
        let url = format!(
            "{GFS}/{frequency}.N.{areas}.{rest}?format=csvdata&detail=dataonly&lastNObservations=1"
        );
        let body = ecb::get_csv(agent, &url)?.unwrap_or_default();
        latest_by_area(&body)
    };
    let or_log = |result: Result<BTreeMap<&'static str, Observation>, String>| {
        result.unwrap_or_else(|e| {
            eprintln!("Dette publique, valeurs intégrées gardées : {e}");
            BTreeMap::new()
        })
    };
    // Un taux entre −1 et 25 %, une durée entre 1 et 40 ans : au-delà, le format a changé.
    for (code, o) in or_log(latest("M", &all, ISSUANCE)) {
        if (-1.0..25.0).contains(&o.value) {
            let known = terms.entry(code).or_default();
            (known.0, known.1) = (o.value, o.date);
        }
    }
    let mut maturities = or_log(latest("A", &all, MATURITY));
    if let Some(germany) = or_log(latest("M", "DE", MATURITY_SECURITIES)).remove("DE") {
        maturities.entry("DE").or_insert(germany);
    }
    for (code, o) in maturities {
        if (1.0..40.0).contains(&o.value) {
            terms.entry(code).or_default().2 = o.value;
        }
    }
    terms
}

/// Dernière valeur de chaque pays ; le pays est le 4e morceau de la clé « GFS.M.N.FR.… ».
fn latest_by_area(body: &str) -> Result<BTreeMap<&'static str, Observation>, String> {
    if body.is_empty() {
        return Err("réponse vide de la BCE".into());
    }
    let series = ecb::parse_csv_by_key(body)?;
    Ok(series
        .into_iter()
        .filter_map(|(key, mut points)| {
            let geo = key.split('.').nth(3)?;
            let (code, _, _) = AREAS.iter().find(|(_, _, ecb)| *ecb == geo)?;
            Some((*code, points.pop()?))
        })
        .collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn series(first: &str, values: &[f64]) -> Series {
        let start = rank(first).unwrap();
        (start..).zip(values.iter().copied()).collect()
    }

    #[test]
    fn rang_des_trimestres_et_somme_sur_un_an() {
        assert_eq!(rank("2026-Q2"), Some(2026 * 4 + 1));
        assert_eq!(rank("2026-Q5"), None);
        assert_eq!(rank("2026-06"), None);
        let gdp = series("2025-Q1", &[1.0, 2.0, 3.0, 4.0, 5.0]);
        assert_eq!(year_sum(&gdp, 2025 * 4 + 3), Some(10.0));
        assert_eq!(year_sum(&gdp, 2025 * 4 + 4), Some(14.0));
        assert_eq!(year_sum(&gdp, 2025 * 4 + 2), None);
    }

    #[test]
    fn taux_croissance_et_solde_sur_quatre_trimestres() {
        // PIB : 100 par trimestre, puis 103 ; dette de 440 un an plus tôt.
        let gdp = series(
            "2024-Q3",
            &[100.0, 100.0, 100.0, 100.0, 103.0, 103.0, 103.0, 103.0],
        );
        let quarters = quarters(
            &series("2025-Q2", &[110.0, 111.0, 112.0, 113.0, 114.0]),
            &series("2025-Q2", &[440.0, 445.0, 450.0, 455.0, 460.0]),
            &series("2025-Q3", &[-5.0, -5.0, -5.0, -5.6]),
            &series("2025-Q3", &[2.0, 2.0, 2.0, 2.8]),
            &gdp,
        );
        assert_eq!(quarters.len(), 1);
        let last = &quarters[0];
        assert_eq!((last.period.as_str(), last.debt), ("2026-Q2", 114.0));
        assert!((last.rate - 2.0).abs() < 1e-9); // 8,8 / 440
        assert!((last.growth - 3.0).abs() < 1e-9);
        assert!((last.balance + 5.0).abs() < 1e-9); // −20,6 / 412
        assert!((last.interest - 8.8 / 4.12).abs() < 1e-9);
    }

    #[test]
    fn derniere_valeur_de_la_bce_par_pays() {
        let csv = "KEY,FREQ,REF_AREA,TIME_PERIOD,OBS_VALUE\n\
            GFS.M.N.GR.W0.S13,M,GR,2026-10,3.60\n\
            GFS.M.N.GR.W0.S13,M,GR,2026-11,3.63\n\
            GFS.M.N.I10.W0.S13,M,I10,2026-11,3.29\n\
            GFS.M.N.AT.W0.S13,M,AT,2026-11,3.1\n\
            GFS.M.N.DE.W0.S13,M,DE,2025,\n";
        let latest = latest_by_area(csv).unwrap();
        assert_eq!(latest.len(), 2); // ni l'Autriche, ni l'Allemagne sans chiffre
        assert_eq!(latest["EL"].date, "2026-11");
        assert_eq!(latest["EA"].value, 3.29);
        assert!(latest_by_area("").is_err());
    }

    #[test]
    fn valeurs_integrees_pour_chaque_pays() {
        for ((code, _, _), (known, rate, years)) in AREAS.iter().zip(KNOWN) {
            assert_eq!(*code, known);
            assert!(rate > 0.0 && years > 1.0);
        }
    }

    /// Test réel (nécessite Internet) : cargo test -- --ignored --nocapture
    #[test]
    #[ignore]
    fn telecharge_la_dette_publique() {
        let areas = fetch(&ecb::new_agent()).unwrap();
        for area in &areas {
            let last = area.quarters.last().unwrap();
            println!(
                "OK   {} {} : dette {:.1} %, solde {:.1}, taux payé {:.2}, croissance {:.2} (10 ans {:.2}), emprunts {:.2} % ({}), durée {:.1} ans",
                area.code,
                last.period,
                last.debt,
                last.balance,
                last.rate,
                last.growth,
                area.growth10.unwrap_or(f64::NAN),
                area.issuance,
                area.issuance_month,
                area.maturity
            );
            assert!(area.quarters.len() > 80);
        }
        assert_eq!(areas.len(), AREAS.len());
    }
}
