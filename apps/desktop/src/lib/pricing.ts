/**
 * Lo que cuesta transcribir, en dólares.
 *
 * Precios por hora de audio, sacados de la documentación de cada proveedor
 * (deepgram.com/pricing y console.groq.com/docs/models) y verificados el
 * 2026-09-01. Ninguna de las dos APIs los expone, así que cuando cambian hay que
 * tocarlos a mano —y acá solo—: ésta es la razón de que la tabla viva en su
 * propio archivo en vez de estar copiada en cada pantalla que muestra plata.
 *
 * La tabla va por modelo y no por proveedor para que el historial viejo se siga
 * cotizando a lo que costó cuando se grabó, aunque hoy se transcriba con otro.
 */
export const RATE_PER_HOUR: Record<string, number> = {
  // Deepgram, el que transcribe hoy: US$0,0043 por minuto.
  "nova-3": 0.258,
  // Groq, de cuando la transcripción pasaba por Whisper. Se conservan porque el
  // historial viejo está guardado con estos nombres y sus horas se siguen
  // cotizando a lo que costaron entonces.
  "whisper-large-v3": 0.111,
  "whisper-large-v3-turbo": 0.04,
};

/** Con qué modelo se hacen las cuentas cuando el guardado no está en la tabla. */
const FALLBACK_MODEL = "nova-3";

export function ratePerHour(model: string): number {
  return RATE_PER_HOUR[model] ?? RATE_PER_HOUR[FALLBACK_MODEL];
}

/** Lo que costó (o costaría) transcribir `seconds` de audio con `model`. */
export function costOf(seconds: number, model: string): number {
  if (!Number.isFinite(seconds) || seconds <= 0) return 0;
  return (seconds / 3600) * ratePerHour(model);
}

/**
 * Lo que cuesta formatear, en dólares por millón de tokens.
 *
 * Relevado el 2026-12-05 en listados de precios que siguen la documentación de Groq, no
 * en groq.com/pricing directamente: conviene confirmarlo ahí. Los tokens de caché son la
 * parte del prompt que Groq ya tenía guardada, y se cobran a mitad de precio.
 */
export const TOKEN_RATES: Record<string, { input: number; cached: number; output: number }> = {
  "openai/gpt-oss-20b": { input: 0.075, cached: 0.0375, output: 0.3 },
};

/** El modelo del formateo hoy. Debe coincidir con `MODEL` en `polish/groq.rs`. */
export const FORMAT_MODEL = "openai/gpt-oss-20b";

/** Lo que salió un pedido de formateo con estos tokens. */
export function tokenCost(model: string, input: number, cached: number, output: number): number {
  const rate = TOKEN_RATES[model] ?? TOKEN_RATES[FORMAT_MODEL];
  const fresh = Math.max(0, input - cached);
  return (fresh * rate.input + Math.min(cached, input) * rate.cached + output * rate.output) / 1e6;
}

/**
 * Para estimar los dictados de antes de que se guardaran los tokens.
 *
 * El prompt de sistema de `polish/prompt.rs` tiene unos 4.500 caracteres, alrededor de
 * 1.250 tokens. El español sale a unos 3,7 caracteres por token. Lo que razona el modelo
 * con `reasoning_effort: "low"` no queda en el texto: 150 tokens es una suposición. La
 * estimación toma todo el prompt a precio completo, sin descuento por caché, para
 * pasarse antes que quedarse corta.
 */
const ESTIMATE = { promptTokens: 1250, charsPerToken: 3.7, reasoningTokens: 150 };

/**
 * Motivos de `format_reason` en los que Groq no llegó a contestar, así que no hubo
 * nada que pagar. Los demás fallbacks son respuestas rechazadas por `review`, que sí se
 * cobraron.
 */
const UNANSWERED = new Set(["vacio", "desactivado", "sin_credencial", "timeout", "red"]);

export interface FormattingInput {
  status: string | null;
  reason: string | null;
  model: string | null;
  inputTokens: number | null;
  cachedTokens: number | null;
  outputTokens: number | null;
  rawChars: number;
  textChars: number;
}

/**
 * Lo que costó formatear un dictado, y si el número es estimado.
 *
 * Con tokens guardados es exacto. Sin ellos se estima, pero sólo si hubo pedido: un
 * dictado con el formateo apagado o sin key de Groq no costó nada.
 */
export function formattingCost(use: FormattingInput): { cost: number; estimated: boolean } {
  if (use.inputTokens !== null && use.outputTokens !== null) {
    return {
      cost: tokenCost(use.model ?? FORMAT_MODEL, use.inputTokens, use.cachedTokens ?? 0, use.outputTokens),
      estimated: false,
    };
  }

  const answered =
    use.status === "aplicado" ||
    (use.status === "fallback" &&
      use.reason !== null &&
      !UNANSWERED.has(use.reason) &&
      !use.reason.startsWith("http_"));
  if (!answered) return { cost: 0, estimated: false };

  const input = ESTIMATE.promptTokens + use.rawChars / ESTIMATE.charsPerToken;
  const output = ESTIMATE.reasoningTokens + use.textChars / ESTIMATE.charsPerToken;
  return { cost: tokenCost(FORMAT_MODEL, input, 0, output), estimated: true };
}

/**
 * Formatea un importe para mostrarlo.
 *
 * Con dos decimales fijos, cualquier uso corto muestra `US$0.00`, que se lee
 * como un error antes que como un número. Por debajo del centavo se muestran
 * cuatro decimales: se ve que hay algo y que es poquísimo, que es justamente el
 * dato interesante.
 */
export function formatUsd(amount: number): string {
  if (amount > 0 && amount < 0.01) return `US$${amount.toFixed(4)}`;
  return `US$${amount.toFixed(2)}`;
}
