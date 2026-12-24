// Données de la démo web (docs/demo/donnees.json), exportées depuis le cache de Glaux.
//
// La démo montre la vraie fenêtre « Conjoncture » dans un navigateur, avec les chiffres du jour
// de l'export : mêmes calculs que l'app, puisque c'est elle qui les fait ici. Rien n'est envoyé :
// le fichier est écrit dans le dossier du projet, puis publié avec le site.
//
// Développement seulement (absent de l'app publiée) : `bash demo.command`.

use std::collections::{BTreeMap, BTreeSet};
use std::path::{Path, PathBuf};

use chrono::{Datelike, NaiveDate};
use serde_json::{json, Map, Value};

use crate::conjuncture::MapView;
use crate::desk_data::DeskData;
use crate::ecb::COUNTRIES;
use crate::i18n::Lang;
use crate::store::Store;

/// Périodes d'une série quotidienne : ses points dépendent de la période (voir data::history).
const PERIODS: [u32; 4] = [12, 60, 120, 1200];

/// Lit les données de Glaux dans `data_dir` et écrit celles de la démo dans `output`.
pub fn export(data_dir: PathBuf, output: &Path) -> Result<(), String> {
    let desk = DeskData::new(data_dir.clone());
    let store = Store::load(data_dir, Lang::Fr);
    let today = chrono::Local::now().date_naive();
    let demo = build(&store, &desk, today, true)?;
    let text = serde_json::to_string(&demo).map_err(|e| e.to_string())?;
    if let Some(dir) = output.parent() {
        std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    std::fs::write(output, &text).map_err(|e| e.to_string())?;
    println!("Démo : {} ({} Ko)", output.display(), text.len() / 1024);
    Ok(())
}

/// Vrai si une ligne de la carte n'a pas (presque) 10 ans de référence.
fn lacks_history(map: &MapView, today: NaiveDate) -> bool {
    let limit = today.year() - 8;
    map.rows.iter().any(|row| {
        let year = row.from.as_deref().and_then(|from| from.get(..4));
        year.and_then(|y| y.parse::<i32>().ok())
            .is_some_and(|y| y > limit)
    })
}

/// Contenu de la démo. `complete` : télécharge les historiques de 10 ans qui manquent.
fn build(
    store: &Store,
    desk: &DeskData,
    today: NaiveDate,
    complete: bool,
) -> Result<Value, String> {
    let countries = || std::iter::once(None).chain(COUNTRIES.into_iter().map(Some));
    let mut maps = Map::new();
    let mut sheets = Map::new();
    let mut ids: BTreeSet<String> = BTreeSet::new();
    for country in countries() {
        let name = country.unwrap_or("");
        let mut map = store.map(country)?;
        // Portail de la BCE lent : jusqu'à 3 essais pour avoir 10 ans partout.
        for _ in 0..if complete { 3 } else { 0 } {
            map = store.complete_map(country, true)?;
            if !lacks_history(&map, today) {
                break;
            }
        }
        if complete && lacks_history(&map, today) {
            println!(
                "Attention ({}) : certaines lignes n'ont que 5 ans de référence, la BCE n'a pas \
                 répondu. Relancer plus tard pour les compléter.",
                country.unwrap_or("zone euro")
            );
        }
        if map.rows.is_empty() {
            return Err("aucune donnée : ouvrir Glaux une fois, puis recommencer".into());
        }
        ids.extend(map.rows.iter().map(|row| row.id.clone()));
        maps.insert(name.into(), json!(map));
        for compare in countries().filter(|other| other.is_none() || country.is_some()) {
            if compare.is_some() && compare == country {
                continue;
            }
            let sheet = store.sheet(country, compare)?;
            ids.extend(sheet.rows.iter().map(|row| row.id.clone()));
            sheets.insert(format!("{name}/{}", compare.unwrap_or("")), json!(sheet));
        }
    }

    let today_view = store.today(complete.then_some(true), today)?;
    ids.extend(today_view.rows.iter().map(|row| row.id.clone()));

    let mut view = json!(store.view(today));
    // Mini-courbes et textes du panneau : inutiles ici. Une erreur de réseau ne regarde pas les
    // visiteurs. Indicateurs : seulement ceux de la carte et des fiches.
    if let Some(list) = view["indicators"].as_array_mut() {
        list.retain(|i| i["id"].as_str().is_some_and(|id| ids.contains(id)));
        for indicator in list {
            indicator["spark"] = json!([]);
        }
    }
    view["error"] = Value::Null;
    view["rows"] = json!([]);

    let daily: BTreeSet<&str> = ["deposit_rate", "yield_10y", "slope"].into();
    let mut histories = Map::new();
    for id in &ids {
        // Écart entre deux pays au choix : la fiche n'en montre que 5 ans.
        let pair = id.matches('_').count() == 2 && id.starts_with("spread_");
        let load = |months: u32| {
            store
                .history(id, months, today, None)
                .or_else(|_| store.history(id, months.min(60), today, None))
                .map(|points| {
                    let points: Vec<_> = points.iter().map(|o| json!([o.date, o.value])).collect();
                    Value::Array(points)
                })
        };
        let entry = if daily.contains(id.as_str()) {
            let mut periods: BTreeMap<String, Value> = BTreeMap::new();
            for months in PERIODS {
                periods.insert(months.to_string(), load(months)?);
            }
            json!(periods)
        } else {
            load(if pair { 60 } else { 1200 })?
        };
        histories.insert(id.clone(), entry);
    }
    Ok(json!({
        "date": today.format("%Y-%m-%d").to_string(),
        "view": view,
        "maps": maps,
        "sheets": sheets,
        "taylor": store.taylor(complete.then_some(true))?,
        "today": today_view,
        "press": desk.press(complete)?,
        "europe": desk.europe(complete)?,
        "debt": desk.debt(complete)?,
        "timeline": desk.timeline(complete, today)?,
        "banks": store.banks(desk.banks(complete)?, complete)?,
        "components": desk.components(complete, store.latest_inflation().as_deref())?,
        "outlook": store.outlook(desk.projections(complete, today), today)?,
        "histories": histories,
        "news": store.news(),
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sans_donnees_un_message_clair() {
        let dir = std::env::temp_dir().join(format!("glaux-demo-{}", std::process::id()));
        let desk = DeskData::new(dir.clone());
        let store = Store::load(dir, Lang::Fr);
        let today = NaiveDate::from_ymd_opt(2026, 12, 22).unwrap();
        assert!(build(&store, &desk, today, false)
            .unwrap_err()
            .contains("ouvrir Glaux"));
    }
}
