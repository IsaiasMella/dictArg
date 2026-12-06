//! Escribe en cifras los números que el modelo dejó en palabras.

use super::words::comparable_pieces;

/// Pasa a cifras los números que quedaron en palabras.
///
/// Está en el código porque el modelo lo hace a veces sí y a veces no. Quedan en palabras
/// "un" y "una", los nombres propios ("el barrio Once") y "mil gracias".
pub(super) fn numbers_to_digits(text: &str) -> String {
    let pieces = comparable_pieces(text);
    let is_number = |i: usize| pieces.get(i).is_some_and(|p| p.word.parse::<u64>().is_ok());
    let mut output = String::new();
    let mut copied_to = 0;

    for (i, piece) in pieces.iter().enumerate() {
        let Ok(value) = piece.word.parse::<u64>() else { continue };
        let following = pieces.get(i + 1);
        let until = following.map_or(text.len(), |p| p.start);
        let written = text[piece.start..until].trim_end_matches(|c: char| !c.is_alphanumeric());
        if !written.contains(char::is_alphabetic) {
            continue;
        }

        let after = following.map_or("", |p| p.word.as_str());
        let before = text[..piece.start].trim_end_matches([' ', '¿', '¡', '"', '«', '(', '-']);
        let starts_sentence = before.is_empty() || before.ends_with(['.', '?', '!', '…', ':', '\n']);
        let proper_noun = written.starts_with(char::is_uppercase) && !starts_sentence;
        // "uno, dos" y "una o dos" son números; "una casa" y "uno de ellos" no.
        let article = match written.to_lowercase().as_str() {
            "uno" if is_number(i + 1) => false,
            "un" | "una" | "uno" => !(matches!(after, "o" | "y" | "a") && is_number(i + 2)),
            _ => false,
        };
        let set_phrase =
            written == "mil" && matches!(after, "gracias" | "disculpas" | "perdones" | "veces");
        if proper_noun || article || set_phrase {
            continue;
        }

        output.push_str(&text[copied_to..piece.start]);
        output.push_str(&write_number(value));
        copied_to = piece.start + written.len();
    }

    output.push_str(&text[copied_to..]);
    output
}

/// "15.000", "2 millones". De cuatro cifras va sin punto, que es como se escriben los años.
fn write_number(value: u64) -> String {
    const MILLION: u64 = 1_000_000;
    if value == MILLION {
        return "1 millón".to_string();
    }
    if value > 0 && value.is_multiple_of(MILLION) {
        return format!("{} millones", write_number(value / MILLION));
    }

    let digits = value.to_string();
    if digits.len() < 5 {
        return digits;
    }
    let mut output = String::new();
    for (i, digit) in digits.chars().enumerate() {
        if i > 0 && (digits.len() - i).is_multiple_of(3) {
            output.push('.');
        }
        output.push(digit);
    }
    output
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn writes_every_number_in_digits() {
        for (text, expected) in [
            ("Lo revisan cuatro personas y sale quince mil pesos.", "Lo revisan 4 personas y sale 15.000 pesos."),
            ("Tres personas, treinta y seis cuotas.", "3 personas, 36 cuotas."),
            ("En dos mil veintiséis fueron mil quinientos.", "En 2026 fueron 1500."),
            ("Son dos millones, o un millón.", "Son 2 millones, o 1 millón."),
            ("Uno, dos, tres. Una o dos veces.", "1, 2, 3. 1 o 2 veces."),
            ("A las seis y media.", "A las 6 y media."),
        ] {
            assert_eq!(numbers_to_digits(text), expected);
        }
    }

    #[test]
    fn keeps_words_that_are_not_quantities() {
        for text in [
            "Una casa y uno de ellos.",
            "Vive en el barrio Once.",
            "Che, mil gracias.",
            "Primero esto, segundo aquello.",
            "El 11/02/2026 a las 6:30 por $1.500, 2,5 millones y N.º 5.",
            "",
        ] {
            assert_eq!(numbers_to_digits(text), text);
        }
    }
}
