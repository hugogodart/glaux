// Carte d'Europe (v2.0) : 5 indicateurs d'Eurostat pour les 27 pays de l'Union, sur 10 ans, montrés
// en attendant les 25 ans de timeline.rs. Le solde public n'est qu'ici : depuis 2001.
// À part du cache principal : ces 135 séries ne servent qu'à cette carte. Cinq requêtes, moins
// d'une seconde chacune, une fois par jour au plus et seulement si la carte est ouverte.

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

use crate::data::Observation;
use crate::eurostat;

/// Codes d'Eurostat (Grèce : « EL »).
const EU: [&str; 27] = [
    "BE", "BG", "CZ", "DK", "DE", "EE", "IE", "EL", "ES", "FR", "HR", "IT", "CY", "LV", "LT", "LU",
    "HU", "MT", "NL", "AT", "PL", "PT", "RO", "SI", "SK", "FI", "SE",
];

/// Indicateur, jeu et filtres, début (trimestre ou mois).
pub type Indicator = (&'static str, &'static str, &'static str);

const INDICATORS: [Indicator; 5] = [
    ("hicp", "prc_hicp_minr?unit=RCH_A&coicop18=TOTAL", "2016-01"),
    (
        "unemployment",
        "une_rt_m?s_adj=SA&age=TOTAL&unit=PC_ACT&sex=T",
        "2016-01",
    ),
    (
        "gdp_yoy",
        "namq_10_gdp?unit=CLV_PCH_SM&s_adj=SCA&na_item=B1GQ",
        "2016-Q1",
    ),
    (
        "debt",
        "gov_10q_ggdebt?unit=PC_GDP&sector=S13&na_item=GD",
        "2016-Q1",
    ),
    // Solde public corrigé des variations saisonnières.
    (
        "deficit",
        "gov_10q_ggnfa?unit=PC_GDP&sector=S13&na_item=B9&s_adj=SCA",
        "2001-Q1",
    ),
];

/// Pays présents au minimum : en dessous, la réponse est jugée incomplète.
const MIN_COUNTRIES: usize = 20;

/// Indicateur → pays → observations.
pub type Europe = BTreeMap<String, BTreeMap<String, Vec<Point>>>;

/// (période, valeur) : deux fois plus court que `Observation` dans un fichier de 135 séries.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Point(pub String, pub f64);

pub fn fetch(agent: &ureq::Agent, known: Option<&Europe>) -> Result<Europe, String> {
    fetch_all(agent, &INDICATORS, known)
}

/// Télécharge des indicateurs pour les 27 pays ; un échec garde les anciennes données de
/// l'indicateur (`known`).
pub fn fetch_all(
    agent: &ureq::Agent,
    indicators: &[Indicator],
    known: Option<&Europe>,
) -> Result<Europe, String> {
    let geos: String = EU.iter().map(|code| format!("&geo={code}")).collect();
    let mut europe = Europe::new();
    let mut failure = None;
    for &(id, query, start) in indicators {
        let query = format!("{query}{geos}&sinceTimePeriod={start}");
        match eurostat::fetch_by(agent, &query, "geo").and_then(arrange) {
            Ok(countries) => {
                europe.insert(id.into(), countries);
            }
            Err(e) => {
                if let Some(old) = known.and_then(|k| k.get(id)) {
                    europe.insert(id.into(), old.clone());
                }
                failure = Some(format!("{id} : {e}"));
            }
        }
    }
    match failure {
        Some(e) if europe.is_empty() => Err(e),
        Some(e) => {
            eprintln!("Pays de l'Union : données incomplètes ({e})");
            Ok(europe)
        }
        None => Ok(europe),
    }
}

fn arrange(
    series: Vec<(String, Vec<Observation>)>,
) -> Result<BTreeMap<String, Vec<Point>>, String> {
    let countries: BTreeMap<String, Vec<Point>> = series
        .into_iter()
        .filter(|(code, points)| EU.contains(&code.as_str()) && !points.is_empty())
        .map(|(code, points)| {
            let points = points.into_iter().map(|o| Point(o.date, o.value));
            (code, points.collect())
        })
        .collect();
    if countries.len() < MIN_COUNTRIES {
        return Err(format!("{} pays seulement", countries.len()));
    }
    Ok(countries)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pays_de_l_union_seulement_et_reponse_incomplete_refusee() {
        let one = |code: &str| {
            let point = Observation {
                date: "2026-11".into(),
                value: 3.1,
            };
            (code.to_string(), vec![point])
        };
        let mut series: Vec<_> = EU.iter().map(|code| one(code)).collect();
        series.push(one("CH"));
        series[0].1.clear();
        let countries = arrange(series).unwrap();
        assert_eq!(countries.len(), 26);
        assert!(!countries.contains_key("CH") && !countries.contains_key("BE"));
        assert_eq!(countries["EL"][0], Point("2026-11".into(), 3.1));
        assert!(arrange(vec![one("FR")]).is_err());
    }

    /// Test réel (nécessite Internet) : cargo test -- --ignored --nocapture
    #[test]
    #[ignore]
    fn telecharge_la_carte_d_europe() {
        let europe = fetch(&crate::ecb::new_agent(), None).unwrap();
        for (id, _, _) in INDICATORS {
            println!("OK   {id:<14} {} pays", europe[id].len());
            assert!(europe[id].len() >= 26, "{id}");
        }
    }
}
