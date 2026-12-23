// Écran « Banques centrales » (v2.1).
//
// 1. Taux directeurs dans le monde : Banque des règlements internationaux (BRI), fichier public
//    WS_CBPOL (285 Ko compressé, mis à jour une à deux fois par semaine). Une ligne par pays, une
//    colonne par jour depuis 1945 : seuls les changements depuis 2015 sont gardés. La BCE vient
//    des données de Glaux : la BRI suit pour elle deux taux différents, avant et après 2024.
// 2. Réaction du marché obligataire aux décisions de la BCE : écart des taux AAA à 2 et 10 ans
//    entre la veille et le jour de la décision, comparé à celui d'un jour ordinaire. Ces taux sont
//    déjà dans le cache. Décision à 14 h 15, courbe de la BCE calculée sur les prix du soir : tout
//    le mouvement du jour est dedans, les autres nouvelles du jour aussi. Les réunions d'avant le
//    21 juillet 2022 (annonce à 13 h 45) ne sont pas reprises.

use std::collections::BTreeMap;
use std::io::{Cursor, Read};

use chrono::{Days, NaiveDate};
use serde::{Deserialize, Serialize};

use crate::agenda::Calendar;
use crate::data::{parse_period, Observation};
use crate::europe::Point;
use crate::key_rates::AnnouncedRate;

const URL: &str = "https://data.bis.org/static/bulk/WS_CBPOL_csv_col.zip";
/// Taille maximale du fichier décompressé (5,5 Mo en décembre 2026).
const MAX_BYTES: u64 = 60 * 1024 * 1024;
const START: &str = "2015-01-01";

/// Banques suivies, dans l'ordre du tableau, après la BCE (codes de la BRI).
const BANKS: [&str; 15] = [
    "US", "GB", "JP", "CH", "CA", "AU", "SE", "NO", "DK", "PL", "CZ", "HU", "CN", "IN", "BR",
];
/// En dessous, le fichier est jugé incomplet ou d'une autre forme.
const MIN_BANKS: usize = 12;

/// Réunions de politique monétaire de la BCE avant celles du calendrier (agenda.rs) :
/// https://www.ecb.europa.eu/press/govcdec/mopo/html/index.en.html
const MEETINGS: [&str; 36] = [
    "2022-07-21",
    "2022-09-08",
    "2022-10-27",
    "2022-12-15",
    "2023-02-02",
    "2023-03-16",
    "2023-05-04",
    "2023-06-15",
    "2023-07-27",
    "2023-09-14",
    "2023-10-26",
    "2023-12-14",
    "2024-01-25",
    "2024-03-07",
    "2024-04-11",
    "2024-06-06",
    "2024-07-18",
    "2024-09-12",
    "2024-10-17",
    "2024-12-12",
    "2025-01-30",
    "2025-03-06",
    "2025-04-17",
    "2025-06-05",
    "2025-07-24",
    "2025-09-11",
    "2025-10-30",
    "2025-12-18",
    "2026-02-05",
    "2026-03-19",
    "2026-04-30",
    "2026-06-11",
    "2026-07-23",
    "2026-09-10",
    "2026-10-29",
    "2026-12-17",
];

/// Une décision s'applique le mercredi suivant : 6 jours après, 7 par prudence.
const EFFECT_DAYS: u64 = 7;
/// Entre deux jours de marché : quatre jours fermés au plus (Pâques, Noël).
const MAX_GAP_DAYS: i64 = 5;

/// Une banque centrale : ses changements de taux, et le dernier jour connu.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Bank {
    pub code: String,
    /// (premier jour du taux, taux en %).
    pub changes: Vec<Point>,
    pub until: String,
}

pub fn fetch(agent: &ureq::Agent) -> Result<Vec<Bank>, String> {
    let mut response = agent
        .get(URL)
        .call()
        .map_err(|e| format!("BRI injoignable ({e})"))?;
    let status = response.status().as_u16();
    if status != 200 {
        return Err(format!("BRI, code HTTP {status}"));
    }
    let bytes = response
        .body_mut()
        .read_to_vec()
        .map_err(|e| format!("BRI, réponse interrompue ({e})"))?;
    let mut archive = zip::ZipArchive::new(Cursor::new(bytes))
        .map_err(|e| format!("fichier de la BRI illisible ({e})"))?;
    let file = archive
        .by_index(0)
        .map_err(|e| format!("fichier de la BRI illisible ({e})"))?;
    parse(file.take(MAX_BYTES))
}

/// Tableau large : « FREQ, …, REF_AREA, …, 1945-01, 1945-01-01, … ». Lignes quotidiennes, colonnes
/// d'un jour ; une case vide ou « NaN » : pas de chiffre ce jour-là.
fn parse(file: impl Read) -> Result<Vec<Bank>, String> {
    let mut reader = csv::ReaderBuilder::new().flexible(true).from_reader(file);
    let unreadable = |e: csv::Error| format!("fichier de la BRI illisible ({e})");
    let headers = reader.headers().map_err(unreadable)?.clone();
    let column = |name: &str| {
        headers
            .iter()
            .position(|h| h.trim().trim_start_matches('\u{feff}') == name)
            .ok_or_else(|| format!("fichier de la BRI : colonne {name} absente"))
    };
    let (frequency, area) = (column("FREQ")?, column("REF_AREA")?);
    let days: Vec<(usize, &str)> = headers
        .iter()
        .enumerate()
        .filter(|(_, h)| h.len() == 10 && *h >= START && parse_period(h).is_some())
        .collect();

    let mut banks: BTreeMap<usize, Bank> = BTreeMap::new();
    for record in reader.records() {
        let record = record.map_err(unreadable)?;
        let code = record.get(area).unwrap_or_default();
        let Some(rank) = BANKS.iter().position(|known| *known == code) else {
            continue;
        };
        if record.get(frequency) != Some("D") {
            continue;
        }
        let values = days.iter().filter_map(|(i, day)| {
            let value = record.get(*i)?.trim().parse::<f64>().ok()?;
            value.is_finite().then(|| (*day, published(code, value)))
        });
        if let Some(bank) = arrange(code, values) {
            banks.insert(rank, bank);
        }
    }
    if banks.len() < MIN_BANKS {
        return Err(format!("BRI : {} banques centrales seulement", banks.len()));
    }
    Ok(banks.into_values().collect())
}

/// La BRI donne le milieu de la fourchette de la Fed ; Glaux montre partout la borne haute.
fn published(code: &str, value: f64) -> f64 {
    if code == "US" {
        value + 0.125
    } else {
        value
    }
}

fn arrange<'a>(code: &str, values: impl Iterator<Item = (&'a str, f64)>) -> Option<Bank> {
    let mut until = "";
    let mut changes: Vec<Point> = Vec::new();
    for (day, value) in values {
        until = day;
        if changes.last().is_none_or(|p| (p.1 - value).abs() > 1e-9) {
            changes.push(Point(day.into(), value));
        }
    }
    (!changes.is_empty()).then(|| Bank {
        code: code.into(),
        changes: without_blips(changes),
        until: until.into(),
    })
}

/// Retire un aller-retour d'une semaine au plus : une erreur de saisie dans le fichier (Hongrie,
/// juin 2026 : 6 %, 6,25 % pendant 6 jours, 6 %), pas une décision.
fn without_blips(changes: Vec<Point>) -> Vec<Point> {
    let same = |a: &Point, b: &Point| (a.1 - b.1).abs() < 1e-9;
    // `b` ne dure qu'une semaine, puis le taux revient à `a`.
    let blip = |a: &Point, b: &Point, c: &Point| {
        same(a, c) && days_between(&b.0, &c.0).is_some_and(|days| days <= 7)
    };
    let mut kept: Vec<Point> = Vec::with_capacity(changes.len());
    let mut i = 0;
    while i < changes.len() {
        let rest = &changes[i..];
        // Nouveau taux, puis l'erreur, puis de nouveau ce taux : la première date est la bonne.
        // Deux lectures possibles (6,25 ; 6 ; 6,25 ; 6) : on garde celle où le changement tient.
        let holds = rest.len() >= 4 && blip(&rest[1], &rest[2], &rest[3]);
        if rest.len() >= 3 && blip(&rest[0], &rest[1], &rest[2]) && !holds {
            kept.push(rest[0].clone());
            i += 3;
            continue;
        }
        kept.push(rest[0].clone());
        i += 1;
    }
    kept
}

fn days_between(from: &str, to: &str) -> Option<i64> {
    Some((parse_period(to)? - parse_period(from)?).num_days())
}

/// La BCE, d'après le taux de dépôt de Glaux, taux annoncé compris.
pub fn ecb(deposit: &[Observation], announced: Option<&AnnouncedRate>) -> Option<Bank> {
    let known = deposit.iter().map(|o| (o.date.as_str(), o.value));
    let next = announced.map(|a| (a.effective.as_str(), a.value));
    arrange("XM", known.chain(next).filter(|(day, _)| *day >= START))
}

/// Une décision de la BCE. Taux en %, mouvements en points de base.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Reaction {
    pub date: String,
    /// Taux de dépôt décidé, et changement (None : pas encore connu).
    pub rate: Option<f64>,
    pub change: Option<f64>,
    pub two: f64,
    pub ten: f64,
}

/// Réactions, de la plus ancienne à la plus récente, et mouvement moyen (valeur absolue) les jours
/// de décision et les autres jours, sur la même période.
#[derive(Clone, Debug, Default, PartialEq, Serialize)]
pub struct Reactions {
    pub items: Vec<Reaction>,
    pub decision: Moves,
    pub ordinary: Moves,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize)]
pub struct Moves {
    pub two: f64,
    pub ten: f64,
}

/// Tout ce que montre l'écran. `banks` : la BCE d'abord ; `at` : réception du fichier de la BRI.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct BanksView {
    pub at: Option<i64>,
    pub banks: Vec<Bank>,
    pub reactions: Reactions,
}

/// Mouvement de chaque jour de marché, en points de base.
fn daily_moves(series: &[Observation]) -> BTreeMap<&str, f64> {
    series
        .windows(2)
        .filter(|pair| {
            days_between(&pair[0].date, &pair[1].date).is_some_and(|days| days <= MAX_GAP_DAYS)
        })
        .map(|pair| {
            (
                pair[1].date.as_str(),
                (pair[1].value - pair[0].value) * 100.0,
            )
        })
        .collect()
}

pub fn reactions(
    calendar: &Calendar,
    deposit: &[Observation],
    announced: Option<&AnnouncedRate>,
    two: &[Observation],
    ten: &[Observation],
) -> Reactions {
    let (two, ten) = (daily_moves(two), daily_moves(ten));
    let mut meetings: Vec<&str> = MEETINGS.to_vec();
    let known = MEETINGS[MEETINGS.len() - 1];
    meetings.extend(
        calendar
            .ecb
            .iter()
            .map(String::as_str)
            .filter(|d| *d > known),
    );

    let rate_on = |day: NaiveDate| {
        let day = day.format("%Y-%m-%d").to_string();
        let last = deposit.last()?;
        (last.date >= day).then(|| {
            deposit
                .iter()
                .rev()
                .find(|o| o.date <= day)
                .map(|o| o.value)
        })?
    };
    let items: Vec<Reaction> = meetings
        .iter()
        .filter_map(|date| {
            let (two, ten) = (*two.get(date)?, *ten.get(date)?);
            let day = parse_period(date)?;
            let before = rate_on(day);
            let rate = announced
                .filter(|a| a.decided == *date)
                .map(|a| a.value)
                .or_else(|| rate_on(day.checked_add_days(Days::new(EFFECT_DAYS))?));
            Some(Reaction {
                date: date.to_string(),
                rate,
                change: rate
                    .zip(before)
                    .map(|(new, old)| ((new - old) * 100.0).round()),
                two,
                ten,
            })
        })
        .collect();
    let Some(first) = items.first().map(|r| r.date.clone()) else {
        return Reactions::default();
    };
    let mean = |values: Vec<f64>| values.iter().map(|v| v.abs()).sum::<f64>() / values.len() as f64;
    let ordinary = |moves: &BTreeMap<&str, f64>| {
        let others = moves
            .iter()
            .filter(|(day, _)| **day >= first.as_str() && !meetings.contains(day));
        mean(others.map(|(_, value)| *value).collect())
    };
    Reactions {
        decision: Moves {
            two: mean(items.iter().map(|r| r.two).collect()),
            ten: mean(items.iter().map(|r| r.ten).collect()),
        },
        ordinary: Moves {
            two: ordinary(&two),
            ten: ordinary(&ten),
        },
        items,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn obs(points: &[(&str, f64)]) -> Vec<Observation> {
        points
            .iter()
            .map(|(date, value)| Observation {
                date: date.to_string(),
                value: *value,
            })
            .collect()
    }

    #[test]
    fn reunions_dans_l_ordre_et_calendrier_a_la_suite() {
        assert!(MEETINGS.windows(2).all(|pair| pair[0] < pair[1]));
        assert!(MEETINGS.iter().all(|d| parse_period(d).is_some()));
        // Aucune réunion ne manque entre les deux listes.
        assert_eq!(
            crate::agenda::ECB_DECISIONS[0],
            MEETINGS[MEETINGS.len() - 1]
        );
    }

    #[test]
    fn lit_le_tableau_large_de_la_bri() {
        let mut text = String::from(
            "FREQ,Frequency,REF_AREA,Reference area,COMPILATION,2014-12-31,2026-12,2026-12-09,2026-12-10,2026-12-11,2026-12-12\n",
        );
        text.push_str("D,Daily,ZW,Zimbabwe,\"a, b\",1,,9,9,9,9\n");
        for code in BANKS {
            text.push_str(&format!("M,Monthly,{code},x,\"a, b\",,7,,,,\n"));
            text.push_str(&format!(
                "D,Daily,{code},x,\"a, \n b\",1,,3.875,4.125,4.125,NaN\n"
            ));
        }
        let banks = parse(text.as_bytes()).unwrap();
        assert_eq!(banks.len(), BANKS.len());
        // Fed : borne haute ; les autres : tel quel. Ni mois, ni jours d'avant 2015, ni « NaN ».
        assert_eq!(banks[0].code, "US");
        assert_eq!(
            banks[0].changes,
            [
                Point("2026-12-09".into(), 4.0),
                Point("2026-12-10".into(), 4.25)
            ]
        );
        assert_eq!(banks[0].until, "2026-12-11");
        assert_eq!(banks[1].changes[1].1, 4.125);
        assert!(parse("FREQ,REF_AREA,2026-12-09\nD,US,3\n".as_bytes()).is_err());
        assert!(parse("<html></html>".as_bytes()).is_err());
    }

    #[test]
    fn aller_retour_d_une_semaine_ignore() {
        let point = |day: &str, value| Point(day.into(), value);
        let hungary = vec![
            point("2026-02-25", 6.25),
            point("2026-06-24", 6.0),
            point("2026-06-25", 6.25),
            point("2026-07-01", 6.0),
            point("2026-07-22", 5.75),
        ];
        let kept = without_blips(hungary);
        let days: Vec<_> = kept.iter().map(|p| p.0.as_str()).collect();
        assert_eq!(days, ["2026-02-25", "2026-06-24", "2026-07-22"]);
        // Un vrai retour en arrière, des mois plus tard, reste.
        let real = vec![
            point("2025-01-01", 2.0),
            point("2025-06-01", 2.25),
            point("2025-12-01", 2.0),
        ];
        assert_eq!(without_blips(real.clone()), real);
    }

    #[test]
    fn reaction_le_jour_de_la_decision_comparee_aux_autres_jours() {
        let two = obs(&[
            ("2026-12-14", 2.80),
            ("2026-12-15", 2.84), // +4
            ("2026-12-16", 2.82), // −2
            ("2026-12-17", 2.92), // +10, décision
            ("2026-12-18", 2.95), // +3
            ("2026-12-30", 3.95), // trop loin du jour d'avant
        ]);
        let deposit = obs(&[("2026-09-16", 2.5), ("2026-12-22", 2.5)]);
        let announced = AnnouncedRate {
            decided: "2026-12-17".into(),
            effective: "2026-12-23".into(),
            value: 2.75,
        };
        let calendar = Calendar::builtin();
        let view = reactions(&calendar, &deposit, Some(&announced), &two, &two);
        assert_eq!(view.items.len(), 1);
        let last = &view.items[0];
        assert_eq!((last.rate, last.change), (Some(2.75), Some(25.0)));
        assert!((last.two - 10.0).abs() < 1e-9);
        assert!((view.decision.two - 10.0).abs() < 1e-9);
        assert!((view.ordinary.two - 3.0).abs() < 1e-9); // seul le 18 suit la première décision
                                                         // Taux nouveau pas encore connu : rien d'inventé.
        let unknown = reactions(&calendar, &deposit, None, &two, &two);
        assert_eq!(
            (unknown.items[0].rate, unknown.items[0].change),
            (None, None)
        );
        assert_eq!(
            reactions(&calendar, &deposit, None, &[], &[]),
            Reactions::default()
        );
    }

    #[test]
    fn la_bce_avec_le_taux_annonce() {
        let deposit = obs(&[
            ("2014-09-10", -0.2),
            ("2026-09-15", 2.25),
            ("2026-09-16", 2.5),
            ("2026-12-22", 2.5),
        ]);
        let announced = AnnouncedRate {
            decided: "2026-12-17".into(),
            effective: "2026-12-23".into(),
            value: 2.75,
        };
        let bank = ecb(&deposit, Some(&announced)).unwrap();
        assert_eq!(bank.changes.len(), 3);
        assert_eq!(bank.changes[2], Point("2026-12-23".into(), 2.75));
        assert!(ecb(&[], None).is_none());
    }

    /// Test réel (nécessite Internet) : cargo test -- --ignored --nocapture
    #[test]
    #[ignore]
    fn telecharge_les_taux_des_banques_centrales() {
        let banks = fetch(&crate::ecb::new_agent()).unwrap();
        for bank in &banks {
            let last = bank.changes.last().unwrap();
            println!(
                "OK   {} {:>6} % depuis le {} (données au {}, {} changements)",
                bank.code,
                last.1,
                last.0,
                bank.until,
                bank.changes.len() - 1
            );
        }
        assert_eq!(banks.len(), BANKS.len());
    }
}
