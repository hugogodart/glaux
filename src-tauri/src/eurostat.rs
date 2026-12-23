// Données d'Eurostat (v0.9) : prix, emploi, PIB, activité et enquêtes, pour la zone euro et les
// 8 pays de `COUNTRIES`. API publique, gratuite, sans clé ni compte :
// https://ec.europa.eu/eurostat/web/user-guides/data-browser/api-data-access/api-introduction
//
// - inflation, chômage et PIB : produits par Eurostat. Jusqu'à la v0.8, Glaux les lisait sur le
//   portail de la BCE, qui les recopie : même valeur, mais plus lent et parfois injoignable ;
// - climat économique (ESI) et confiance des ménages : enquêtes mensuelles de la Commission
//   européenne (DG ECFIN), publiées à la fin du mois même, avant toutes les autres statistiques ;
// - production industrielle et ventes au détail en volume, sur 1 an, corrigées des jours ouvrés ;
// - inflation de l'énergie, de l'alimentation (alcool et tabac compris) et des biens industriels
//   hors énergie, sur 1 an : avec les services, les 4 composantes de l'inflation.
//
// Une requête par indicateur : la zone euro et les 8 pays arrivent ensemble. Ces séries passent
// par le même cache que celles de la BCE.

use chrono::{Datelike, NaiveDate};
use serde_json::Value;

use crate::data::{parse_period, Frequency, Observation};
use crate::ecb::{by_country, Download, Received, SeriesInfo, COUNTRIES};

const API_BASE: &str = "https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data";

/// Un indicateur d'Eurostat, disponible pour la zone euro et par pays.
pub struct EurostatDef {
    /// Ligne du panneau et série de la zone euro (ex. « esi »).
    pub base: &'static str,
    /// Identifiant de chaque pays, dans l'ordre de `COUNTRIES` (ex. « esi_fr »).
    pub ids: [&'static str; 8],
    pub dataset: &'static str,
    /// Filtres de l'API : chacun ne garde qu'une valeur de sa dimension.
    pub filter: &'static str,
    /// Code de la zone euro : « EA » (composition de chaque époque) pour les prix, « EA21 »
    /// (les 21 pays actuels sur tout l'historique) ailleurs. À changer si un pays rejoint l'euro.
    pub euro: &'static str,
    pub frequency: Frequency,
}

/// Indicateurs suivis, dans l'ordre des requêtes.
pub const EUROSTAT: [EurostatDef; 13] = [
    // Inflation IPCH, glissement annuel.
    EurostatDef {
        base: "hicp",
        ids: by_country!("hicp"),
        dataset: "prc_hicp_minr",
        filter: "unit=RCH_A&coicop18=TOTAL",
        euro: "EA",
        frequency: Frequency::Monthly,
    },
    // Inflation sous-jacente : hors énergie, alimentation, alcool et tabac.
    EurostatDef {
        base: "core_inflation",
        ids: by_country!("core_inflation"),
        dataset: "prc_hicp_minr",
        filter: "unit=RCH_A&coicop18=TOT_X_NRG_FOOD",
        euro: "EA",
        frequency: Frequency::Monthly,
    },
    // Inflation des services.
    EurostatDef {
        base: "services_inflation",
        ids: by_country!("services_inflation"),
        dataset: "prc_hicp_minr",
        filter: "unit=RCH_A&coicop18=SERV",
        euro: "EA",
        frequency: Frequency::Monthly,
    },
    // Taux de chômage, 15-74 ans, CVS, en % de la population active.
    EurostatDef {
        base: "unemployment",
        ids: by_country!("unemployment"),
        dataset: "une_rt_m",
        filter: "s_adj=SA&age=TOTAL&unit=PC_ACT&sex=T",
        euro: "EA21",
        frequency: Frequency::Monthly,
    },
    // PIB en volume (prix chaînés), CVS-CJO : croissance sur 1 trimestre, puis sur 1 an.
    EurostatDef {
        base: "gdp_qoq",
        ids: by_country!("gdp_qoq"),
        dataset: "namq_10_gdp",
        filter: "unit=CLV_PCH_PRE&s_adj=SCA&na_item=B1GQ",
        euro: "EA21",
        frequency: Frequency::Quarterly,
    },
    EurostatDef {
        base: "gdp_yoy",
        ids: by_country!("gdp_yoy"),
        dataset: "namq_10_gdp",
        filter: "unit=CLV_PCH_SM&s_adj=SCA&na_item=B1GQ",
        euro: "EA21",
        frequency: Frequency::Quarterly,
    },
    // Énergie : la composante la plus volatile (pétrole, gaz, électricité).
    EurostatDef {
        base: "energy_inflation",
        ids: by_country!("energy_inflation"),
        dataset: "prc_hicp_minr",
        filter: "unit=RCH_A&coicop18=NRG",
        euro: "EA",
        frequency: Frequency::Monthly,
    },
    // Alimentation, alcool et tabac compris (définition de la BCE).
    EurostatDef {
        base: "food_inflation",
        ids: by_country!("food_inflation"),
        dataset: "prc_hicp_minr",
        filter: "unit=RCH_A&coicop18=FOOD",
        euro: "EA",
        frequency: Frequency::Monthly,
    },
    // Biens industriels hors énergie : voitures, vêtements, meubles, électronique…
    EurostatDef {
        base: "goods_inflation",
        ids: by_country!("goods_inflation"),
        dataset: "prc_hicp_minr",
        filter: "unit=RCH_A&coicop18=IGD_NNRG",
        euro: "EA",
        frequency: Frequency::Monthly,
    },
    // Indicateur de climat économique (ESI), CVS ; moyenne de longue période = 100.
    EurostatDef {
        base: "esi",
        ids: by_country!("esi"),
        dataset: "ei_bssi_m_r2",
        filter: "indic=BS-ESI-I&s_adj=SA",
        euro: "EA21",
        frequency: Frequency::Monthly,
    },
    // Confiance des ménages, CVS : solde d'opinions, presque toujours négatif.
    EurostatDef {
        base: "consumer_confidence",
        ids: by_country!("consumer_confidence"),
        dataset: "ei_bssi_m_r2",
        filter: "indic=BS-CSMCI-BAL&s_adj=SA",
        euro: "EA21",
        frequency: Frequency::Monthly,
    },
    // Production industrielle hors construction, sur 1 an, corrigée des jours ouvrés.
    EurostatDef {
        base: "industry",
        ids: by_country!("industry"),
        dataset: "sts_inpr_m",
        filter: "indic_bt=PRD&nace_r2=B-D&s_adj=CA&unit=PCH_SM",
        euro: "EA21",
        frequency: Frequency::Monthly,
    },
    // Ventes au détail en volume (hors automobile), sur 1 an, corrigées des jours ouvrés.
    EurostatDef {
        base: "retail",
        ids: by_country!("retail"),
        dataset: "sts_trtu_m",
        filter: "indic_bt=VOL_SLS&nace_r2=G47&s_adj=CA&unit=PCH_SM",
        euro: "EA21",
        frequency: Frequency::Monthly,
    },
];

impl EurostatDef {
    /// Zone euro puis pays : (identifiant, code d'Eurostat).
    fn series(&self) -> impl Iterator<Item = (&'static str, String)> + '_ {
        std::iter::once((self.base, self.euro.to_string())).chain(
            self.ids
                .iter()
                .zip(COUNTRIES)
                .map(|(id, country)| (*id, geo_code(country))),
        )
    }

    /// Origine enregistrée dans le cache et la feuille « Sources » de l'export Excel :
    /// jeu de données et filtres, à recopier dans l'API pour vérifier.
    fn key(&self, geo: &str) -> String {
        format!("Eurostat {}?{}&geo={geo}", self.dataset, self.filter)
    }
}

/// Code d'un pays chez Eurostat : celui de la BCE en majuscules, sauf la Grèce (« EL »).
fn geo_code(country: &str) -> String {
    match country {
        "gr" => "EL".to_string(),
        _ => country.to_uppercase(),
    }
}

/// Toutes les séries d'Eurostat : zone euro puis pays, indicateur par indicateur.
pub fn ids() -> impl Iterator<Item = &'static str> {
    EUROSTAT
        .iter()
        .flat_map(|def| std::iter::once(def.base).chain(def.ids))
}

/// Début de la période demandée, au format de la fréquence : « 2021-11 » ou « 2021-Q4 »
/// (« 2021-11 » exclurait le trimestre commencé en octobre).
fn since(start: NaiveDate, frequency: Frequency) -> String {
    match frequency {
        Frequency::Quarterly => format!("{}-Q{}", start.year(), start.month0() / 3 + 1),
        _ => start.format("%Y-%m").to_string(),
    }
}

/// Clé, fréquence et forme d'une série d'Eurostat (None : pas une série de ce module).
pub fn series_info(id: &str) -> Option<SeriesInfo> {
    EUROSTAT.iter().find_map(|def| {
        let (_, geo) = def.series().find(|(series, _)| *series == id)?;
        Some(SeriesInfo {
            key: def.key(&geo),
            frequency: def.frequency,
            step: false,
        })
    })
}

/// Requêtes d'une actualisation : une par indicateur, nommée comme sa ligne.
pub fn downloads() -> Vec<Download> {
    EUROSTAT
        .iter()
        .map(|def| Download {
            name: def.base,
            series: def.series().map(|(id, geo)| (id, def.key(&geo))).collect(),
        })
        .collect()
}

/// Une demande libre (carte d'Europe, décomposition de l'inflation) : `query` donne le jeu et ses
/// filtres, `by` la dimension à plusieurs valeurs.
pub fn fetch_by(
    agent: &ureq::Agent,
    query: &str,
    by: &str,
) -> Result<Vec<(String, Vec<Observation>)>, String> {
    let (dataset, filter) = query.split_once('?').ok_or("requête invalide")?;
    get(agent, &format!("{API_BASE}/{dataset}?format=JSON&{filter}"))
        .and_then(|body| parse_json_stat_by(&body, by))
}

/// Exécute une requête d'Eurostat depuis `start` ; None si `download` n'en est pas une.
pub fn fetch(
    agent: &ureq::Agent,
    download: &Download,
    start: NaiveDate,
) -> Option<Result<Received, String>> {
    let def = EUROSTAT.iter().find(|def| def.base == download.name)?;
    let geos: String = def.series().map(|(_, geo)| format!("&geo={geo}")).collect();
    let url = format!(
        "{API_BASE}/{}?format=JSON&{}{geos}&sinceTimePeriod={}",
        def.dataset,
        def.filter,
        since(start, def.frequency)
    );
    Some(get(agent, &url).and_then(|body| received(def, &body)))
}

fn get(agent: &ureq::Agent, url: &str) -> Result<String, String> {
    let mut response = agent
        .get(url)
        .call()
        .map_err(|e| format!("Eurostat injoignable ({e})"))?;
    match response.status().as_u16() {
        200 => response
            .body_mut()
            .read_to_string()
            .map_err(|e| format!("réponse d'Eurostat interrompue ({e})")),
        code => Err(format!("Eurostat a répondu avec le code HTTP {code}")),
    }
}

/// Séries d'une réponse, rangées par identifiant. Un pays absent est ignoré (affiché « — ») ;
/// la zone euro absente est signalée.
fn received(def: &EurostatDef, body: &str) -> Result<Received, String> {
    let mut by_geo = parse_json_stat(body)?;
    let mut found = Vec::new();
    for (id, geo) in def.series() {
        let observations = by_geo
            .iter_mut()
            .find(|(code, _)| *code == geo)
            .map(|(_, o)| std::mem::take(o))
            .unwrap_or_default();
        if !observations.is_empty() {
            found.push((id, observations));
        }
    }
    if found.is_empty() {
        return Err("aucune donnée reçue d'Eurostat".into());
    }
    let missing = match found.iter().any(|(id, _)| *id == def.base) {
        true => Vec::new(),
        false => vec![def.base],
    };
    Ok((found, missing))
}

/// Codes d'une dimension, dans l'ordre de leur rang (« index » : objet code → rang, ou liste).
fn dimension_codes(root: &Value, name: &str) -> Option<Vec<String>> {
    let index = &root["dimension"][name]["category"]["index"];
    if let Some(list) = index.as_array() {
        return list
            .iter()
            .map(|code| Some(code.as_str()?.to_string()))
            .collect();
    }
    let mut codes: Vec<(u64, String)> = index
        .as_object()?
        .iter()
        .map(|(code, rank)| Some((rank.as_u64()?, code.clone())))
        .collect::<Option<_>>()?;
    codes.sort();
    Some(codes.into_iter().map(|(_, code)| code).collect())
}

/// « 2026 » : jeux annuels (poids de l'inflation).
fn is_year(time: &str) -> bool {
    time.len() == 4 && time.bytes().all(|b| b.is_ascii_digit())
}

/// Lit une réponse JSON-stat 2.0 : observations de chaque zone (dimension « geo »), triées par
/// date. Les valeurs sont numérotées ligne par ligne (dernière dimension la plus rapide) et les
/// absentes sont omises. Toute dimension autre que « geo » et « time » doit n'avoir qu'une valeur :
/// sinon la réponse mélangerait plusieurs indicateurs, et on la refuse.
fn parse_json_stat(body: &str) -> Result<Vec<(String, Vec<Observation>)>, String> {
    parse_json_stat_by(body, "geo")
}

/// Même lecture, une série par valeur de la dimension `by` (« geo », « coicop18 »).
fn parse_json_stat_by(body: &str, by: &str) -> Result<Vec<(String, Vec<Observation>)>, String> {
    let root: Value =
        serde_json::from_str(body).map_err(|e| format!("réponse d'Eurostat illisible ({e})"))?;
    let unexpected = || "réponse d'Eurostat inattendue".to_string();
    let names: Vec<&str> = root["id"]
        .as_array()
        .ok_or_else(unexpected)?
        .iter()
        .filter_map(Value::as_str)
        .collect();
    let sizes: Vec<usize> = root["size"]
        .as_array()
        .ok_or_else(unexpected)?
        .iter()
        .filter_map(|size| Some(size.as_u64()? as usize))
        .collect();
    if names.len() != sizes.len() {
        return Err(unexpected());
    }
    // Pas entre deux rangs voisins de chaque dimension, dans la numérotation des valeurs.
    let stride = |name: &str| -> Option<usize> {
        let position = names.iter().position(|n| *n == name)?;
        Some(sizes[position + 1..].iter().product())
    };
    for (name, size) in names.iter().zip(&sizes) {
        if *size != 1 && *name != by && *name != "time" {
            return Err(format!("réponse d'Eurostat ambiguë (dimension {name})"));
        }
    }
    let codes = dimension_codes(&root, by).ok_or_else(unexpected)?;
    let times = dimension_codes(&root, "time").ok_or_else(unexpected)?;
    let code_stride = stride(by).ok_or_else(unexpected)?;
    let time_stride = stride("time").ok_or_else(unexpected)?;

    // « value » : objet rang → valeur (forme habituelle), ou liste avec des null.
    let values = &root["value"];
    let value_at = |rank: usize| match values {
        Value::Array(list) => list.get(rank).and_then(Value::as_f64),
        _ => values.get(rank.to_string()).and_then(Value::as_f64),
    };
    Ok(codes
        .into_iter()
        .enumerate()
        .map(|(c, code)| {
            let mut observations: Vec<Observation> = times
                .iter()
                .enumerate()
                .filter(|(_, time)| parse_period(time).is_some() || is_year(time))
                .filter_map(|(k, time)| {
                    let value = value_at(c * code_stride + k * time_stride)?;
                    value.is_finite().then(|| Observation {
                        date: time.clone(),
                        value,
                    })
                })
                .collect();
            observations.sort_by(|a, b| a.date.cmp(&b.date));
            (code, observations)
        })
        .collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Réponse réelle d'Eurostat (22/12/2026), réduite à deux zones et trois mois ; la valeur
    /// de septembre manque pour la France.
    const ESI: &str = r#"{
        "version": "2.0", "class": "dataset", "label": "Sentiment indicators - monthly data",
        "value": {"0": 97.2, "1": 96.5, "2": 95.8, "4": 96, "5": 93.7},
        "id": ["freq", "indic", "s_adj", "geo", "time"], "size": [1, 1, 1, 2, 3],
        "dimension": {
            "freq": {"category": {"index": {"M": 0}}},
            "indic": {"category": {"index": {"BS-ESI-I": 0}}},
            "s_adj": {"category": {"index": {"SA": 0}}},
            "geo": {"category": {"index": {"EA21": 0, "FR": 1}}},
            "time": {"category": {"index": {"2026-09": 0, "2026-10": 1, "2026-11": 2}}}
        }
    }"#;

    #[test]
    fn lit_une_reponse_d_eurostat() {
        let series = parse_json_stat(ESI).unwrap();
        assert_eq!(series[0].0, "EA21");
        assert_eq!(series[0].1.last().unwrap().value, 95.8);
        let (geo, france) = &series[1];
        assert_eq!(geo, "FR");
        assert_eq!(france.len(), 2); // septembre absent
        assert_eq!(france[0].date, "2026-10");
        assert_eq!(france[1].value, 93.7);

        let def = EUROSTAT.iter().find(|def| def.base == "esi").unwrap();
        let (found, missing) = received(def, ESI).unwrap();
        let ids: Vec<_> = found.iter().map(|(id, _)| *id).collect();
        assert_eq!(ids, ["esi", "esi_fr"]); // les autres pays, absents, ne sont pas une erreur
        assert!(missing.is_empty());
    }

    #[test]
    fn refuse_une_reponse_ambigue_ou_illisible() {
        // Deux ajustements dans la même réponse : les valeurs se mélangeraient.
        let mixed = ESI.replace("[1, 1, 1, 2, 3]", "[1, 1, 2, 2, 3]");
        assert!(parse_json_stat(&mixed).is_err());
        assert!(parse_json_stat("<html>").is_err());
        // Plusieurs composantes, données annuelles : lecture par « coicop18 ».
        let weights = ESI
            .replace("\"geo\"", "\"coicop18\"")
            .replace("2026-09", "2024")
            .replace("2026-10", "2025")
            .replace("2026-11", "2026");
        let weights = parse_json_stat_by(&weights, "coicop18").unwrap();
        assert_eq!(weights[1].1.last().unwrap().date, "2026");
        assert!(parse_json_stat(r#"{"error": [{"status": 400}]}"#).is_err());
    }

    #[test]
    fn cles_et_requetes() {
        assert_eq!(
            series_info("esi_gr").unwrap().key, // Grèce : « EL » chez Eurostat
            "Eurostat ei_bssi_m_r2?indic=BS-ESI-I&s_adj=SA&geo=EL"
        );
        assert_eq!(
            series_info("energy_inflation").unwrap().key,
            "Eurostat prc_hicp_minr?unit=RCH_A&coicop18=NRG&geo=EA"
        );
        assert_eq!(
            series_info("gdp_qoq_fr").unwrap().frequency,
            Frequency::Quarterly
        );
        assert!(series_info("deposit_rate").is_none());
        let start = NaiveDate::from_ymd_opt(2021, 11, 22).unwrap();
        assert_eq!(since(start, Frequency::Monthly), "2021-11");
        assert_eq!(since(start, Frequency::Quarterly), "2021-Q4");
        let plan = downloads();
        assert_eq!(plan.len(), EUROSTAT.len());
        assert!(plan.iter().all(|download| download.series.len() == 9));
    }

    /// Test réel (nécessite Internet) : cargo test -- --ignored --nocapture
    #[test]
    #[ignore]
    fn telecharge_les_donnees_d_eurostat() {
        let agent = crate::ecb::new_agent();
        let start = chrono::Local::now().date_naive() - chrono::Months::new(12);
        for download in downloads() {
            let (series, missing) = fetch(&agent, &download, start).unwrap().unwrap();
            assert!(missing.is_empty(), "{} : zone euro absente", download.name);
            for (id, observations) in &series {
                let last = observations.last().unwrap();
                println!("OK   {id:<24} dernière : {} = {}", last.date, last.value);
            }
            assert_eq!(series.len(), 9, "{} : pays manquant", download.name);
        }
    }
}
