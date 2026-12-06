//! Decide si lo que contestó el modelo se puede pegar.

use super::compare::compare;
use super::digits::numbers_to_digits;
use super::prompt::strip_tags;
use super::repair::repair;
use super::voseo::restore_voseo;
use super::words::{comparable_length, comparable_pieces};
use super::{failure, Failure};

#[derive(Debug)]
pub(super) struct Reviewed {
    pub(super) text: String,
    /// Si alguna oración volvió a como se dictó.
    pub(super) repaired: bool,
}

pub(super) fn review(raw: &str, answer: &str) -> Result<Reviewed, Failure> {
    let cleaned = restore_voseo(raw, &strip_wrapping_quotes(strip_tags(answer).trim()));

    // Un modelo que devuelve vacío no está formateando nada: mejor el crudo.
    if cleaned.is_empty() {
        return Err(failure("respuesta_vacia", "respuesta vacía"));
    }

    if let Some(reason) = looks_wrong(raw, &cleaned) {
        return Err(failure("respuesta_rara", reason));
    }

    let Some(reason) = problem(raw, &cleaned) else {
        return Ok(Reviewed { text: numbers_to_digits(&cleaned), repaired: false });
    };

    // Un error no tira abajo el dictado entero: vuelve al crudo sólo la oración que lo
    // tiene. Lo que sale pasa otra vez por las mismas guardas.
    match repair(raw, &cleaned) {
        Some(text) if looks_wrong(raw, &text).is_none() && problem(raw, &text).is_none() => {
            Ok(Reviewed { text: numbers_to_digits(&text), repaired: true })
        }
        _ => Err(reason),
    }
}

fn problem(raw: &str, formatted: &str) -> Option<Failure> {
    compare(&comparable_pieces(raw), &comparable_pieces(formatted)).err()
}

/// Frases con las que un modelo se planta en vez de trabajar.
const REFUSALS: [&str; 12] = [
    "lo siento",
    "lo lamento",
    "no puedo ayudar",
    "no puedo asistir",
    "no puedo procesar",
    "no puedo continuar",
    "no puedo cumplir",
    "no estoy en condiciones de",
    "como modelo de lenguaje",
    "i'm sorry",
    "i cannot",
    "i can't help",
];

/// Detecta las fallas ruidosas: negarse, contestar o resumir.
///
/// El prompt le pide al modelo que se porte bien; esto verifica que lo haya hecho. Ante la
/// duda gana el texto crudo: un dictado sin puntuar es una molestia, un dictado reemplazado
/// por la excusa del modelo es trabajo perdido.
fn looks_wrong(raw: &str, formatted: &str) -> Option<String> {
    let said = raw.trim().to_lowercase();
    let returned = formatted.trim().to_lowercase();

    // Alguien puede dictar "lo siento mucho, no pude llegar a la reunión". Lo que delata al
    // modelo es que la disculpa aparezca en la vuelta sin estar en la ida.
    if let Some(phrase) = REFUSALS
        .iter()
        .find(|f| returned.starts_with(**f) && !said.starts_with(**f))
    {
        return Some(format!("el modelo respondió en vez de formatear: «{phrase}…»"));
    }

    // Formatear saca muletillas y agrega puntuación: el largo se mueve poco.
    // Un texto que se achicó a la mitad no fue formateado, fue reemplazado o
    // resumido. Se mide sólo cuando hay material suficiente, porque en un dictado
    // de tres palabras cualquier proporción se dispara.
    //
    // Se mide sobre la forma comparable y no sobre el texto tal cual: escribir los
    // números en cifras achica mucho sin sacar nada ("veinte veintiséis" son 17
    // letras, "2026" son 4). Normalizados, los dos lados dicen "2026" y lo único que
    // achica es borrar.
    let raw_length = comparable_length(raw);
    let new_length = comparable_length(formatted);

    if raw_length >= 40 {
        let ratio = new_length as f32 / raw_length as f32;
        if !(0.5..=1.6).contains(&ratio) {
            return Some(format!(
                "el texto cambió demasiado de tamaño ({raw_length} -> {new_length} letras y cifras)"
            ));
        }
    }

    None
}

/// Saca las comillas que algunos modelos ponen alrededor de la respuesta.
///
/// El prompt las prohíbe, pero cuando aparecen se pegan literalmente en el
/// documento de la persona, y eso se ve como un error del producto.
fn strip_wrapping_quotes(text: &str) -> String {
    let pairs = [('"', '"'), ('«', '»'), ('“', '”'), ('\'', '\'')];
    for (open, close) in pairs {
        if text.starts_with(open) && text.ends_with(close) && text.chars().count() > 2 {
            let inner: String = {
                let mut chars = text.chars();
                chars.next();
                chars.next_back();
                chars.collect()
            };
            // Sólo si adentro no hay otra comilla del mismo par: si la hay, las
            // de los extremos son parte de lo que se dictó.
            if !inner.contains(open) && !inner.contains(close) {
                return inner.trim().to_string();
            }
        }
    }
    text.to_string()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::polish::compare::added_word;
    use crate::polish::prompt::SYSTEM;

    #[test]
    fn discards_a_model_refusal() {
        let dictation = "Escuchame, necesito que revisemos el tema del backend porque \
            no me está cerrando la cuenta de lo que sale por mes, y además quiero \
            que veamos lo de las cuotas por usuario antes de salir.";
        let answer = "Lo siento, pero no puedo ayudar con eso.";

        assert!(looks_wrong(dictation, answer).is_some());
    }

    #[test]
    fn discards_a_summary() {
        let dictation = "Che, mañana tengo que pasar por el banco, después por la \
            farmacia, y a la tarde llamar al contador para lo de la factura.";
        let summary = "Tengo trámites mañana.";

        assert!(looks_wrong(dictation, summary).is_some());
    }

    #[test]
    fn accepts_normal_formatting() {
        let raw = "eh bueno lo que pasa es que este el tema del portapapeles me \
            está rompiendo bastante entonces habría que ver si lo podemos arreglar";
        let clean = "Lo que pasa es que el tema del portapapeles me está rompiendo \
            bastante, entonces habría que ver si lo podemos arreglar.";

        assert_eq!(looks_wrong(raw, clean), None);
    }

    #[test]
    fn keeps_a_real_apology() {
        let raw = "lo siento mucho no pude llegar a la reunión de ayer porque se \
            me complicó con el tema del auto y no llegaba de ninguna manera";
        let clean = "Lo siento mucho, no pude llegar a la reunión de ayer porque se \
            me complicó con el tema del auto y no llegaba de ninguna manera.";

        assert_eq!(looks_wrong(raw, clean), None);
    }

    #[test]
    fn strips_quotes_around_the_answer() {
        assert_eq!(strip_wrapping_quotes("\"Hola, qué tal.\""), "Hola, qué tal.");
        assert_eq!(strip_wrapping_quotes("«Hola, qué tal.»"), "Hola, qué tal.");
        assert_eq!(strip_wrapping_quotes("“Hola, qué tal.”"), "Hola, qué tal.");
        assert_eq!(strip_wrapping_quotes("'Hola, qué tal.'"), "Hola, qué tal.");
    }

    #[test]
    fn leaves_unquoted_text_alone() {
        assert_eq!(strip_wrapping_quotes("Hola, qué tal."), "Hola, qué tal.");
    }

    /// Si adentro hay otra comilla del mismo par, las de los extremos son parte de
    /// lo que se dictó y sacarlas cambiaría el texto de la persona.
    #[test]
    fn keeps_quotes_that_were_dictated() {
        let text = "\"Vení\", dijo, y después dijo \"andate\"";
        assert_eq!(strip_wrapping_quotes(text), text);
    }

    #[test]
    fn handles_stray_quotes_and_tiny_text() {
        // Menos de tres caracteres: no hay nada adentro que rescatar.
        assert_eq!(strip_wrapping_quotes("\"\""), "\"\"");
        assert_eq!(strip_wrapping_quotes("\""), "\"");
        assert_eq!(strip_wrapping_quotes(""), "");
        // Abre pero no cierra: no es un envoltorio.
        assert_eq!(strip_wrapping_quotes("\"Hola"), "\"Hola");
    }

    /// El texto es UTF-8 y las comillas angulares ocupan más de un byte: recortar
    /// por bytes en vez de por caracteres rompería el string.
    #[test]
    fn handles_accents_and_multibyte_quotes() {
        assert_eq!(strip_wrapping_quotes("«Añoraba el ñandú»"), "Añoraba el ñandú");
    }

    /// En cifras, este dictado queda en menos de la mitad de caracteres sin perder nada.
    #[test]
    fn writing_digits_does_not_count_as_shrinking() {
        let raw = "No sé, a ver, ahora probemos uno, dos, tres, cuatro, vamos con una fecha \
            del veinte veintiséis, y ahora con un formato fecha once del dos del veinte veintiséis.";
        let formatted = "Ahora probemos 1, 2, 3, 4, vamos con una fecha del 2026 y ahora con un \
            formato fecha 11/02/2026.";

        assert_eq!(looks_wrong(raw, formatted), None);
        assert_eq!(added_word(raw, formatted), None);
    }

    #[test]
    fn discards_a_summary_with_digits() {
        let raw = "No sé, a ver, ahora probemos uno, dos, tres, cuatro, vamos con una fecha \
            del veinte veintiséis, y ahora con un formato fecha once del dos del veinte veintiséis.";

        assert!(looks_wrong(raw, "Fecha 11/02/2026.").is_some());
    }

    /// Un ejemplo que la guarda rechaza le enseña al modelo a que lo descarten.
    #[test]
    fn prompt_examples_pass_the_guards() {
        let examples = SYSTEM.split("Ejemplos:").nth(1).unwrap();
        let cases: Vec<_> = examples
            .split("<transcripcion>")
            .skip(1)
            .map(|case| case.split_once("</transcripcion>").unwrap())
            .collect();

        assert!(cases.len() >= 5);
        for (raw, formatted) in cases {
            let reviewed = review(raw, formatted).unwrap();
            assert!(!reviewed.repaired, "{formatted}");
            assert_eq!(reviewed.text, formatted.trim());
        }
    }
}
