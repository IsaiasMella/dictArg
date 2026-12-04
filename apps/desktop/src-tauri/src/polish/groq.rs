//! El pedido a Groq.
//!
//! Cambiar de modelo es cambiar `MODEL`. Si el proveedor nuevo no es compatible con la API
//! de OpenAI, también cambia `ENDPOINT` y de dónde sale la credencial.

use std::time::Duration;

use serde::Deserialize;
use serde_json::json;

use super::prompt::{wrap, SYSTEM};

const MODEL: &str = "openai/gpt-oss-20b";

const ENDPOINT: &str = "https://api.groq.com/openai/v1/chat/completions";

/// Más corto que el de la transcripción a propósito: si el formateo tarda, es
/// preferible pegar el texto sin formatear que dejar a la persona esperando.
const TIMEOUT: Duration = Duration::from_secs(20);

#[derive(Deserialize)]
struct Response {
    choices: Vec<Choice>,
}

#[derive(Deserialize)]
struct Choice {
    message: Message,
}

#[derive(Deserialize)]
struct Message {
    #[serde(default)]
    content: String,
}

/// `reasoning_effort: "low"`: formatear no requiere pensar mucho, y cada segundo de
/// razonamiento es un segundo más con la persona esperando que aparezca el texto.
fn request_body(text: &str) -> serde_json::Value {
    json!({
        "model": MODEL,
        "temperature": 0,
        "reasoning_effort": "low",
        "messages": [
            { "role": "system", "content": SYSTEM },
            { "role": "user", "content": wrap(text) },
        ],
    })
}

pub(super) async fn ask(key: &str, text: &str) -> Result<String, String> {
    let client = reqwest::Client::builder()
        .timeout(TIMEOUT)
        .build()
        .map_err(|e| e.to_string())?;

    let response = client
        .post(ENDPOINT)
        .bearer_auth(key)
        .json(&request_body(text))
        .send()
        .await
        .map_err(|e| e.to_string())?;

    let status = response.status();
    let body = response.text().await.map_err(|e| e.to_string())?;

    if !status.is_success() {
        return Err(format!(
            "HTTP {status}: {}",
            body.chars().take(200).collect::<String>()
        ));
    }

    let parsed: Response = serde_json::from_str(&body).map_err(|e| e.to_string())?;
    Ok(parsed
        .choices
        .into_iter()
        .next()
        .map(|choice| choice.message.content)
        .unwrap_or_default())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn request_reasons_little_and_wraps_the_dictation() {
        let payload = request_body("hola");
        assert_eq!(payload["reasoning_effort"], "low");
        assert_eq!(payload["temperature"], 0);
        assert_eq!(payload["messages"][0]["content"], SYSTEM);
        assert_eq!(payload["messages"][1]["content"], "<transcripcion>hola</transcripcion>");
    }
}
