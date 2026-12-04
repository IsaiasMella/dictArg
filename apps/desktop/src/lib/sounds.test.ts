import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { NOTES, VOLUME, type Sound } from "./sounds";

/**
 * Un `AudioContext` de mentira: los tests corren en Node, sin Web Audio. Alcanza con
 * que registre cuántas veces se construyó y cuántos osciladores arrancó.
 */
class FakeAudioContext {
  static created = 0;
  static oscillators = 0;
  static resumed = 0;
  state: AudioContextState;
  currentTime = 0;
  destination = {};
  resume = vi.fn(async () => {
    FakeAudioContext.resumed += 1;
    this.state = "running";
  });

  constructor() {
    FakeAudioContext.created += 1;
    this.state = FakeAudioContext.initialState;
  }

  static initialState: AudioContextState = "running";

  createOscillator() {
    FakeAudioContext.oscillators += 1;
    return {
      type: "",
      frequency: { value: 0 },
      connect: vi.fn(),
      disconnect: vi.fn(),
      start: vi.fn(),
      stop: vi.fn(),
      onended: null,
    };
  }

  createGain() {
    return {
      gain: {
        setValueAtTime: vi.fn(),
        linearRampToValueAtTime: vi.fn(),
        exponentialRampToValueAtTime: vi.fn(),
      },
      connect: vi.fn(),
      disconnect: vi.fn(),
    };
  }
}

/**
 * El módulo guarda un solo contexto para toda la app. Cada test importa uno recién
 * cargado para no heredar el del anterior.
 */
async function loadModule() {
  vi.resetModules();
  return import("./sounds");
}

beforeEach(() => {
  FakeAudioContext.created = 0;
  FakeAudioContext.oscillators = 0;
  FakeAudioContext.resumed = 0;
  FakeAudioContext.initialState = "running";
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("playSound", () => {
  it("apagado no toca el audio en absoluto", async () => {
    vi.stubGlobal("AudioContext", FakeAudioContext);
    const { playSound: sonar } = await loadModule();

    await sonar("start", false);
    await sonar("end", false);

    expect(FakeAudioContext.created).toBe(0);
  });

  it("sin Web Audio no rompe", async () => {
    // El caso de estos mismos tests, y el de cualquier motor que no lo tenga.
    vi.stubGlobal("AudioContext", undefined);
    const { playSound: sonar } = await loadModule();

    await expect(sonar("start", true)).resolves.toBeUndefined();
  });

  it("si el audio falla, se loguea y el dictado sigue", async () => {
    // La jerarquía de fallos: un adorno no puede hacer fracasar un dictado.
    vi.stubGlobal(
      "AudioContext",
      class {
        constructor() {
          throw new Error("sin dispositivo de salida");
        }
      },
    );
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const { playSound: sonar } = await loadModule();

    await expect(sonar("end", true)).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalledOnce();
  });

  it("toca una nota por cada una definida", async () => {
    vi.stubGlobal("AudioContext", FakeAudioContext);
    const { playSound: sonar } = await loadModule();

    await sonar("start", true);

    expect(FakeAudioContext.oscillators).toBe(NOTES.start.length);
  });

  it("reusa un solo contexto para todos los sonidos", async () => {
    vi.stubGlobal("AudioContext", FakeAudioContext);
    const { playSound: sonar } = await loadModule();

    await sonar("start", true);
    await sonar("end", true);
    await sonar("start", true);

    expect(FakeAudioContext.created).toBe(1);
  });

  it("despierta el contexto si quedó suspendido", async () => {
    FakeAudioContext.initialState = "suspended";
    vi.stubGlobal("AudioContext", FakeAudioContext);
    const { playSound: sonar } = await loadModule();

    await sonar("start", true);

    expect(FakeAudioContext.resumed).toBe(1);
    expect(FakeAudioContext.oscillators).toBe(NOTES.start.length);
  });

  it("si el audio tardó en despertar, no suena tarde", async () => {
    // Un "empezó a grabar" que llega un segundo después suena cuando ya estás
    // hablando: mejor nada.
    FakeAudioContext.initialState = "suspended";
    vi.stubGlobal("AudioContext", FakeAudioContext);
    const { playSound: sonar } = await loadModule();
    vi.spyOn(Date, "now").mockReturnValueOnce(0).mockReturnValueOnce(1000);

    await sonar("start", true);

    expect(FakeAudioContext.oscillators).toBe(0);
  });
});

describe("las notas", () => {
  const endOf = (sound: Sound) =>
    Math.max(...NOTES[sound].map((note) => note.offset + note.duration));

  it.each<Sound>(["start", "end"])("%s dura menos de 150 ms", (sound) => {
    // El de inicio suena con el micrófono abierto. Si durara lo que `MIN_VOICED_FRAMES`
    // (~280 ms), podría hacer pasar un clip en silencio por uno con voz.
    expect(endOf(sound)).toBeLessThanOrEqual(0.15);
  });

  it("el de inicio sube y el de fin baja", () => {
    const frequencies = (sound: Sound) => NOTES[sound].map((note) => note.frequency);

    expect(frequencies("start")[0]).toBeLessThan(frequencies("start")[1]);
    expect(frequencies("end")).toEqual([...frequencies("start")].reverse());
  });

  it("es bajito", () => {
    // Dos notas se pisan un instante: la suma tampoco puede pasar de un aviso suave.
    expect(VOLUME * 2).toBeLessThanOrEqual(0.2);
  });
});
