//! Formateo: texto crudo de la transcripción, texto listo para pegar.
//!
//! Le pedimos a un modelo de chat, entrenado para responder, que lea habla humana y **no**
//! responda. A veces contesta igual, resume o cambia palabras. Por eso nada de lo que
//! devuelve se pega sin pasar por `review`.
//!
//! Regla de oro: **esto nunca puede hacer fracasar un dictado**. Ante cualquier problema se
//! devuelve el texto crudo.
//!
//! - `prompt`: las instrucciones.
//! - `groq`: el pedido al modelo.
//! - `review`: decide si la respuesta se puede pegar.
//! - `compare`: busca palabras inventadas.
//! - `words` y `numbers`: llevan los textos a una forma comparable.

mod compare;
mod groq;
mod numbers;
mod prompt;
mod review;
mod words;

use tauri::AppHandle;

/// Vale cuando `settings.json` no trae el campo `formatting`. `stt.rs` no pide
/// `smart_format`, así que sin el formateo los números y las listas quedan tal cual se
/// dijeron.
pub const DEFAULT_ENABLED: bool = true;

pub fn enabled(app: &AppHandle) -> bool {
    crate::settings::load(app).formatting
}

/// Texto crudo a texto formateado. Ante cualquier problema devuelve el crudo.
pub async fn format(app: &AppHandle, text: &str) -> String {
    if text.trim().is_empty() || !enabled(app) {
        return text.to_string();
    }

    match attempt(app, text).await {
        Ok(formatted) => formatted,
        Err(reason) => {
            eprintln!("[dictarg] no se pudo formatear, va el texto crudo: {reason}");
            text.to_string()
        }
    }
}

async fn attempt(app: &AppHandle, text: &str) -> Result<String, String> {
    let key = crate::keys::groq(app).ok_or_else(|| format!("falta {}", crate::keys::GROQ_ENV))?;
    let answer = groq::ask(&key, text).await?;
    review::review(text, &answer)
}
