//! Lee los números dichos en palabras. Las palabras llegan en minúscula y sin tildes.

/// Un número dicho en palabras al principio de `words`: el valor y cuántas usó.
///
/// Junta lo que en castellano forma un solo número —"dos mil veinticuatro", "un
/// millón trescientos mil"— y corta donde empezaría otro: "cinco seis" son dos.
pub(super) fn read_number(words: &[&str]) -> Option<(u64, usize)> {
    let mut i = 0;
    let mut total: u64 = 0;
    let mut thousands: u64 = 0;
    let mut group: Option<u64> = None;

    loop {
        match words.get(i).copied() {
            // "en 2024 mil personas" no es 2.024.000: sólo multiplica de 999 para abajo.
            Some("mil") if thousands == 0 && group.is_none_or(|g| g < 1000) => {
                thousands = group.take().unwrap_or(1).saturating_mul(1000);
                i += 1;
            }
            Some("millon" | "millones") if group.is_some() || thousands > 0 => {
                let millions = thousands + group.take().unwrap_or(0);
                total = total.saturating_add(millions.saturating_mul(1_000_000));
                thousands = 0;
                i += 1;
            }
            Some(_) if group.is_none() => match read_group(&words[i..]) {
                Some((value, used)) => {
                    group = Some(value);
                    i += used;
                }
                None => break,
            },
            _ => break,
        }
    }

    (i > 0).then(|| (total + thousands + group.unwrap_or(0), i))
}

/// Un número menor que mil: "ciento treinta y cinco", "veinte", "seis".
fn read_group(words: &[&str]) -> Option<(u64, usize)> {
    // Ya en cifras: "20" en "20 mil".
    if let Some(value) = words.first().and_then(|p| p.parse::<u64>().ok()) {
        return Some((value, 1));
    }

    let mut i = 0;
    let mut value = 0;

    if let Some(c) = words.first().and_then(|p| hundreds(p)) {
        value += c;
        i += 1;
    }

    if let Some(d) = words.get(i).and_then(|p| tens(p)) {
        value += d;
        i += 1;
        // "treinta y cinco": la "y" sólo es parte del número entre decena y unidad.
        if words.get(i) == Some(&"y") {
            if let Some(u) = words.get(i + 1).and_then(|p| unit(p)).filter(|u| *u > 0) {
                value += u;
                i += 2;
            }
        }
    } else if let Some(n) = words
        .get(i)
        .and_then(|p| ten_to_twenty_nine(p).or_else(|| unit(p)))
    {
        value += n;
        i += 1;
    }

    (i > 0).then_some((value, i))
}

/// Hasta décimo, que es hasta donde llega un dictado real.
pub(super) fn ordinal(word: &str) -> Option<u64> {
    let singular = word.strip_suffix('s').unwrap_or(word);
    let base = singular
        .strip_suffix('o')
        .or_else(|| singular.strip_suffix('a'))
        .unwrap_or(singular);

    match base {
        "primer" => Some(1),
        "segund" => Some(2),
        "tercer" => Some(3),
        "cuart" => Some(4),
        "quint" => Some(5),
        "sext" => Some(6),
        "septim" | "setim" => Some(7),
        "octav" => Some(8),
        "noven" => Some(9),
        "decim" => Some(10),
        _ => None,
    }
}

fn unit(word: &str) -> Option<u64> {
    match word {
        "cero" => Some(0),
        "un" | "uno" | "una" => Some(1),
        "dos" => Some(2),
        "tres" => Some(3),
        "cuatro" => Some(4),
        "cinco" => Some(5),
        "seis" => Some(6),
        "siete" => Some(7),
        "ocho" => Some(8),
        "nueve" => Some(9),
        _ => None,
    }
}

/// Del diez al veintinueve: los que se dicen en una sola palabra.
fn ten_to_twenty_nine(word: &str) -> Option<u64> {
    match word {
        "diez" => Some(10),
        "once" => Some(11),
        "doce" => Some(12),
        "trece" => Some(13),
        "catorce" => Some(14),
        "quince" => Some(15),
        "dieciseis" => Some(16),
        "diecisiete" => Some(17),
        "dieciocho" => Some(18),
        "diecinueve" => Some(19),
        "veinte" => Some(20),
        "veintiun" | "veintiuno" | "veintiuna" => Some(21),
        "veintidos" => Some(22),
        "veintitres" => Some(23),
        "veinticuatro" => Some(24),
        "veinticinco" => Some(25),
        "veintiseis" => Some(26),
        "veintisiete" => Some(27),
        "veintiocho" => Some(28),
        "veintinueve" => Some(29),
        _ => None,
    }
}

fn tens(word: &str) -> Option<u64> {
    match word {
        "treinta" => Some(30),
        "cuarenta" => Some(40),
        "cincuenta" => Some(50),
        "sesenta" => Some(60),
        "setenta" => Some(70),
        "ochenta" => Some(80),
        "noventa" => Some(90),
        _ => None,
    }
}

fn hundreds(word: &str) -> Option<u64> {
    let masculine = word.strip_suffix("as").map(|base| format!("{base}os"));
    match masculine.as_deref().unwrap_or(word) {
        "cien" | "ciento" => Some(100),
        "doscientos" => Some(200),
        "trescientos" => Some(300),
        "cuatrocientos" => Some(400),
        "quinientos" => Some(500),
        "seiscientos" => Some(600),
        "setecientos" => Some(700),
        "ochocientos" => Some(800),
        "novecientos" => Some(900),
        _ => None,
    }
}

pub(super) fn month(word: &str) -> Option<u64> {
    match word {
        "enero" => Some(1),
        "febrero" => Some(2),
        "marzo" => Some(3),
        "abril" => Some(4),
        "mayo" => Some(5),
        "junio" => Some(6),
        "julio" => Some(7),
        "agosto" => Some(8),
        "septiembre" | "setiembre" => Some(9),
        "octubre" => Some(10),
        "noviembre" => Some(11),
        "diciembre" => Some(12),
        _ => None,
    }
}
