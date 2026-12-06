//! Deshace sólo las oraciones donde el modelo inventó o perdió algo.

use super::compare::{align, compare};
use super::words::comparable_pieces;

/// Devuelve al crudo las oraciones donde el modelo se equivocó, y deja el resto.
///
/// Se alinean los dos textos palabra por palabra para saber qué parte del crudo le toca a
/// cada oración. Una oración que no sale de ninguna parte se borra. Devuelve `None` si habría
/// que deshacer más de la mitad: eso ya no es un formateo con un error.
pub(super) fn repair(raw: &str, formatted: &str) -> Option<String> {
    let raw_pieces = comparable_pieces(raw);
    let new_pieces = comparable_pieces(formatted);
    let matched = align(&raw_pieces, &new_pieces);

    let mut output = String::new();
    let mut undone = 0;
    let mut used_until = 0;
    let mut first_piece = 0;

    for segment in segments(formatted) {
        let text = &formatted[segment.clone()];
        let last_piece = first_piece
            + new_pieces[first_piece..].iter().take_while(|p| p.start < segment.end).count();
        let own = &new_pieces[first_piece..last_piece];

        // Lo que se dijo entre la oración anterior y la siguiente.
        let from_piece =
            matched[..first_piece].iter().flatten().last().map_or(0, |i| i + 1).max(used_until);
        let until = matched[last_piece..]
            .iter()
            .flatten()
            .next()
            .copied()
            .unwrap_or(raw_pieces.len())
            .max(from_piece);
        first_piece = last_piece;

        if own.is_empty() || compare(&raw_pieces[from_piece..until], own).is_ok() {
            output.push_str(text);
            continue;
        }

        undone += until - from_piece;
        used_until = until;

        // Queda lo que había antes de la primera palabra (la viñeta de una lista) y el
        // espacio del final, que es lo que separa oraciones y párrafos.
        let opening = with_opening_marks(formatted, own[0].start).max(segment.start);
        if from_piece < until {
            let start = with_opening_marks(raw, raw_pieces[from_piece].start);
            let end = raw_pieces
                .get(until)
                .map_or(raw.len(), |piece| with_opening_marks(raw, piece.start));
            output.push_str(&formatted[segment.start..opening]);
            output.push_str(&as_sentence(&raw[start..end], text.trim_end()));
        }
        output.push_str(&text[text.trim_end().len()..]);
    }

    (undone * 2 <= raw_pieces.len()).then(|| output.trim().to_string())
}

/// Parte un texto en oraciones y renglones. Cada tramo incluye el espacio que lo sigue,
/// así que juntos son el texto completo.
fn segments(text: &str) -> Vec<std::ops::Range<usize>> {
    let mut output = Vec::new();
    let mut start = 0;
    let mut closed = false;
    let mut in_gap = false;

    for (i, c) in text.char_indices() {
        if c.is_whitespace() {
            in_gap |= closed || c == '\n';
        } else {
            if in_gap {
                output.push(start..i);
                start = i;
                in_gap = false;
            }
            closed = matches!(c, '.' | '?' | '!' | '…');
        }
    }
    if start < text.len() {
        output.push(start..text.len());
    }
    output
}

/// Corre `start` para atrás hasta incluir los signos pegados adelante: "¿", "$", "(".
fn with_opening_marks(text: &str, start: usize) -> usize {
    text[..start]
        .trim_end_matches(['¿', '¡', '(', '«', '“', '"', '$'])
        .len()
}

/// Un pedazo del crudo, puesto donde iba la oración `original`: con mayúscula y punto
/// final si ella los tenía.
fn as_sentence(chunk: &str, original: &str) -> String {
    // El crudo trae las muletillas que el modelo había sacado. Entre comas no hay dudas.
    let chunk = [", este,", ", eh,", ", em,"]
        .iter()
        .fold(chunk.to_string(), |text, filler| text.replace(filler, ","));
    let chunk = chunk.trim().trim_end_matches([',', ';', ':']);
    let mut output = String::new();
    let capitalized = original
        .chars()
        .find(|c| c.is_alphanumeric())
        .is_some_and(char::is_uppercase);
    let mut started = !capitalized;
    for c in chunk.chars() {
        if !started && c.is_alphanumeric() {
            output.extend(c.to_uppercase());
            started = true;
        } else {
            output.push(c);
        }
    }

    let closes = |t: &str| t.ends_with(['.', '?', '!', '…']);
    if closes(original) && !closes(&output) {
        output.push('.');
    }
    output
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::polish::review::review;

    const DICTATION: &str = "Mañana paso por el banco, este, temprano. El auto está roto, y se se \
        quedó en el taller. Después llamo al contador por las facturas.";

    #[test]
    fn only_the_sentence_with_the_invented_word_is_reverted() {
        let model = "Mañana paso por el banco temprano.\n\nEl vehículo está roto y se quedó en el \
            taller.\n\nDespués llamo al contador por las facturas.";
        let reviewed = review(DICTATION, model).unwrap();

        assert!(reviewed.repaired);
        assert_eq!(
            reviewed.text,
            "Mañana paso por el banco temprano.\n\nEl auto está roto, y se se quedó en el taller.\
             \n\nDespués llamo al contador por las facturas."
        );
    }

    #[test]
    fn drops_a_sentence_nobody_said() {
        let model = "Mañana paso por el banco temprano. El auto está roto y se quedó en el taller. \
            Después llamo al contador por las facturas. ¡Avisame cualquier cosa!";
        let reviewed = review(DICTATION, model).unwrap();

        assert!(reviewed.repaired);
        assert!(reviewed.text.ends_with("por las facturas."), "{}", reviewed.text);
    }

    #[test]
    fn two_bad_sentences_in_a_row_do_not_repeat_text() {
        let raw = "Uno va primero acá. El auto está roto, eh, viste. La moto anda bien igual. \
            Todo lo demás sigue como siempre y no hay ningún apuro para verlo esta semana.";
        let model = "Uno va primero acá. El vehículo está roto. La motocicleta anda bien igual. \
            Todo lo demás sigue como siempre y no hay ningún apuro para verlo esta semana.";
        let text = review(raw, model).unwrap().text;

        assert_eq!(text.matches("auto").count(), 1, "{text}");
        assert_eq!(text.matches("moto").count(), 1, "{text}");
    }

    #[test]
    fn keeps_the_bullet_of_a_repaired_line() {
        let raw = "lista de pendientes pagar la luz, llamar al banco, comprar yerba, regar las plantas";
        let model = "Lista de pendientes:\n- Pagar la luz\n- Telefonear al banco\n- Comprar yerba\n- Regar las plantas";

        assert_eq!(
            review(raw, model).unwrap().text,
            "Lista de pendientes:\n- Pagar la luz\n- Llamar al banco\n- Comprar yerba\n- Regar las plantas"
        );
    }

    #[test]
    fn falls_back_when_almost_everything_is_invented() {
        let answer = "Claro, te ayudo con eso. Primero revisá el motor del vehículo. Luego pedí un \
            turno en otro lugar. Después llamo al contador.";
        assert_eq!(review(DICTATION, answer).unwrap_err().code, "palabra_nueva");
    }

    #[test]
    fn segments_add_up_to_the_whole_text() {
        for text in ["Hola. ¿Qué tal?\n\n- Uno\n1. Dos", "N.º 5 y 1.500", "", "  a  "] {
            let together: String = segments(text).into_iter().map(|t| &text[t]).collect();
            assert_eq!(together, text);
        }
    }

    #[test]
    fn a_half_kept_correction_is_reverted() {
        let raw = "Che, Marta, este, mandame el informe el lunes. No, perdón. El martes. Lo revisan \
            cuatro personas y sale quince mil pesos. Otra cosa, ¿sabés si Juan ya confirmó la reunión?";
        let model = "Che, Marta, mandame el informe el lunes. El martes. Lo revisan cuatro personas y \
            sale quince mil pesos.\n\nOtra cosa, ¿sabés si Juan ya confirmó la reunión?";
        let reviewed = review(raw, model).unwrap();

        assert!(reviewed.repaired);
        assert_eq!(
            reviewed.text,
            "Che, Marta, mandame el informe el lunes. No, perdón. El martes. Lo revisan 4 personas y \
             sale 15.000 pesos.\n\nOtra cosa, ¿sabés si Juan ya confirmó la reunión?"
        );
    }
}
