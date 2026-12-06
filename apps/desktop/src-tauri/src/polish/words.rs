//! Lleva un texto a palabras que se puedan comparar.
//!
//! El formateo tiene permitido escribir "veinticinco" como "25", "primero" como "1.º" y
//! armar una lista con "- " o "1.". Comparando palabra por palabra, eso parecería texto
//! nuevo. Por eso los dos lados se llevan a una forma única: los cardinales a su cifra
//! ("25") y los ordinales a la cifra con "º" ("1º"). Son formas distintas a propósito:
//! "primero" no es "1".

use super::numbers::{ordinal, read_number};

/// Un pedazo del texto antes de juntar los números dichos en palabras.
enum Token {
    Word(String),
    Cardinal(u64),
    Ordinal(u64),
    /// Un signo que marca una pausa: coma, punto, signos de pregunta... Corta un
    /// número dicho en palabras ("treinta, y seis" no es 36) y dice que dos números
    /// no venían seguidos ("veinte, treinta" no es un año).
    Pause,
}

/// Una palabra comparable, y si en el texto había una pausa justo antes.
pub(super) struct Piece {
    pub(super) word: String,
    pub(super) pause_before: bool,
    /// Dónde empieza en el texto original, en bytes.
    pub(super) start: usize,
}

/// Las palabras de un texto en su forma comparable. Un salto de renglón cuenta como pausa.
pub(super) fn comparable_pieces(text: &str) -> Vec<Piece> {
    let mut output = Vec::new();
    for line in text.lines() {
        let line = strip_list_marker(line);
        // `line` es un pedazo de `text`: la resta es su posición adentro.
        let base = line.as_ptr() as usize - text.as_ptr() as usize;
        let mut tokens = tokenize(line, base);
        tokens.insert(0, (Token::Pause, base));
        output.extend(merge_numbers(tokens));
    }
    output
}

/// Cuántas letras y cifras tiene un texto en su forma comparable.
pub(super) fn comparable_length(text: &str) -> usize {
    comparable_pieces(text)
        .iter()
        .map(|piece| piece.word.chars().count())
        .sum()
}

#[cfg(test)]
pub(super) fn comparable_words(text: &str) -> Vec<String> {
    comparable_pieces(text).into_iter().map(|piece| piece.word).collect()
}

/// Para fijar en los tests qué es una palabra.
#[cfg(test)]
fn words(text: &str) -> Vec<String> {
    let mut output = Vec::new();
    let mut current = String::new();

    for c in text.to_lowercase().chars() {
        match strip_accent(c) {
            Some(letter) => current.push(letter),
            // Cualquier otra cosa —espacio, coma, punto, guion— separa palabras.
            None => {
                if !current.is_empty() {
                    output.push(std::mem::take(&mut current));
                }
            }
        }
    }

    if !current.is_empty() {
        output.push(current);
    }
    output
}

/// La letra sin tilde, o `None` si el carácter separa palabras.
///
/// La eñe **no** se pisa contra la ene: colapsarlas dejaría pasar un "año" convertido en
/// "ano".
pub fn strip_accent(c: char) -> Option<char> {
    match c {
        'á' | 'à' | 'ä' | 'â' => Some('a'),
        'é' | 'è' | 'ë' | 'ê' => Some('e'),
        'í' | 'ì' | 'ï' | 'î' => Some('i'),
        'ó' | 'ò' | 'ö' | 'ô' => Some('o'),
        'ú' | 'ù' | 'ü' | 'û' => Some('u'),
        c if c.is_alphanumeric() => Some(c),
        _ => None,
    }
}

fn is_pause(c: char) -> bool {
    matches!(c, ',' | ';' | '.' | ':' | '?' | '!' | '…' | '¿' | '¡' | '(' | ')')
}

/// Saca el marcador de lista del principio de un renglón: "- ", "* ", "• ",
/// "1. " o "1) ". Un "1.º" no es marcador: es un ordinal y se queda.
fn strip_list_marker(line: &str) -> &str {
    let line = line.trim_start();

    for bullet in ['-', '*', '•', '–', '—'] {
        if let Some(rest) = line.strip_prefix(bullet) {
            if rest.is_empty() || rest.starts_with(char::is_whitespace) {
                return rest;
            }
        }
    }

    let digits = line.chars().take_while(char::is_ascii_digit).count();
    if digits > 0 {
        let rest = &line[digits..];
        if let Some(after) = rest.strip_prefix('.').or_else(|| rest.strip_prefix(')')) {
            if after.is_empty() || after.starts_with(char::is_whitespace) {
                return after;
            }
        }
    }

    line
}

/// Sufijos que convierten una cifra en ordinal: "1.er", "1ra", "2do", "4to"...
const ORDINAL_SUFFIXES: [&str; 14] = [
    "er", "ero", "ra", "ro", "do", "da", "to", "ta", "vo", "va", "no", "na", "mo", "ma",
];

/// Parte un renglón en palabras y cifras, cada una con su posición en el texto. `base` es la
/// posición del renglón.
///
/// Las cifras se leen enteras, con el separador de miles ("1.500") y el indicador de ordinal
/// ("1º", "1.º", "1°", "1.er").
fn tokenize(line: &str, base: usize) -> Vec<(Token, usize)> {
    // Una minúscula por carácter, para que las posiciones coincidan con el original.
    let (positions, chars): (Vec<usize>, Vec<char>) = line
        .char_indices()
        .map(|(byte, c)| (base + byte, c.to_lowercase().next().unwrap_or(c)))
        .unzip();
    let mut output = Vec::new();
    let mut i = 0;

    while i < chars.len() {
        let c = chars[i];
        let here = positions[i];

        if c.is_ascii_digit() {
            let mut digits = String::new();
            while i < chars.len() && chars[i].is_ascii_digit() {
                digits.push(chars[i]);
                i += 1;
            }
            // Separador de miles: un punto seguido de exactamente tres dígitos.
            while chars.get(i) == Some(&'.')
                && chars
                    .get(i + 1..i + 4)
                    .is_some_and(|three| three.iter().all(char::is_ascii_digit))
                && !chars.get(i + 4).is_some_and(char::is_ascii_digit)
            {
                digits.extend(&chars[i + 1..i + 4]);
                i += 4;
            }

            // Un número que no entra en u64 no es un número que alguien dicte:
            // queda como palabra y la comparación es literal.
            let Ok(value) = digits.parse::<u64>() else {
                output.push((Token::Word(digits), here));
                continue;
            };

            // El indicador de ordinal, con el punto abreviativo opcional delante.
            let suffix_start = if chars.get(i) == Some(&'.') { i + 1 } else { i };
            if matches!(chars.get(suffix_start), Some('º' | 'ª' | '°')) {
                output.push((Token::Ordinal(value), here));
                i = suffix_start + 1;
                continue;
            }
            let letters: String = chars[suffix_start..]
                .iter()
                .take_while(|c| c.is_alphabetic())
                .collect();
            if ORDINAL_SUFFIXES.contains(&letters.as_str()) {
                output.push((Token::Ordinal(value), here));
                i = suffix_start + letters.chars().count();
                continue;
            }

            output.push((Token::Cardinal(value), here));
            continue;
        }

        if let Some(letter) = strip_accent(c) {
            let mut word = String::from(letter);
            i += 1;
            while let Some(following) = chars.get(i).copied().and_then(strip_accent) {
                word.push(following);
                i += 1;
            }

            // La abreviatura de "número": "nº" y "nro" llegan enteras; "n.º", "n°"
            // y "n.°" llegan como "n" seguida de signos que acá se consumen. "no"
            // queda afuera a propósito: es una palabra.
            let word = match word.as_str() {
                "nº" | "nro" => "numero".to_string(),
                "n" => {
                    let suffix_start = if chars.get(i) == Some(&'.') { i + 1 } else { i };
                    if matches!(chars.get(suffix_start), Some('º' | '°')) {
                        i = suffix_start + 1;
                        "numero".to_string()
                    } else {
                        word
                    }
                }
                _ => word,
            };

            output.push((Token::Word(word), here));
            continue;
        }

        // Cualquier otra cosa —espacio, signo, "$", "%", ":"— separa, y los signos
        // de pausa además quedan anotados.
        if is_pause(c) && !matches!(output.last(), Some((Token::Pause, _))) {
            output.push((Token::Pause, here));
        }
        i += 1;
    }

    output
}

/// Junta los números dichos en palabras ("treinta y cinco" → "35") y pasa los ordinales a su
/// forma comparable ("primera" → "1º").
fn merge_numbers(tokens: Vec<(Token, usize)>) -> Vec<Piece> {
    let mut output = Vec::new();
    let mut pause = false;
    let mut i = 0;

    while i < tokens.len() {
        let (token, start) = &tokens[i];
        let (word, used) = match token {
            Token::Pause => {
                pause = true;
                i += 1;
                continue;
            }
            Token::Ordinal(value) => (format!("{value}º"), 1),
            Token::Word(p) if ordinal(p).is_some() => {
                (format!("{}º", ordinal(p).unwrap_or_default()), 1)
            }
            Token::Cardinal(_) | Token::Word(_) => {
                // Lo que sigue hasta el primer ordinal, pausa o el final. Las cifras
                // entran también: "20 mil" y "2 millones" son un solo número.
                let run: Vec<String> = tokens[i..]
                    .iter()
                    .map_while(|(token, _)| match token {
                        Token::Word(p) => Some(p.clone()),
                        Token::Cardinal(value) => Some(value.to_string()),
                        _ => None,
                    })
                    // El número más largo que se dice no llega a veinte palabras.
                    .take(20)
                    .collect();
                let views: Vec<&str> = run.iter().map(String::as_str).collect();

                match read_number(&views) {
                    Some((value, used)) => (value.to_string(), used),
                    None => (run[0].clone(), 1),
                }
            }
        };

        // Cada pieza se lleva la pausa que tenía antes, y la pausa se consume.
        output.push(Piece { word, pause_before: std::mem::take(&mut pause), start: *start });
        i += used;
    }

    output
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn splits_words_ignoring_punctuation_and_case() {
        assert_eq!(words("Hola, ¿qué tal?"), vec!["hola", "que", "tal"]);
        assert_eq!(words("uno—dos/tres"), vec!["uno", "dos", "tres"]);
        assert_eq!(words("   "), Vec::<String>::new());
        assert_eq!(words(""), Vec::<String>::new());
    }

    #[test]
    fn strips_accents_but_not_the_enie() {
        // Formatear puede agregar una tilde: "esta" y "está" son la misma palabra
        // para esta comparación.
        assert_eq!(words("está"), words("esta"));
        // La eñe no: si se colapsara contra la ene, un "año" convertido en "ano"
        // pasaría como si nada.
        assert_ne!(words("año"), words("ano"));
    }

    #[test]
    fn spoken_and_written_ordinals_match() {
        for written in ["1º", "1.º", "1°", "1.er", "1ra", "1ª"] {
            assert_eq!(comparable_words(written), vec!["1º"], "{written}");
        }
        for said in ["primero", "primera", "primer", "primeros"] {
            assert_eq!(comparable_words(said), vec!["1º"], "{said}");
        }
        assert_eq!(comparable_words("tercer"), comparable_words("3.º"));
    }

    #[test]
    fn merges_spoken_numbers() {
        assert_eq!(comparable_words("seis"), vec!["6"]);
        assert_eq!(comparable_words("veinticinco"), vec!["25"]);
        assert_eq!(comparable_words("veintidós"), vec!["22"]);
        assert_eq!(comparable_words("treinta y cinco"), vec!["35"]);
        assert_eq!(comparable_words("ciento treinta y cinco"), vec!["135"]);
        assert_eq!(comparable_words("dos mil veinticuatro"), vec!["2024"]);
        assert_eq!(comparable_words("mil quinientos"), vec!["1500"]);
        assert_eq!(comparable_words("doscientas"), vec!["200"]);
        assert_eq!(comparable_words("un millón trescientos mil"), vec!["1300000"]);
    }

    #[test]
    fn reads_thousands_separators() {
        assert_eq!(comparable_words("1.500"), vec!["1500"]);
        assert_eq!(comparable_words("1.300.000"), vec!["1300000"]);
        // Un punto final no es separador de miles.
        assert_eq!(comparable_words("en 2024."), vec!["en", "2024"]);
    }

    #[test]
    fn does_not_merge_two_numbers() {
        assert_eq!(comparable_words("cinco seis"), vec!["5", "6"]);
        // La "y" sólo une decena y unidad; entre dos unidades es una palabra.
        assert_eq!(comparable_words("seis y siete"), vec!["6", "y", "7"]);
    }

    #[test]
    fn strips_list_markers() {
        assert_eq!(comparable_words("- Banana"), vec!["banana"]);
        assert_eq!(comparable_words("* Banana"), vec!["banana"]);
        assert_eq!(comparable_words("• Banana"), vec!["banana"]);
        assert_eq!(comparable_words("1. Banana"), vec!["banana"]);
        assert_eq!(comparable_words("2) Papas"), vec!["papas"]);
        // A mitad de renglón un número es un número, y "1.º" es un ordinal.
        assert_eq!(comparable_words("compré 2. Nada más"), vec!["compre", "2", "nada", "mas"]);
        assert_eq!(comparable_words("1.º puesto"), vec!["1º", "puesto"]);
    }

    #[test]
    fn a_leading_zero_is_the_same_number() {
        assert_eq!(comparable_words("02"), vec!["2"]);
        assert_eq!(comparable_words("11/02/26"), vec!["11", "2", "26"]);
    }

    #[test]
    fn a_pause_splits_a_spoken_number() {
        assert_eq!(comparable_words("treinta y seis"), vec!["36"]);
        assert_eq!(comparable_words("treinta, y seis"), vec!["30", "y", "6"]);
    }

    #[test]
    fn records_pauses_and_lines() {
        let pieces = comparable_pieces("hola, veinte treinta
chau");
        let pauses: Vec<(&str, bool)> =
            pieces.iter().map(|p| (p.word.as_str(), p.pause_before)).collect();
        assert_eq!(
            pauses,
            vec![("hola", true), ("20", true), ("30", false), ("chau", true)]
        );
    }

    #[test]
    fn the_number_abbreviation_is_a_word() {
        for written in ["N.º 5", "N.° 5", "Nº 5", "N° 5", "Nro. 5"] {
            assert_eq!(comparable_words(written), vec!["numero", "5"], "{written}");
        }
        assert_eq!(comparable_words("número 5"), vec!["numero", "5"]);
    }

    #[test]
    fn is_not_the_number_abbreviation() {
        // "no" es una palabra, y una "n" suelta sigue siendo una "n".
        assert_eq!(comparable_words("no"), vec!["no"]);
        assert_eq!(comparable_words("la n y la m"), vec!["la", "n", "y", "la", "m"]);
    }
}
