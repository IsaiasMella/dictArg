//! Devuelve el voseo que el modelo pasó a tuteo.

use super::compare::align;
use super::words::comparable_pieces;

/// El modelo cambia sólo una tilde ("fijate" → "fíjate", "sabés" → "sabes"), y la comparación
/// no lo ve porque ignora las tildes.
pub(super) fn restore_voseo(raw: &str, formatted: &str) -> String {
    let raw_pieces = comparable_pieces(raw);
    let new_pieces = comparable_pieces(formatted);
    let mut output = String::new();
    let mut copied_to = 0;

    for (new_piece, pair) in new_pieces.iter().zip(align(&raw_pieces, &new_pieces)) {
        let Some(i) = pair else { continue };
        let spoken = word_at(raw, raw_pieces[i].start);
        let typed = word_at(formatted, new_piece.start);
        if !loses_voseo(&spoken.to_lowercase(), &typed.to_lowercase()) {
            continue;
        }

        output.push_str(&formatted[copied_to..new_piece.start]);
        // Las letras de lo dicho, con las mayúsculas de lo formateado.
        for (d, e) in spoken.chars().zip(typed.chars()) {
            if e.is_uppercase() {
                output.extend(d.to_uppercase());
            } else {
                output.extend(d.to_lowercase());
            }
        }
        copied_to = new_piece.start + typed.len();
    }

    output.push_str(&formatted[copied_to..]);
    output
}

fn word_at(text: &str, start: usize) -> &str {
    let rest = &text[start..];
    let end = rest.find(|c: char| !c.is_alphabetic()).unwrap_or(rest.len());
    &rest[..end]
}

fn loses_voseo(spoken: &str, typed: &str) -> bool {
    let accent_at = |word: &str| word.chars().position(|c| "áéíóú".contains(c));
    let letters = spoken.chars().count();
    if letters != typed.chars().count() {
        return false;
    }

    match (accent_at(spoken), accent_at(typed)) {
        // "sabés" → "sabes", "mirá" → "mira". "Está" y "esta" son dos palabras, y el
        // modelo puede tener razón al cambiarlas.
        (Some(i), None) => {
            let voseo_ending = i + 1 == letters || (i + 2 == letters && spoken.ends_with('s'));
            voseo_ending && letters > 3 && !matches!(spoken, "está" | "estás" | "esté" | "estés")
        }
        // "fijate" → "fíjate", "mandalo" → "mándalo": la tilde cae antes de la vocal del
        // verbo. "mandamelo" → "mandámelo" está bien y no entra.
        (None, Some(i)) => ["nos", "los", "las", "les", "me", "te", "se", "lo", "la", "le"]
            .iter()
            .filter_map(|pronoun| spoken.strip_suffix(pronoun))
            .any(|verb| {
                verb.ends_with(['a', 'e'])
                    && !["me", "te", "se"].iter().any(|p| verb.ends_with(p))
                    && i + 1 < verb.chars().count()
            }),
        _ => false,
    }
}

#[cfg(test)]
mod tests {
    use crate::polish::review::review;

    #[test]
    fn restores_voseo_changed_to_tuteo() {
        let raw = "fijate si nos conviene y avisame, sabés que mandalo cuando quieras, mirá";
        let model = "Fíjate si nos conviene y avísame. Sabes que mándalo cuando quieras. Mira.";
        assert_eq!(
            review(raw, model).unwrap().text,
            "Fijate si nos conviene y avisame. Sabés que mandalo cuando quieras. Mirá."
        );
    }

    #[test]
    fn keeps_correct_accent_fixes() {
        for (raw, model) in [
            ("esta casa esta lejos", "Esta casa está lejos."),
            ("está casa es linda", "Esta casa es linda."),
            ("ayer llame a Juan", "Ayer llamé a Juan."),
            ("mandamelo hoy", "Mandámelo hoy."),
            ("que titulo le ponemos", "¿Qué título le ponemos?"),
            ("son moviles utiles", "Son móviles útiles."),
        ] {
            assert_eq!(review(raw, model).unwrap().text, model);
        }
    }
}
