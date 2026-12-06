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
//! - `compare`: busca palabras inventadas o perdidas.
//! - `repair`: deshace sólo las oraciones con errores.
//! - `voseo` y `digits`: corrigen lo que el modelo no siempre respeta.
//! - `words` y `numbers`: llevan los textos a una forma comparable.

mod compare;
mod digits;
mod groq;
mod numbers;
mod prompt;
mod repair;
mod review;
mod voseo;
mod words;

use tauri::AppHandle;

pub use groq::TokenUsage;
pub use words::strip_accent;

/// Vale cuando `settings.json` no trae el campo `formatting`. `stt.rs` no pide
/// `smart_format`, así que sin el formateo los números y las listas quedan tal cual se
/// dijeron.
pub const DEFAULT_ENABLED: bool = true;

pub fn enabled(app: &AppHandle) -> bool {
    crate::settings::load(app).formatting
}

/// El texto para pegar, y qué pasó con el formateo.
///
/// `status` y `reason` se guardan con el dictado (`format_status` y `format_reason`).
/// El motivo es un código y **nunca contenido**: lo dictado ya está en su columna.
#[derive(Debug, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Formatted {
    #[serde(skip)]
    pub text: String,
    /// "omitido", "aplicado" o "fallback".
    pub status: &'static str,
    pub reason: Option<String>,
    /// Los tokens que cobró Groq, siempre que haya contestado: también cuando la
    /// respuesta no pasó `review` y se pegó el crudo, porque ese pedido se paga igual.
    pub usage: Option<TokenUsage>,
}

/// Por qué no se pudo usar el formateo: el código que se guarda y el detalle del log.
#[derive(Debug)]
struct Failure {
    code: String,
    detail: String,
}

fn failure(code: impl Into<String>, detail: impl Into<String>) -> Failure {
    Failure { code: code.into(), detail: detail.into() }
}

/// Texto crudo a texto formateado. Ante cualquier problema devuelve el crudo.
pub async fn format(app: &AppHandle, text: &str) -> Formatted {
    let unformatted = |status, reason: &str| Formatted {
        text: text.to_string(),
        status,
        reason: Some(reason.to_string()),
        usage: None,
    };

    if text.trim().is_empty() {
        return unformatted("omitido", "vacio");
    }
    if !enabled(app) {
        return unformatted("omitido", "desactivado");
    }

    let mut usage = None;
    let mut formatted = match attempt(app, text, &mut usage).await {
        Ok(reviewed) => Formatted {
            text: reviewed.text,
            status: "aplicado",
            reason: reviewed.repaired.then(|| "parcial".to_string()),
            usage: None,
        },
        Err(Failure { code, detail }) => {
            eprintln!("[dictarg] no se pudo formatear, va el texto crudo: {detail}");
            unformatted("fallback", &code)
        }
    };
    formatted.usage = usage;
    formatted
}

/// `usage` se llena apenas Groq contesta, antes de revisar la respuesta: si `review`
/// la rechaza, el pedido igual se cobró.
async fn attempt(
    app: &AppHandle,
    text: &str,
    usage: &mut Option<TokenUsage>,
) -> Result<review::Reviewed, Failure> {
    let key = crate::keys::groq(app)
        .ok_or_else(|| failure("sin_credencial", format!("falta {}", crate::keys::GROQ_ENV)))?;
    let answer = groq::ask(&key, groq::MODEL, text).await?;
    *usage = answer.usage;
    review::review(text, &answer.content)
}
