//! El pedido a Groq.
//!
//! Cambiar de modelo es cambiar `MODEL`. Si el proveedor nuevo no es compatible con la API
//! de OpenAI, también cambia `ENDPOINT` y de dónde sale la credencial.

use std::time::Duration;

use serde::{Deserialize, Serialize};
use serde_json::json;

use super::prompt::{wrap, SYSTEM};
use super::{failure, Failure};

pub(super) const MODEL: &str = "openai/gpt-oss-20b";

const ENDPOINT: &str = "https://api.groq.com/openai/v1/chat/completions";

/// Más corto que el de la transcripción a propósito: si el formateo tarda, es
/// preferible pegar el texto sin formatear que dejar a la persona esperando.
const TIMEOUT: Duration = Duration::from_secs(20);

#[derive(Deserialize)]
struct Response {
    choices: Vec<Choice>,
    #[serde(default)]
    usage: Option<RawUsage>,
}

/// El `usage` de la API compatible con OpenAI. Los tokens de razonamiento vienen
/// adentro de `completion_tokens` y se cobran como salida.
#[derive(Deserialize)]
struct RawUsage {
    #[serde(default)]
    prompt_tokens: u32,
    #[serde(default)]
    completion_tokens: u32,
    #[serde(default)]
    prompt_tokens_details: Option<PromptDetails>,
}

#[derive(Deserialize)]
struct PromptDetails {
    #[serde(default)]
    cached_tokens: u32,
}

/// Los tokens que cobró el formateo, tal como los informa Groq.
///
/// `cached_tokens` es la parte de `input_tokens` que salió del caché del proveedor,
/// que se cobra más barata: el prompt de sistema es el mismo en cada pedido.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct TokenUsage {
    pub model: String,
    pub input_tokens: u32,
    pub cached_tokens: u32,
    pub output_tokens: u32,
}

/// Lo que contestó el modelo y cuánto costó contestarlo.
pub(super) struct Answer {
    pub content: String,
    pub usage: Option<TokenUsage>,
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
fn request_body(model: &str, text: &str) -> serde_json::Value {
    json!({
        "model": model,
        "temperature": 0,
        "reasoning_effort": "low",
        "messages": [
            { "role": "system", "content": SYSTEM },
            { "role": "user", "content": wrap(text) },
        ],
    })
}

fn network_failure(error: reqwest::Error) -> Failure {
    failure(if error.is_timeout() { "timeout" } else { "red" }, error.to_string())
}

pub(super) async fn ask(key: &str, model: &str, text: &str) -> Result<Answer, Failure> {
    let client = reqwest::Client::builder()
        .timeout(TIMEOUT)
        .build()
        .map_err(network_failure)?;

    let response = client
        .post(ENDPOINT)
        .bearer_auth(key)
        .json(&request_body(model, text))
        .send()
        .await
        .map_err(network_failure)?;

    let status = response.status();
    let body = response.text().await.map_err(network_failure)?;

    if !status.is_success() {
        return Err(failure(
            format!("http_{}", status.as_u16()),
            format!("HTTP {status}: {}", body.chars().take(200).collect::<String>()),
        ));
    }

    parse(model, &body)
}

fn parse(model: &str, body: &str) -> Result<Answer, Failure> {
    let parsed: Response =
        serde_json::from_str(body).map_err(|e| failure("respuesta_ilegible", e.to_string()))?;
    let usage = parsed.usage.map(|raw| TokenUsage {
        model: model.to_string(),
        input_tokens: raw.prompt_tokens,
        cached_tokens: raw
            .prompt_tokens_details
            .map_or(0, |details| details.cached_tokens.min(raw.prompt_tokens)),
        output_tokens: raw.completion_tokens,
    });
    let content = parsed
        .choices
        .into_iter()
        .next()
        .map(|choice| choice.message.content)
        .unwrap_or_default();
    Ok(Answer { content, usage })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::polish::review::review;

    #[test]
    fn request_reasons_little_and_wraps_the_dictation() {
        let payload = request_body(MODEL, "hola");
        assert_eq!(payload["reasoning_effort"], "low");
        assert_eq!(payload["temperature"], 0);
        assert_eq!(payload["messages"][0]["content"], SYSTEM);
        assert_eq!(payload["messages"][1]["content"], "<transcripcion>hola</transcripcion>");
    }

    #[test]
    fn reads_the_tokens_it_was_charged() {
        let body = r#"{
            "choices": [{ "message": { "content": "Hola." } }],
            "usage": {
                "prompt_tokens": 1300, "completion_tokens": 90,
                "prompt_tokens_details": { "cached_tokens": 1200 }
            }
        }"#;
        let answer = parse(MODEL, body).unwrap();
        assert_eq!(answer.content, "Hola.");
        assert_eq!(
            answer.usage,
            Some(TokenUsage {
                model: MODEL.to_string(),
                input_tokens: 1300,
                cached_tokens: 1200,
                output_tokens: 90,
            })
        );
    }

    #[test]
    fn an_answer_without_usage_still_counts_as_an_answer() {
        let answer = parse(MODEL, r#"{ "choices": [{ "message": { "content": "Hola." } }] }"#).unwrap();
        assert_eq!(answer.content, "Hola.");
        assert_eq!(answer.usage, None);
    }

    /// Pasa dictados reales por el modelo y anota qué contestó.
    ///
    /// No corre con los tests: gasta cuota de Groq. Lee un dictado por línea, como
    /// string JSON, y escribe una línea JSON por respuesta. Los dos archivos tienen
    /// texto dictado, así que van **fuera del repo**:
    ///
    /// ```text
    /// DICTARG_EVAL_ENTRADA=... DICTARG_EVAL_SALIDA=... \
    ///   cargo test evaluate_dictations -- --ignored --nocapture
    /// ```
    #[test]
    #[ignore = "usa la key de Groq y gasta cuota"]
    fn evaluate_dictations() {
        use std::io::Write;

        let _ = dotenvy::dotenv();
        let required_var = |name: &str| std::env::var(name).unwrap_or_else(|_| panic!("falta {name}"));
        let key = required_var(crate::keys::GROQ_ENV);
        let model = std::env::var("DICTARG_EVAL_MODELO").unwrap_or_else(|_| MODEL.to_string());
        let input = std::fs::read_to_string(required_var("DICTARG_EVAL_ENTRADA")).unwrap();
        let mut output = std::fs::File::create(required_var("DICTARG_EVAL_SALIDA")).unwrap();

        for line in input.lines().filter(|l| !l.trim().is_empty()) {
            let raw: String = serde_json::from_str(line).unwrap();
            let mut attempts = 0;
            let (answer, ms) = loop {
                let start = std::time::Instant::now();
                let answer = tauri::async_runtime::block_on(ask(&key, &model, &raw));
                attempts += 1;
                match &answer {
                    // Límite de uso: se espera a que se renueve el minuto.
                    Err(e) if e.code == "http_429" && attempts < 6 => {
                        std::thread::sleep(std::time::Duration::from_secs(20));
                    }
                    _ => break (answer, start.elapsed().as_millis() as u64),
                }
            };
            let answer = answer.map(|a| a.content).map_err(|e| e.detail);
            let outcome = match &answer {
                Ok(r) => review(&raw, r).map_err(|e| format!("{}: {}", e.code, e.detail)),
                Err(e) => Err(e.clone()),
            };
            let row = serde_json::json!({
                "crudo": raw,
                "respuesta": answer.as_ref().ok(),
                "final": outcome.as_ref().ok().map(|r| &r.text),
                "reparado": outcome.as_ref().is_ok_and(|r| r.repaired),
                "error": outcome.err(),
                "ms": ms,
                "intentos": attempts,
            });
            writeln!(output, "{row}").unwrap();
        }
    }
}
