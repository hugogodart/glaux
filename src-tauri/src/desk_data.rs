// Données propres à la fenêtre (v2.0), chacune dans son fichier, à part du cache principal :
// actualités, carte d'Europe, composantes de l'inflation, projections trimestrielles de la BCE,
// taux des banques centrales, dette publique, 25 ans d'histoire par pays.
// Rien n'est demandé tant que l'écran concerné n'est pas ouvert. Hors ligne, ou si une source ne
// répond pas, les dernières données reçues restent affichées, avec leur date.

use std::fs;
use std::path::PathBuf;
use std::sync::Mutex;

use chrono::{NaiveDate, Utc};
use serde::{de::DeserializeOwned, Deserialize, Serialize};

use crate::central_banks::{self, Bank};
use crate::components::{self, Components};
use crate::debt::{self, Area};
use crate::ecb;
use crate::europe::{self, Europe};
use crate::press::{self, Article};
use crate::projections::{self, Edition};
use crate::store::write_json;
use crate::timeline::{self, Timeline};

const PRESS_MAX_AGE: i64 = 30 * 60;
const EUROPE_MAX_AGE: i64 = 12 * 3600;
const COMPONENTS_MAX_AGE: i64 = 3 * 3600;
const PROJECTIONS_MAX_AGE: i64 = 3 * 3600;
const BANKS_MAX_AGE: i64 = 12 * 3600;
const DEBT_MAX_AGE: i64 = 24 * 3600;
const TIMELINE_MAX_AGE: i64 = 12 * 3600;

/// Données et date de leur réception (secondes Unix).
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Dated<T> {
    pub at: i64,
    pub data: T,
}

pub struct DeskData {
    dir: PathBuf,
    agent: ureq::Agent,
    /// Un seul téléchargement de chaque sorte à la fois.
    press: Mutex<()>,
    europe: Mutex<()>,
    components: Mutex<()>,
    projections: Mutex<()>,
    banks: Mutex<()>,
    debt: Mutex<()>,
    timeline: Mutex<()>,
}

impl DeskData {
    pub fn new(dir: PathBuf) -> Self {
        Self {
            dir,
            agent: ecb::new_agent(),
            press: Mutex::new(()),
            europe: Mutex::new(()),
            components: Mutex::new(()),
            projections: Mutex::new(()),
            banks: Mutex::new(()),
            debt: Mutex::new(()),
            timeline: Mutex::new(()),
        }
    }

    fn read<T: DeserializeOwned>(&self, name: &str) -> Option<Dated<T>> {
        let text = fs::read_to_string(self.dir.join(name)).ok()?;
        serde_json::from_str(&text).ok()
    }

    /// Données du fichier `name`. `refresh` : redemandées si elles ont plus de `max_age` secondes ;
    /// un échec garde les anciennes.
    fn load<T: Serialize + DeserializeOwned>(
        &self,
        (lock, name, max_age): (&Mutex<()>, &str, i64),
        refresh: bool,
        fetch: impl FnOnce(Option<&T>) -> Result<T, String>,
    ) -> Result<Option<Dated<T>>, String> {
        if !refresh {
            return Ok(self.read(name));
        }
        let _one_at_a_time = lock.lock().map_err(|_| format!("{name} indisponible"))?;
        let known = self.read::<T>(name);
        let now = Utc::now().timestamp();
        if known
            .as_ref()
            .is_some_and(|k| (0..max_age).contains(&(now - k.at)))
        {
            return Ok(known);
        }
        match fetch(known.as_ref().map(|k| &k.data)) {
            Ok(data) => {
                let fresh = Dated { at: now, data };
                if let Err(e) = write_json(&self.dir.join(name), &fresh) {
                    eprintln!("{name} non enregistré : {e}");
                }
                Ok(Some(fresh))
            }
            Err(e) if known.is_some() => {
                eprintln!("{name} non mis à jour : {e}");
                Ok(known)
            }
            Err(e) => Err(e),
        }
    }

    pub fn press(&self, refresh: bool) -> Result<Option<Dated<Vec<Article>>>, String> {
        let file = (&self.press, "press.json", PRESS_MAX_AGE);
        self.load(file, refresh, |known| {
            let known = known.map(Vec::as_slice).unwrap_or_default();
            let (articles, errors) = press::fetch(&self.agent, known, Utc::now().timestamp())?;
            for e in errors {
                eprintln!("Actualités incomplètes, {e}");
            }
            Ok(articles)
        })
    }

    /// Lien d'un article reçu : seule adresse que l'interface peut faire ouvrir.
    pub fn is_article(&self, link: &str) -> bool {
        self.press(false)
            .ok()
            .flatten()
            .is_some_and(|press| press.data.iter().any(|article| article.link == link))
    }

    pub fn europe(&self, refresh: bool) -> Result<Option<Dated<Europe>>, String> {
        let file = (&self.europe, "europe.json", EUROPE_MAX_AGE);
        self.load(file, refresh, |known| europe::fetch(&self.agent, known))
    }

    pub fn banks(&self, refresh: bool) -> Result<Option<Dated<Vec<Bank>>>, String> {
        let file = (&self.banks, "banks.json", BANKS_MAX_AGE);
        self.load(file, refresh, |_| central_banks::fetch(&self.agent))
    }

    pub fn debt(&self, refresh: bool) -> Result<Option<Dated<Vec<Area>>>, String> {
        let file = (&self.debt, "debt.json", DEBT_MAX_AGE);
        self.load(file, refresh, |_| debt::fetch(&self.agent))
    }

    pub fn timeline(
        &self,
        refresh: bool,
        today: NaiveDate,
    ) -> Result<Option<Dated<Timeline>>, String> {
        let file = (&self.timeline, "timeline.json", TIMELINE_MAX_AGE);
        self.load(file, refresh, |known| {
            timeline::fetch(&self.agent, known, today)
        })
    }

    /// `latest` : dernier mois d'inflation connu (« 2026-12 ») ; plus récent que les composantes
    /// enregistrées, elles sont redemandées sans attendre.
    pub fn components(
        &self,
        refresh: bool,
        latest: Option<&str>,
    ) -> Result<Option<Dated<Components>>, String> {
        let name = "components.json";
        let late = self.read::<Components>(name).is_some_and(|known| {
            let total = known.data.indices.get("total").and_then(|t| t.last());
            total.map(|o| o.date.as_str()) < latest
        });
        let max_age = if late { 60 } else { COMPONENTS_MAX_AGE };
        self.load((&self.components, name, max_age), refresh, |_| {
            components::fetch(&self.agent)
        })
    }

    /// Éditions des projections : intégrées, déjà reçues, et la dernière du site si `refresh` et
    /// qu'elle a pu paraître. Jamais d'erreur : au pire, les éditions intégrées.
    pub fn projections(&self, refresh: bool, today: NaiveDate) -> Vec<Edition> {
        let name = "projections.json";
        let known = |saved: Option<Dated<Vec<Edition>>>| {
            projections::merged(saved.map(|s| s.data).unwrap_or_default())
        };
        let editions = known(self.read(name));
        if !refresh || !projections::outdated(&editions, today) {
            return editions;
        }
        let file = (&self.projections, name, PROJECTIONS_MAX_AGE);
        let saved = self.load(file, true, |saved: Option<&Vec<Edition>>| {
            let mut kept = saved.cloned().unwrap_or_default();
            kept.extend(projections::fetch(&self.agent, &editions)?);
            Ok(kept)
        });
        match saved {
            Ok(saved) => known(saved),
            Err(e) => {
                eprintln!("Projections trimestrielles non mises à jour : {e}");
                editions
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn anciennes_donnees_gardees_si_la_source_ne_repond_pas() {
        let dir = std::env::temp_dir().join(format!("glaux-desk-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        let data = DeskData::new(dir.clone());
        let lock = Mutex::new(());
        let load = |refresh, max_age, result: Result<i32, String>| {
            data.load((&lock, "essai.json", max_age), refresh, |_| result)
        };
        assert_eq!(load(false, 100, Ok(1)), Ok(None)); // sans réseau : rien
        assert!(load(true, 100, Err("hors ligne".into())).is_err());
        assert_eq!(load(true, 100, Ok(1)).unwrap().unwrap().data, 1);
        // Encore fraîches : pas redemandées ; trop vieilles et source en panne : gardées.
        assert_eq!(load(true, 100, Ok(2)).unwrap().unwrap().data, 1);
        assert_eq!(load(true, 0, Err("panne".into())).unwrap().unwrap().data, 1);
        assert_eq!(load(true, 0, Ok(3)).unwrap().unwrap().data, 3);

        let article = Article {
            source: "ecb".into(),
            topic: "policy".into(),
            title: "t".into(),
            summary: String::new(),
            link: "https://www.ecb.europa.eu/x".into(),
            at: 0,
        };
        let press = Dated {
            at: 0,
            data: vec![article],
        };
        write_json(&dir.join("press.json"), &press).unwrap();
        assert!(data.is_article("https://www.ecb.europa.eu/x"));
        assert!(!data.is_article("https://exemple.fr/"));
        let today = NaiveDate::from_ymd_opt(2026, 12, 23).unwrap();
        assert_eq!(data.projections(true, today).len(), 5); // à jour : aucune demande
        let _ = fs::remove_dir_all(&dir);
    }
}
