// Actualités économiques (v2.0) : flux publics des institutions elles-mêmes, dans leur langue.
// - BCE : communiqués, discours, entretiens, comptes rendus et publications statistiques ;
// - Eurostat : communiqués « Euro indicators » ;
// - Insee : publications conjoncturelles ;
// - Réserve fédérale : politique monétaire.
// Titre, date et lien seulement (et le résumé fourni par le flux) : la lecture se fait sur le site
// d'origine. Aucun flux de presse commerciale : pas d'accès officiel gratuit, et des droits.

use chrono::DateTime;
use serde::{Deserialize, Serialize};

use crate::xml::{attribute, elements, text_of};

/// Jours gardés, et articles par source au plus.
const KEPT_DAYS: i64 = 60;
const MAX_PER_SOURCE: usize = 40;
const MAX_SUMMARY: usize = 320;

struct Feed {
    source: &'static str,
    url: &'static str,
    /// Début obligatoire des liens de ce flux.
    site: &'static str,
}

const FEEDS: [Feed; 5] = [
    Feed {
        source: "ecb",
        url: "https://www.ecb.europa.eu/rss/press.html",
        site: "https://www.ecb.europa.eu/",
    },
    Feed {
        source: "ecb",
        url: "https://www.ecb.europa.eu/rss/statpress.html",
        site: "https://www.ecb.europa.eu/",
    },
    Feed {
        source: "eurostat",
        url: "https://ec.europa.eu/eurostat/en/search?p_p_id=estatsearchportlet_WAR_estatsearchportlet&p_p_lifecycle=2&p_p_state=maximized&p_p_mode=view&p_p_resource_id=atom&_estatsearchportlet_WAR_estatsearchportlet_collection=CAT_PREREL",
        site: "https://ec.europa.eu/eurostat/",
    },
    Feed {
        source: "insee",
        url: "https://www.insee.fr/fr/flux/3",
        site: "https://www.insee.fr/",
    },
    Feed {
        source: "fed",
        url: "https://www.federalreserve.gov/feeds/press_monetary.xml",
        site: "https://www.federalreserve.gov/",
    },
];

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Article {
    /// « ecb », « eurostat », « insee » ou « fed ».
    pub source: String,
    /// « policy », « prices », « activity », « jobs », « finance » ou « other ».
    pub topic: String,
    pub title: String,
    pub summary: String,
    pub link: String,
    /// Secondes Unix.
    pub at: i64,
}

/// Lit tous les flux. Une source en échec garde ses anciens articles (`known`).
pub fn fetch(
    agent: &ureq::Agent,
    known: &[Article],
    now: i64,
) -> Result<(Vec<Article>, Vec<String>), String> {
    let mut articles = Vec::new();
    let mut errors = Vec::new();
    let results: Vec<_> = std::thread::scope(|scope| {
        let tasks: Vec<_> = FEEDS
            .iter()
            .map(|feed| scope.spawn(move || get(agent, feed.url).map(|body| parse(feed, &body))))
            .collect();
        tasks
            .into_iter()
            .map(|task| {
                task.join()
                    .unwrap_or_else(|_| Err("lecture interrompue".into()))
            })
            .collect()
    });
    for (feed, result) in FEEDS.iter().zip(results) {
        match result {
            Ok(list) if !list.is_empty() => articles.extend(list),
            other => {
                let reason = other.err().unwrap_or_else(|| "flux vide".into());
                errors.push(format!("{} : {reason}", feed.source));
                articles.extend(known.iter().filter(|a| a.source == feed.source).cloned());
            }
        }
    }
    if articles.is_empty() {
        return Err(errors.join(" ; "));
    }
    Ok((arrange(articles, now), errors))
}

/// Du plus récent au plus ancien, sans doublon ni article ancien.
fn arrange(mut articles: Vec<Article>, now: i64) -> Vec<Article> {
    articles.retain(|a| a.at <= now + 86_400 && now - a.at < KEPT_DAYS * 86_400);
    articles.sort_by(|a, b| b.at.cmp(&a.at).then_with(|| a.link.cmp(&b.link)));
    let mut kept: Vec<Article> = Vec::new();
    for article in articles {
        let same_source = kept.iter().filter(|a| a.source == article.source).count();
        if same_source < MAX_PER_SOURCE && !kept.iter().any(|a| a.link == article.link) {
            kept.push(article);
        }
    }
    kept
}

fn get(agent: &ureq::Agent, url: &str) -> Result<String, String> {
    let mut response = agent
        .get(url)
        .call()
        .map_err(|e| format!("injoignable ({e})"))?;
    match response.status().as_u16() {
        200 => response
            .body_mut()
            .read_to_string()
            .map_err(|e| format!("réponse interrompue ({e})")),
        code => Err(format!("code HTTP {code}")),
    }
}

/// Lit un flux RSS (« item ») ou Atom (« entry »). Un élément incomplet est ignoré.
fn parse(feed: &Feed, body: &str) -> Vec<Article> {
    let tag = if body.contains("<entry") {
        "entry"
    } else {
        "item"
    };
    elements(body, tag)
        .filter_map(|(_, block)| {
            let title = text_of(block, "title")?;
            // RSS : <link>adresse</link> ; Atom : <link href="adresse"/>.
            let link = text_of(block, "link").or_else(|| {
                let (attributes, _) = elements(block, "link").next()?;
                attribute(attributes, "href")
            })?;
            // Double barre oblique dans les adresses de la BCE.
            let link = link.replace(".eu//", ".eu/");
            let date = text_of(block, "pubDate").or_else(|| text_of(block, "published"))?;
            let at = DateTime::parse_from_rfc2822(&date)
                .or_else(|_| DateTime::parse_from_rfc3339(&date))
                .ok()?
                .timestamp();
            let summary = text_of(block, "description")
                .or_else(|| text_of(block, "summary"))
                .filter(|text| *text != title)
                .map(|text| shorten(space_sentences(&text)))
                .unwrap_or_default();
            link.starts_with(feed.site).then(|| Article {
                source: feed.source.into(),
                topic: topic(&title, &link).into(),
                title,
                summary,
                link,
                at,
            })
        })
        .collect()
}

/// « saisonnières).Les prix » → « saisonnières). Les prix » : l'Insee colle parfois deux phrases.
/// Un sigle (« U.S.A ») n'est pas touché : il faut une minuscule ou une parenthèse avant le point.
fn space_sentences(text: &str) -> String {
    let mut spaced = String::with_capacity(text.len() + 4);
    let (mut before, mut last) = (' ', ' ');
    for c in text.chars() {
        if last == '.' && c.is_uppercase() && (before.is_lowercase() || before == ')') {
            spaced.push(' ');
        }
        spaced.push(c);
        (before, last) = (last, c);
    }
    spaced
}

fn shorten(text: String) -> String {
    if text.chars().count() <= MAX_SUMMARY {
        return text;
    }
    let cut: String = text.chars().take(MAX_SUMMARY).collect();
    let end = cut.rfind(' ').unwrap_or(cut.len());
    format!("{}…", cut[..end].trim_end_matches([',', ';', '.', '…']))
}

/// Thèmes, du plus précis au plus général : le premier qui a un mot du titre l'emporte.
const TOPICS: [(&str, &[&str]); 5] = [
    (
        "policy",
        &[
            "monetary policy",
            "fomc",
            "interest rate",
            "governing council",
            "meeting of",
            "discount rate",
            "wage tracker",
            "politique monétaire",
        ],
    ),
    (
        "prices",
        &[
            "inflation",
            "price",
            "prix",
            "labour cost",
            "coût du travail",
        ],
    ),
    (
        "jobs",
        &[
            "employment",
            "unemployment",
            "job",
            "chômage",
            "emploi",
            "salaire",
            "wage",
        ],
    ),
    (
        "finance",
        &[
            "debt",
            "deficit",
            "dette",
            "déficit",
            "bank",
            "monetary developments",
            "balance of payments",
            "investment position",
            "households and non-financial",
            "institutional sector",
            "fiscal",
            "crédit",
        ],
    ),
    (
        "activity",
        &[
            "gdp",
            "production",
            "retail",
            "trade",
            "industr",
            "economic outlook",
            "projections",
            "pib",
            "croissance",
            "climat",
            "consommation",
            "commerce",
            "conjoncture",
            "chiffre d’affaires",
            "créations d’entreprises",
            "confiance",
            "investissement",
            "logement",
            "construction",
        ],
    ),
];

fn topic(title: &str, link: &str) -> &'static str {
    // Rubriques de la BCE reconnues à leur adresse, plus sûres que les mots du titre.
    if link.contains("/monetary-policy-statement/") || link.contains("/accounts/") {
        return "policy";
    }
    let title = title.to_lowercase().replace('\'', "’");
    TOPICS
        .iter()
        .find(|(_, words)| words.iter().any(|word| title.contains(word)))
        .map_or("other", |(topic, _)| topic)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Extraits réels des flux, relevés le 23/12/2026.
    const ECB: &str = "<rss><channel><title>ECB</title><item><title> Euro area monthly balance \
        of payments: October 2026</title><link>https://www.ecb.europa.eu//press/stats/bop/2026/\
        html/ecb.bp261218~1f96d514d0.en.html</link><pubDate>Fri, 18 Dec 2026 10:00:00 +0100\
        </pubDate></item><item><title>Sans date</title></item></channel></rss>";
    const ATOM: &str = r#"<feed xmlns="http://www.w3.org/2005/Atom"><entry xmlns="x">
        <title>Annual inflation down to 3.7% in the euro area</title>
        <link rel="alternate" href="https://ec.europa.eu/eurostat/product?code=2-17122026-ap&amp;a=1"/>
        <id>x</id><published>2026-12-17T10:00:00Z</published>
        <summary type="html">&lt;p&gt;In November &amp;amp; after, inflation &lt; 4%&lt;/p&gt;</summary></entry></feed>"#;
    const FED: &str = "<item>\n<title>Federal Reserve issues FOMC statement</title>\n<link>\
        <![CDATA[https://www.federalreserve.gov/newsevents/pressreleases/monetary20261209a.htm]]>\
        </link>\n<description><![CDATA[Federal Reserve issues FOMC statement]]></description>\
        <pubDate><![CDATA[Wed, 9 Dec 2026 19:00:00 GMT]]></pubDate></item>";

    #[test]
    fn lit_les_trois_formes_de_flux() {
        let ecb = parse(&FEEDS[1], ECB);
        assert_eq!(ecb.len(), 1); // l'élément sans date est ignoré
        assert_eq!(
            ecb[0].title,
            "Euro area monthly balance of payments: October 2026"
        );
        assert!(ecb[0].link.starts_with("https://www.ecb.europa.eu/press/"));
        assert_eq!(
            (ecb[0].topic.as_str(), ecb[0].at),
            ("finance", 1_797_584_400)
        );

        let atom = parse(&FEEDS[2], ATOM);
        assert_eq!(atom[0].topic, "prices");
        assert!(atom[0].link.ends_with("ap&a=1"));
        assert_eq!(atom[0].summary, "In November & after, inflation < 4%");

        let fed = parse(&FEEDS[4], FED);
        assert_eq!(
            (fed[0].topic.as_str(), fed[0].summary.as_str()),
            ("policy", "")
        );
        // Un lien vers un autre site est refusé.
        assert!(parse(&FEEDS[0], FED).is_empty());
        assert!(parse(&FEEDS[0], "<html>erreur</html>").is_empty());
    }

    #[test]
    fn phrases_collees() {
        let of = |text| space_sentences(text);
        assert_eq!(
            of("(corrigées des saisons).Les prix reculent.À l'inverse, l'U.S.A. tient."),
            "(corrigées des saisons). Les prix reculent. À l'inverse, l'U.S.A. tient."
        );
        assert_eq!(
            of("En hausse de 0.3 %. Rien d'autre."),
            "En hausse de 0.3 %. Rien d'autre."
        );
    }

    #[test]
    fn themes_en_francais_et_en_anglais() {
        let of = |title| topic(title, "");
        assert_eq!(of("Euro area unemployment at 6.6%"), "jobs");
        assert_eq!(of("Production in construction down by 0.4%"), "activity");
        assert_eq!(
            of("En décembre 2026, le climat des affaires reste morose, tandis que l'emploi s’améliore"),
            "jobs"
        );
        assert_eq!(
            of("À la fin du troisième trimestre 2026, le ratio de dette publique"),
            "finance"
        );
        assert_eq!(
            of("En novembre 2026, le prix du pétrole se replie nettement"),
            "prices"
        );
        assert_eq!(of("ECB selects design for new euro notes"), "other");
        let link = "https://www.ecb.europa.eu/press/accounts/2026/html/x.html";
        assert_eq!(topic("Meeting of 28-29 October 2026", link), "policy");
    }

    #[test]
    fn tri_doublons_et_age() {
        let article = |at: i64, link: &str| Article {
            source: "ecb".into(),
            topic: "other".into(),
            title: "t".into(),
            summary: String::new(),
            link: link.into(),
            at,
        };
        let now = 1_800_000_000;
        let old = now - 61 * 86_400;
        let list = vec![
            article(now - 10, "a"),
            article(now - 5, "b"),
            article(now - 10, "a"),
            article(old, "c"),
        ];
        let links: Vec<_> = arrange(list, now).into_iter().map(|a| a.link).collect();
        assert_eq!(links, ["b", "a"]);
        assert!(shorten("mot ".repeat(200)).ends_with("mot…"));
    }

    /// Test réel (nécessite Internet) : cargo test -- --ignored --nocapture
    #[test]
    #[ignore]
    fn telecharge_les_actualites() {
        let now = chrono::Utc::now().timestamp();
        let (articles, errors) = fetch(&crate::ecb::new_agent(), &[], now).unwrap();
        assert!(errors.is_empty(), "{errors:?}");
        for source in ["ecb", "eurostat", "insee", "fed"] {
            let count = articles.iter().filter(|a| a.source == source).count();
            println!("OK   {source:<10} {count} articles");
            assert!(count > 0, "{source}");
        }
    }
}
