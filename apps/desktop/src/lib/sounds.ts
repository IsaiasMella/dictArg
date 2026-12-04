/**
 * Los sonidos de empezar y terminar de grabar.
 *
 * Existen para saber que la app te escuchó **sin mirar la pantalla**: la pastilla está
 * abajo y chiquita, y quien dicta está mirando lo que escribe. Se sintetizan acá con
 * Web Audio en vez de venir de un archivo porque el CSP del webview no deja cargar
 * nada de afuera y un par de osciladores pesan cero.
 *
 * Son cortos, bajitos y con envolvente a propósito: la idea viene de Wispr Flow, pero
 * los de Wispr Flow terminan molestando a fuerza de escucharlos cien veces por día. Por
 * lo mismo se pueden apagar desde Ajustes.
 */

export type Sound = "start" | "end";

export interface Note {
  /** En Hz. */
  frequency: number;
  /** Segundos desde que arranca el sonido. */
  offset: number;
  /** Segundos que dura, con ataque y caída incluidos. */
  duration: number;
}

// Re y La: una quinta justa, que suena a "listo" y no a alarma. Más agudo empieza a
// pinchar el oído; más grave se pierde en los parlantes de una notebook.
const D5 = 587.33;
const A5 = 880;

/**
 * Qué suena en cada caso. `end` es el espejo de `start`: sube al empezar, baja al
 * terminar, y el oído distingue uno del otro sin tener que aprender nada.
 *
 * **Todo el sonido dura menos de 150 ms, y no es por estética.** El de inicio suena
 * con el micrófono ya abierto, así que por los parlantes puede colarse en la
 * grabación. Mientras dure menos que `MIN_VOICED_FRAMES` del controlador (~280 ms),
 * no alcanza para que un clip en silencio pase por uno con voz.
 */
export const NOTES: Record<Sound, readonly Note[]> = {
  start: [
    { frequency: D5, offset: 0, duration: 0.07 },
    { frequency: A5, offset: 0.05, duration: 0.09 },
  ],
  end: [
    { frequency: A5, offset: 0, duration: 0.07 },
    { frequency: D5, offset: 0.05, duration: 0.09 },
  ],
};

/** Pico de cada nota, de 0 a 1. Bajo a propósito: tiene que avisar, no sobresaltar. */
export const VOLUME = 0.08;

/**
 * Cuánto tarda cada nota en llegar al pico. Arrancar de golpe en el pico es lo que
 * hace el "clic" al principio de un tono; 5 ms ya no se oyen como ataque.
 */
const ATTACK_S = 0.005;

/**
 * El "cero" de la envolvente. La rampa exponencial no puede llegar a 0 —es un
 * logaritmo—, y esto está 58 dB debajo del pico: inaudible.
 */
const SILENCE = 0.0001;

/**
 * Margen antes de la primera nota. `currentTime` avanza de a bloques de unos pocos
 * milisegundos, y agendar en un instante que ya pasó hace que la rampa arranque por
 * la mitad: vuelve el clic.
 */
const LEAD_S = 0.01;

/**
 * Si el audio tarda más que esto en habilitarse, el sonido ya no se reproduce.
 *
 * Un "empezó a grabar" que llega un segundo tarde confunde más de lo que ayuda: suena
 * cuando ya estás hablando, o después de que terminaste. En la app no debería pasar
 * —wry habilita el autoplay por defecto—, pero el costo de cubrirlo es esta línea.
 */
const MAX_DELAY_MS = 250;

/**
 * Uno solo para toda la app, creado recién la primera vez que hace falta.
 *
 * Crear uno por sonido va acumulando hilos de audio hasta que el sistema se niega a
 * dar más, y además cada uno arranca con su propia latencia.
 */
let sharedContext: AudioContext | null = null;

function audioContext(): AudioContext | null {
  if (typeof AudioContext === "undefined") return null;
  if (!sharedContext || sharedContext.state === "closed") {
    sharedContext = new AudioContext();
  }
  return sharedContext;
}

/**
 * Reproduce uno de los dos sonidos, si están activados.
 *
 * **Nunca falla.** Es un adorno del dictado, no parte de él: si el audio de salida no
 * anda, el dictado tiene que seguir exactamente igual. Por eso el error se loguea y
 * se traga, y la promesa siempre se resuelve.
 */
export async function playSound(sound: Sound, enabled: boolean): Promise<void> {
  if (!enabled) return;

  try {
    const ctx = audioContext();
    if (!ctx) return;

    if (ctx.state !== "running") {
      const requestedAt = Date.now();
      await ctx.resume();
      if (Date.now() - requestedAt > MAX_DELAY_MS) return;
    }

    const origin = ctx.currentTime + LEAD_S;
    for (const note of NOTES[sound]) {
      playNote(ctx, note, origin);
    }
  } catch (error) {
    console.warn("[dictarg] no se pudo reproducir el sonido:", error);
  }
}

function playNote(ctx: AudioContext, note: Note, origin: number): void {
  const startsAt = origin + note.offset;
  const endsAt = startsAt + note.duration;

  // Seno puro: es la onda más suave que hay. Cualquier otra suma armónicos, y los
  // armónicos son lo que hace que un aviso suene a electrodoméstico.
  const oscillator = ctx.createOscillator();
  oscillator.type = "sine";
  oscillator.frequency.value = note.frequency;

  // Ataque corto y caída exponencial: así se apaga una cuerda pulsada, y es lo que
  // hace que termine sin clic y suene a "blip" y no a pitido.
  const envelope = ctx.createGain();
  envelope.gain.setValueAtTime(SILENCE, startsAt);
  envelope.gain.linearRampToValueAtTime(VOLUME, startsAt + ATTACK_S);
  envelope.gain.exponentialRampToValueAtTime(SILENCE, endsAt);

  oscillator.connect(envelope);
  envelope.connect(ctx.destination);
  oscillator.onended = () => {
    oscillator.disconnect();
    envelope.disconnect();
  };

  oscillator.start(startsAt);
  // Un poco después de que la envolvente llegó al piso, para no cortar la cola.
  oscillator.stop(endsAt + 0.02);
}
