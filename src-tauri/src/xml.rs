// Lecture minimale de XML : flux d'actualités (press.rs) et fichier Excel de la BCE
// (projections.rs). Assez pour des fichiers réguliers ; un document inattendu donne peu ou pas
// d'éléments, jamais une erreur.

/// Éléments `tag`, dans l'ordre : (attributs, contenu). « <c r="B1"/> » : contenu vide.
pub fn elements<'a>(body: &'a str, tag: &str) -> impl Iterator<Item = (&'a str, &'a str)> + 'a {
    let (open, close) = (format!("<{tag}"), format!("</{tag}>"));
    let mut rest = body;
    std::iter::from_fn(move || loop {
        let start = rest.find(&open)?;
        rest = &rest[start + open.len()..];
        // « <item » mais pas « <items ».
        if !rest.starts_with(['>', '/', ' ', '\n', '\r', '\t']) {
            continue;
        }
        let head = rest.find('>')?;
        let attributes = &rest[..head];
        rest = &rest[head + 1..];
        if let Some(attributes) = attributes.strip_suffix('/') {
            return Some((attributes, ""));
        }
        let end = rest.find(&close)?;
        let content = &rest[..end];
        rest = &rest[end + close.len()..];
        return Some((attributes, content));
    })
}

/// Valeur d'un attribut (« href »), entités décodées.
pub fn attribute(attributes: &str, name: &str) -> Option<String> {
    let marker = format!("{name}=\"");
    // « r= » ne doit pas trouver « attr= ».
    let start = attributes
        .match_indices(&marker)
        .find(|(i, _)| *i == 0 || attributes[..*i].ends_with(|c: char| c.is_ascii_whitespace()))?;
    let value = &attributes[start.0 + marker.len()..];
    Some(unescape(&value[..value.find('"')?]))
}

/// Texte du premier élément `tag` : ni CDATA, ni balises, ni entités. None s'il est vide.
pub fn text_of(block: &str, tag: &str) -> Option<String> {
    let (_, content) = elements(block, tag).next()?;
    let content = content.trim();
    let content = content
        .strip_prefix("<![CDATA[")
        .and_then(|c| c.strip_suffix("]]>"))
        .unwrap_or(content);
    // Deux passages : les résumés Atom contiennent du HTML lui-même échappé.
    let plain = unescape(&without_tags(&unescape(&without_tags(content))));
    let text = plain.split_whitespace().collect::<Vec<_>>().join(" ");
    (!text.is_empty()).then_some(text)
}

fn without_tags(text: &str) -> String {
    let mut plain = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(start) = rest.find('<') {
        plain.push_str(&rest[..start]);
        let after = &rest[start + 1..];
        // « < 2 % » n'est pas une balise.
        let is_tag = after.starts_with(|c: char| c.is_ascii_alphabetic() || c == '/' || c == '!');
        match after.find('>').filter(|_| is_tag) {
            Some(end) => {
                plain.push(' ');
                rest = &after[end + 1..];
            }
            None => {
                plain.push('<');
                rest = after;
            }
        }
    }
    plain.push_str(rest);
    plain
}

pub fn unescape(text: &str) -> String {
    let mut plain = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(start) = rest.find('&') {
        plain.push_str(&rest[..start]);
        rest = &rest[start..];
        let end = rest
            .char_indices()
            .take(12)
            .find(|(_, c)| *c == ';')
            .map(|(i, _)| i);
        let decoded = end.and_then(|end| Some((entity(&rest[1..end])?, end + 1)));
        let (c, length) = decoded.unwrap_or(('&', 1));
        plain.push(c);
        rest = &rest[length..];
    }
    plain.push_str(rest);
    plain
}

fn entity(name: &str) -> Option<char> {
    Some(match name {
        "amp" => '&',
        "lt" => '<',
        "gt" => '>',
        "quot" => '"',
        "apos" => '\'',
        "nbsp" => ' ',
        _ => {
            let number = name.strip_prefix('#')?;
            let code = match number.strip_prefix('x') {
                Some(hex) => u32::from_str_radix(hex, 16).ok()?,
                None => number.parse().ok()?,
            };
            char::from_u32(code)?
        }
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn elements_vides_attributs_et_entites() {
        let xml = r#"<cols/><c r="A1" s="4"/><c r="B1" t="s"><v>12</v></c><col r="x">non</col>"#;
        let cells: Vec<_> = elements(xml, "c").collect();
        assert_eq!(cells.len(), 2);
        assert_eq!(
            (attribute(cells[0].0, "r").unwrap().as_str(), cells[0].1),
            ("A1", "")
        );
        assert_eq!(attribute(cells[1].0, "t").as_deref(), Some("s"));
        assert_eq!(attribute(r#" attr="1" r="2""#, "r").as_deref(), Some("2"));
        assert_eq!(text_of(cells[1].1, "v").as_deref(), Some("12"));
        assert_eq!(
            unescape("a &amp; b &#233; &#xe9; &x; & c"),
            "a & b é é &x; & c"
        );
        assert!(elements("<item><title>jamais fermé", "item")
            .next()
            .is_none());
    }
}
