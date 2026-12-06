import { invoke } from "@tauri-apps/api/core";

import { DictationError } from "../state/types";
import { listDictionary } from "./db";

/**
 * Las dos mitades del dictado, vistas desde la interfaz.
 *
 * Acá no hay ninguna URL ni ninguna credencial: los dos pasos ocurren del lado
 * de Rust. Además de ser el único lugar donde puede vivir la key, es lo que
 * evita el CORS —Deepgram rechaza los pedidos REST hechos desde un navegador— y
 * lo que permite cambiar de proveedor sin tocar una línea de esta capa.
 *
 * Del lado de Rust: `src-tauri/src/stt.rs` y `src-tauri/src/polish/`.
 */

export interface ProviderKeys {
  /** Sin esto no se puede dictar. */
  transcription: boolean;
  /** Sin esto se dicta igual, pero el texto sale sin formatear. */
  formatting: boolean;
}

export const providerKeys = () => invoke<ProviderKeys>("provider_keys");

/** El dictado ya resuelto: texto listo para pegar, y con qué modelo salió. */
export interface DictationResult {
  text: string;
  /**
   * El modelo con el que se transcribió. **Lo informa quien transcribió.**
   *
   * Es la constante `MODEL` de `stt.rs`: el modelo real, no una preferencia guardada.
   */
  model: string;
  /** Lo que devolvió la transcripción, antes de formatear. */
  raw: string;
  formatting: FormattingOutcome;
}

/**
 * Qué pasó con el formateo. Se guarda con el dictado para poder saber después por qué
 * un texto salió sin formatear.
 */
export interface FormattingOutcome {
  status: "omitido" | "aplicado" | "fallback";
  /** Un código, nunca contenido. Los define `polish/`. */
  reason: string | null;
  /** Los tokens que cobró Groq. `null` cuando no hubo pedido. */
  usage: TokenUsage | null;
}

/** Lo que informó Groq en el pedido de formateo. Lo arma `polish/groq.rs`. */
export interface TokenUsage {
  model: string;
  inputTokens: number;
  /** La parte de `inputTokens` que salió del caché del proveedor. */
  cachedTokens: number;
  outputTokens: number;
}

/**
 * Audio a texto listo para pegar.
 *
 * Un solo paso: Rust transcribe y formatea, y garantiza que un problema de formateo
 * devuelva el crudo.
 *
 * Devuelve texto vacío cuando no se escuchó voz: es una respuesta legítima, no un error.
 */
export async function transcribe(blob: Blob, language: string): Promise<DictationResult> {
  const audio = await toBase64(blob);
  // Primero las más nuevas: si no entran todas en el pedido, quedan afuera las viejas.
  const terms = (await listDictionary().catch(() => [])).sort((a, b) =>
    b.createdAt.localeCompare(a.createdAt),
  );

  try {
    return await invoke<DictationResult>("transcribe_audio", {
      audio,
      mime: blob.type || "audio/webm",
      language,
      terms,
    });
  } catch (error) {
    // Los comandos rechazan con el mensaje ya escrito para el usuario.
    throw new DictationError(typeof error === "string" ? error : String(error));
  }
}

/**
 * Chequeos de "guardar y probar". Resuelven si la credencial sirve **antes** de
 * guardarla, así nadie se queda con una key inválida en el llavero creyendo que
 * está configurado.
 *
 * Son dos comandos y no uno parametrizado porque los proveedores autentican
 * distinto —Deepgram con `Token`, Groq con `Bearer`— y el mensaje de error tiene
 * que mandar a la consola correcta.
 */
export const verifyDeepgramKey = (key: string) =>
  invoke<void>("verify_deepgram_key", { key });

export const verifyGroqKey = (key: string) => invoke<void>("verify_groq_key", { key });

/**
 * Bytes a base64.
 *
 * De a bloques y no en una sola pasada: `String.fromCharCode(...bytes)` con un
 * clip entero mete cientos de miles de argumentos en la pila de la llamada y
 * revienta.
 */
async function toBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const CHUNK = 0x8000;

  let binary = "";
  for (let index = 0; index < bytes.length; index += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(index, index + CHUNK));
  }

  return btoa(binary);
}
