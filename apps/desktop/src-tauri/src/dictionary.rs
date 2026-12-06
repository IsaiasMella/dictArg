//! El diccionario del usuario: qué palabras se le mandan a Deepgram como pista y el
//! reemplazo de las que suelen salir mal.

use std::ops::Range;

#[derive(serde::Deserialize)]
pub struct Term {
    /// Cómo hay que escribirlo.
    pub term: String,
    /// Cómo suele salir mal.
    pub confusions: Vec<String>,
}

/// Los topes de Deepgram. Si se pasa el de tokens, rechaza el pedido entero.
const MAX_HINTS: usize = 100;
const MAX_TOKENS: usize = 500;

/// Los términos que entran en un pedido, en el orden en que llegan.
///
/// Deepgram no dice cómo cuenta los tokens. Uno cada dos letras es una estimación alta
/// a propósito; si igual se pasa, `stt.rs` reintenta sin pistas.
pub fn hints(terms: &[Term]) -> Vec<&str> {
    let mut budget = MAX_TOKENS;
    terms
        .iter()
        .map(|t| t.term.trim())
        .filter(|t| !t.is_empty())
        .filter(|t| {
            let cost = t.chars().count() / 2 + 1;
            let fits = cost <= budget;
            if fits {
                budget -= cost;
            }
            fits
        })
        .take(MAX_HINTS)
        .collect()
}

/// Cambia cada confusión por su término, sin mirar mayúsculas, tildes, comas ni guiones.
///
/// Se puede aplicar dos veces sobre el mismo texto: lo que ya está bien escrito se
/// saltea, así "Wispr" → "Wispr Flow" no termina en "Wispr Flow Flow".
pub fn correct(text: &str, terms: &[Term]) -> String {
    // (palabras a buscar, reemplazo). Sin reemplazo = ya está bien escrito.
    let mut rules: Vec<(Vec<String>, Option<&str>)> = Vec::new();
    for t in terms {
        for confusion in &t.confusions {
            rules.push((keys_of(confusion), Some(t.term.trim())));
        }
        rules.push((keys_of(&t.term), None));
    }
    rules.retain(|(targets, _)| !targets.is_empty());
    // Primero las más largas; a igual largo, los reemplazos.
    rules.sort_by_key(|(targets, replacement)| {
        let letters: usize = targets.iter().map(String::len).sum();
        (std::cmp::Reverse((targets.len(), letters)), replacement.is_none())
    });

    let words = words(text);
    let mut output = String::with_capacity(text.len());
    let mut copied = 0;
    let mut i = 0;
    while i < words.len() {
        let rule = rules.iter().find(|(targets, _)| matches_at(text, &words[i..], targets));
        let Some((targets, replacement)) = rule else {
            i += 1;
            continue;
        };
        if let Some(replacement) = replacement {
            output.push_str(&text[copied..words[i].0.start]);
            output.push_str(replacement);
            copied = words[i + targets.len() - 1].0.end;
        }
        i += targets.len();
    }
    output.push_str(&text[copied..]);
    output
}

fn matches_at(text: &str, words: &[(Range<usize>, String)], targets: &[String]) -> bool {
    words.len() >= targets.len()
        && targets.iter().zip(words).all(|(target, (_, key))| target == key)
        && words[..targets.len()]
            .windows(2)
            .all(|pair| joins(&text[pair[0].0.end..pair[1].0.start]))
}

/// Si lo que hay entre dos palabras permite leerlas juntas. Un punto sólo une cuando va
/// pegado, como en "Node.js": si no, es el fin de la oración.
fn joins(separator: &str) -> bool {
    separator.chars().all(|c| matches!(c, ' ' | ',' | '-')) || !separator.contains(char::is_whitespace)
}

fn keys_of(text: &str) -> Vec<String> {
    words(text).into_iter().map(|(_, key)| key).collect()
}

/// Cada palabra con su lugar en el texto, en minúsculas y sin tildes.
fn words(text: &str) -> Vec<(Range<usize>, String)> {
    let mut list: Vec<(Range<usize>, String)> = Vec::new();
    for (i, c) in text.char_indices() {
        // Los símbolos distinguen "C" de "C++" y de "C#".
        if !c.is_alphanumeric() && !matches!(c, '+' | '#' | '&' | '@' | '$' | '%') {
            continue;
        }
        let end = i + c.len_utf8();
        let letters = c.to_lowercase().map(|l| crate::polish::strip_accent(l).unwrap_or(l));
        match list.last_mut() {
            Some((range, key)) if range.end == i => {
                range.end = end;
                key.extend(letters);
            }
            _ => list.push((i..end, letters.collect())),
        }
    }
    list
}

#[cfg(test)]
mod tests {
    use super::*;

    fn t(term: &str, confusions: &[&str]) -> Term {
        Term {
            term: term.into(),
            confusions: confusions.iter().map(|c| c.to_string()).collect(),
        }
    }

    #[test]
    fn corrects_despite_accents_commas_or_hyphens() {
        for (term, confusion, text, expected) in [
            ("PostgreSQL", "Postgres QL", "Uso postgres ql hoy.", "Uso PostgreSQL hoy."),
            ("PostgreSQL", "Postgres QL", "Uso Postgres, QL.", "Uso PostgreSQL."),
            ("Wispr Flow", "whisper flow", "Abrí Whisper-Flow.", "Abrí Wispr Flow."),
            ("Joaco", "Yóaco", "Vino Yoaco.", "Vino Joaco."),
            ("Joaquín", "Joaquin", "Vino joaquin.", "Vino Joaquín."),
            ("Node.js", "node js", "Con node js y Node.js.", "Con Node.js y Node.js."),
            ("C++", "ce más más", "Sé C y ce más más.", "Sé C y C++."),
        ] {
            assert_eq!(correct(text, &[t(term, &[confusion])]), expected);
        }
    }

    #[test]
    fn leaves_partial_words_and_sentence_breaks_alone() {
        let terms = [t("dictArg", &["dictar"]), t("Web3", &["web tres"]), t("Año", &["ano"])];
        for text in ["Voy a dictarte algo.", "Está en la web. Tres personas.", "Pasó un año.", "", "¿?"] {
            assert_eq!(correct(text, &terms), text);
        }
    }

    #[test]
    fn is_idempotent() {
        let terms = [t("Wispr Flow", &["wispr"]), t("Flow", &["flou"])];
        let once = correct("Uso wispr y Wispr Flow, no flou.", &terms);
        assert_eq!(once, "Uso Wispr Flow y Wispr Flow, no Flow.");
        assert_eq!(correct(&once, &terms), once);
    }

    #[test]
    fn hints_stay_within_limits() {
        let long_terms: Vec<_> = (0..100).map(|i| t(&format!("{i:03}{}", "x".repeat(77)), &[])).collect();
        let fitting = hints(&long_terms);
        assert_eq!(fitting.len(), 12);
        assert!(fitting[0].starts_with("000"));

        let short_terms: Vec<_> = (0..200).map(|_| t("ab", &[])).collect();
        assert_eq!(hints(&short_terms).len(), 100);
    }
}
