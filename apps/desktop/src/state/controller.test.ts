import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { EVENTS } from "../lib/events";
import { CLIP_GRACE_MS, DictationController, MAX_CLIP_MS, MIN_CLIP_MS, saveAndPaste } from "./controller";
import { DictationError } from "./types";

/** Los dobles de todo lo que el controlador toca afuera: micrófono, Rust y base. */
const fakes = vi.hoisted(() => ({
  listeners: new Map<string, (event: { payload: unknown }) => void>(),
  level: 1,
  clipMs: 2000,
  recorder: { warmUp: vi.fn(), start: vi.fn(), stop: vi.fn(), cancel: vi.fn(), release: vi.fn() },
  providerKeys: vi.fn(),
  transcribe: vi.fn(),
  saveTranscription: vi.fn(),
  injectText: vi.fn(),
  dictationAck: vi.fn(),
}));

vi.mock("@tauri-apps/api/event", () => ({
  emit: vi.fn(async () => undefined),
  listen: vi.fn(async (name: string, handler: (event: { payload: unknown }) => void) => {
    fakes.listeners.set(name, handler);
    return () => fakes.listeners.delete(name);
  }),
}));

vi.mock("../lib/audio", () => ({
  Recorder: class {
    micReady = true;
    warmUp = fakes.recorder.warmUp;
    start = fakes.recorder.start;
    stop = fakes.recorder.stop;
    cancel = fakes.recorder.cancel;
    release = fakes.recorder.release;
    level = () => fakes.level;
  },
}));

vi.mock("../lib/bridge", () => ({
  dictationAck: fakes.dictationAck,
  getSettings: vi.fn(async () => ({
    language: "es",
    restoreClipboard: true,
    showPillWhenIdle: true,
    micDeviceId: null,
    historyRetentionDays: 90,
    playSounds: false,
    effectiveShortcut: "Ctrl+Super",
  })),
  injectText: fakes.injectText,
  openSettingsWindow: vi.fn(async () => undefined),
  placePill: vi.fn(async () => undefined),
}));

vi.mock("../lib/db", () => ({
  pruneOldTranscriptions: vi.fn(async () => 0),
  saveTranscription: fakes.saveTranscription,
}));

vi.mock("../lib/transcription", () => ({
  providerKeys: fakes.providerKeys,
  transcribe: fakes.transcribe,
}));

const dictated = {
  text: "Llamar al contador.",
  model: "nova-3",
  raw: "llamar al contador",
  formatting: { status: "aplicado", reason: null, usage: null },
};

let controller: DictationController;

beforeEach(async () => {
  vi.useFakeTimers();
  vi.stubGlobal("window", globalThis);
  // Node 20 no lo trae.
  vi.stubGlobal("navigator", {});

  fakes.level = 1;
  fakes.clipMs = 2000;
  fakes.recorder.warmUp.mockReset().mockResolvedValue(undefined);
  fakes.recorder.start.mockReset().mockImplementation(async () => Date.now());
  fakes.recorder.stop.mockReset().mockImplementation(async () => ({
    blob: new Blob(["audio"]),
    durationMs: fakes.clipMs,
    fileName: "dictado.webm",
  }));
  fakes.recorder.cancel.mockReset();
  fakes.providerKeys.mockReset().mockResolvedValue({ transcription: true, formatting: true });
  fakes.transcribe.mockReset().mockResolvedValue(dictated);
  fakes.saveTranscription.mockReset().mockResolvedValue(undefined);
  fakes.injectText.mockReset().mockResolvedValue(undefined);
  fakes.dictationAck.mockReset();

  controller = new DictationController();
  await controller.init();
});

afterEach(() => {
  controller.dispose();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const status = () => controller.current.status;

/** Lo que manda Rust cuando se aprieta o se suelta el atajo. */
function press(action: "toggle" | "start" | "stop", seq = 1): void {
  fakes.listeners.get(EVENTS.toggle)?.({ payload: { action, seq } });
}

/** Empieza a grabar y habla el tiempo suficiente para que cuente como voz. */
async function speak(): Promise<void> {
  await controller.toggle();
  await vi.advanceTimersByTimeAsync(500);
}

describe("un dictado", () => {
  it("graba, transcribe, guarda, pega y vuelve al reposo", async () => {
    const states: string[] = [];
    controller.subscribe((snapshot) => states.push(snapshot.status));

    await speak();
    await controller.toggle();

    expect(fakes.saveTranscription).toHaveBeenCalledWith(
      expect.objectContaining({ text: dictated.text, rawText: dictated.raw, durationSeconds: 2 }),
    );
    expect(fakes.injectText).toHaveBeenCalledWith(dictated.text, true);

    await vi.runAllTimersAsync();
    expect(states).toEqual(["idle", "recording", "processing", "success", "idle"]);
  });

  it("sin la key de Deepgram avisa y no abre el micrófono", async () => {
    fakes.providerKeys.mockResolvedValue({ transcription: false, formatting: true });
    await controller.reloadSettings();

    await controller.toggle();

    expect(status()).toBe("error");
    expect(fakes.recorder.warmUp).not.toHaveBeenCalled();
  });

  it("una pulsación accidental no se transcribe", async () => {
    fakes.clipMs = MIN_CLIP_MS - 1;

    await speak();
    await controller.toggle();

    expect(status()).toBe("idle");
    expect(fakes.transcribe).not.toHaveBeenCalled();
  });

  it("un clip en silencio no se transcribe", async () => {
    fakes.level = 0;

    await speak();
    await controller.toggle();

    expect(controller.current.message).toBe("No se escuchó nada.");
    expect(fakes.transcribe).not.toHaveBeenCalled();
  });

  it("una transcripción vacía no se guarda ni se pega", async () => {
    fakes.transcribe.mockResolvedValue({ ...dictated, text: "" });

    await speak();
    await controller.toggle();

    expect(controller.current.message).toBe("No se escuchó nada.");
    expect(fakes.saveTranscription).not.toHaveBeenCalled();
    expect(fakes.injectText).not.toHaveBeenCalled();
  });

  it("si la transcripción falla, lo dice y se puede volver a dictar", async () => {
    fakes.transcribe.mockRejectedValueOnce(new DictationError("Sin conexión con Deepgram."));

    await speak();
    await controller.toggle();
    expect(controller.current).toMatchObject({
      status: "error",
      message: "Sin conexión con Deepgram.",
    });

    await speak();
    await controller.toggle();
    expect(status()).toBe("success");
  });

  it("si el micrófono falla, vuelve al reposo solo", async () => {
    fakes.recorder.warmUp.mockRejectedValueOnce(new DictationError("El micrófono está silenciado."));

    await controller.toggle();
    expect(status()).toBe("error");

    await vi.runAllTimersAsync();
    expect(status()).toBe("idle");
  });
});

describe("el atajo", () => {
  it("le contesta a Rust aunque después no se pueda grabar", () => {
    fakes.recorder.warmUp.mockRejectedValueOnce(new Error("sin micrófono"));

    press("toggle", 7);

    expect(fakes.dictationAck).toHaveBeenCalledWith(7);
  });

  it("soltarlo mientras el micrófono se abre frena la grabación", async () => {
    press("start");
    press("stop");
    await vi.advanceTimersByTimeAsync(0);

    expect(fakes.recorder.stop).toHaveBeenCalledOnce();
    expect(status()).not.toBe("recording");
  });

  it("se ignora mientras se transcribe", async () => {
    let finish = (_: typeof dictated) => {};
    fakes.transcribe.mockReturnValue(new Promise((resolve) => (finish = resolve)));

    await speak();
    const stopping = controller.toggle();
    await vi.advanceTimersByTimeAsync(0);
    expect(status()).toBe("processing");

    press("start");
    expect(fakes.recorder.start).toHaveBeenCalledOnce();

    finish(dictated);
    await stopping;
    expect(status()).toBe("success");
  });

  it("empieza otro dictado aunque todavía se vea el «Listo» del anterior", async () => {
    await speak();
    await controller.toggle();
    expect(status()).toBe("success");

    press("start");
    await vi.advanceTimersByTimeAsync(0);

    expect(status()).toBe("recording");
  });

  it("no dicta mientras se está eligiendo uno nuevo", async () => {
    controller.setCapturing(true);
    await controller.toggle();
    expect(status()).toBe("idle");
  });
});

describe("el tope de duración", () => {
  it("pregunta al llegar y, si nadie contesta, transcribe lo grabado", async () => {
    await controller.toggle();

    await vi.advanceTimersByTimeAsync(MAX_CLIP_MS);
    expect(controller.current.cutsAt).toBe(Date.now() + CLIP_GRACE_MS);

    await vi.advanceTimersByTimeAsync(CLIP_GRACE_MS);
    expect(fakes.injectText).toHaveBeenCalledWith(dictated.text, true);
  });

  it("el atajo contesta que sí: sigue grabando y vuelve a preguntar", async () => {
    await controller.toggle();
    await vi.advanceTimersByTimeAsync(MAX_CLIP_MS);

    await controller.toggle();
    await vi.advanceTimersByTimeAsync(CLIP_GRACE_MS);
    expect(status()).toBe("recording");
    expect(controller.current.cutsAt).toBeUndefined();

    await vi.advanceTimersByTimeAsync(MAX_CLIP_MS - CLIP_GRACE_MS);
    expect(controller.current.cutsAt).toBeDefined();
  });
});

describe("guardar el dictado y pegarlo", () => {
  const pasteError = "No se pudo dejar el texto en el portapapeles.";

  it("guarda antes de pegar", async () => {
    const steps: string[] = [];

    await saveAndPaste(
      async () => {
        steps.push("guardar");
        return true;
      },
      async () => {
        steps.push("pegar");
      },
    );

    expect(steps).toEqual(["guardar", "pegar"]);
  });

  it("si el pegado falla, el error dice que quedó en el Historial", async () => {
    const error = await saveAndPaste(
      async () => true,
      () => Promise.reject(pasteError),
    ).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(DictationError);
    expect((error as DictationError).message).toBe(pasteError);
    expect((error as DictationError).hint).toBe(
      "Quedó guardado en el Historial para copiarlo desde ahí.",
    );
  });

  it.each([
    ["devuelve que no guardó", async () => false],
    ["tira un error", () => Promise.reject(new Error("database is locked"))],
  ])("si el guardado %s, el dictado se pega igual", async (_, save) => {
    const paste = vi.fn(async () => undefined);
    await saveAndPaste(save, paste);
    expect(paste).toHaveBeenCalledOnce();
  });

  it("si fallan los dos, el error no promete el Historial", async () => {
    const error = await saveAndPaste(
      async () => false,
      () => Promise.reject(pasteError),
    ).catch((e: unknown) => e);

    expect((error as DictationError).hint).toBe("Tampoco se pudo guardar en el Historial.");
  });
});
