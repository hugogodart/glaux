// Composantes de l'inflation de la zone euro (v2.0) : indices de prix mensuels et poids annuels de
// l'énergie, des services, de l'alimentation et des biens (Eurostat). L'interface en tire la
// décomposition de l'inflation et le simulateur (src/inflation.ts, qui explique le calcul).

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

use crate::data::Observation;
use crate::eurostat;

/// Nom dans l'interface, code d'Eurostat.
const COMPONENTS: [(&str, &str); 5] = [
    ("energy", "NRG"),
    ("services", "SERV"),
    ("food", "FOOD"),
    ("goods", "IGD_NNRG"),
    ("total", "TOTAL"),
];

/// Deux ans avant le premier mois montré : le calcul remonte à deux mois de décembre.
const START_YEAR: &str = "2014";

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Components {
    /// Indices (2025 = 100), par composante, puis « total ».
    pub indices: BTreeMap<String, Vec<Observation>>,
    /// Poids (total : 1 000), par composante ; dates : années.
    pub weights: BTreeMap<String, Vec<Observation>>,
}

pub fn fetch(agent: &ureq::Agent) -> Result<Components, String> {
    let codes: String = COMPONENTS
        .iter()
        .map(|(_, code)| format!("&coicop18={code}"))
        .collect();
    let load = |query: String| eurostat::fetch_by(agent, &query, "coicop18").and_then(arrange);
    Ok(Components {
        indices: load(format!(
            "prc_hicp_minr?geo=EA&unit=I25&sinceTimePeriod={START_YEAR}-12{codes}"
        ))?,
        weights: load(format!(
            "prc_hicp_iw?geo=EA&statinfo=IW&sinceTimePeriod={START_YEAR}{codes}"
        ))?,
    })
}

/// Toutes les composantes doivent être là : il en manque une, la somme serait fausse.
fn arrange(
    mut series: Vec<(String, Vec<Observation>)>,
) -> Result<BTreeMap<String, Vec<Observation>>, String> {
    COMPONENTS
        .iter()
        .map(|(name, code)| {
            let points = series
                .iter_mut()
                .find(|(c, points)| c == code && !points.is_empty())
                .map(|(_, points)| std::mem::take(points))
                .ok_or_else(|| format!("composante absente : {code}"))?;
            Ok((name.to_string(), points))
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn une_composante_manquante_est_refusee() {
        let point = |value| {
            vec![Observation {
                date: "2026".into(),
                value,
            }]
        };
        let mut series: Vec<_> = COMPONENTS
            .iter()
            .map(|(_, code)| (code.to_string(), point(90.26)))
            .collect();
        assert_eq!(arrange(series.clone()).unwrap()["energy"][0].value, 90.26);
        series.remove(3);
        assert!(arrange(series).unwrap_err().contains("IGD_NNRG"));
    }

    /// Test réel (nécessite Internet) : cargo test -- --ignored --nocapture
    #[test]
    #[ignore]
    fn telecharge_les_composantes() {
        let components = fetch(&crate::ecb::new_agent()).unwrap();
        for (name, points) in &components.indices {
            let last = points.last().unwrap();
            println!("OK   {name:<10} {} = {}", last.date, last.value);
        }
        let sum: f64 = ["energy", "services", "food", "goods"]
            .iter()
            .map(|name| components.weights[*name].last().unwrap().value)
            .sum();
        assert!((sum - 1000.0).abs() < 0.1, "poids : {sum}");
    }
}
