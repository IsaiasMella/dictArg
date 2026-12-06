import { describe, expect, it } from "vitest";

import type { FormattingUse, UsageRow } from "./db";
import { TYPING_WPM, computeMetrics, series } from "./metrics";

/**
 * Las fechas se construyen en hora **local**, no en UTC.
 *
 * `computeMetrics` trabaja con días del calendario del usuario (`startOfDay`,
 * `getHours`, `getDay`), así que un test escrito con `"2026-09-06T00:00:00Z"` pasa o
 * falla según la zona horaria de la máquina que lo corre. Ésa es exactamente la clase
 * de error que estos tests existen para atajar.
 */
/** Sin formateo: que los tests de siempre sigan midiendo sólo la transcripción. */
const UNFORMATTED: FormattingUse = {
  status: "omitido",
  reason: "desactivado",
  model: null,
  inputTokens: null,
  cachedTokens: null,
  outputTokens: null,
  rawChars: 0,
  textChars: 0,
};

function row(
  date: Date,
  {
    seconds = 60,
    words = 100,
    model = "nova-3",
    formatting = UNFORMATTED,
  }: Partial<Omit<UsageRow, "createdAt">> = {},
): UsageRow {
  return { createdAt: date.toISOString(), seconds, words, model, formatting };
}

/** Un día a las 10 de la mañana, hora local. */
function day(year: number, month: number, dayOfMonth: number, hour = 10): Date {
  return new Date(year, month - 1, dayOfMonth, hour, 0, 0, 0);
}

const TODAY = day(2026, 9, 6, 15);

describe("computeMetrics", () => {
  it("suma Deepgram y Groq y los informa por separado", () => {
    const formatted: FormattingUse = {
      ...UNFORMATTED,
      status: "aplicado",
      reason: null,
      model: "openai/gpt-oss-20b",
      inputTokens: 1_000_000,
      cachedTokens: 0,
      outputTokens: 0,
    };
    const m = computeMetrics([row(day(2026, 9, 6), { seconds: 3600, formatting: formatted })], TODAY)!;
    expect(m.total.transcriptionCost).toBeCloseTo(0.258, 10);
    expect(m.total.formattingCost).toBeCloseTo(0.075, 10);
    expect(m.total.cost).toBeCloseTo(0.333, 10);
    expect(m.estimatedFormatting).toBe(0);
  });

  it("cuenta cuántos dictados tienen el formateo estimado", () => {
    const old: FormattingUse = { ...UNFORMATTED, status: "aplicado", reason: null, rawChars: 100, textChars: 100 };
    const m = computeMetrics([row(day(2026, 9, 6), { formatting: old })], TODAY)!;
    expect(m.estimatedFormatting).toBe(1);
    expect(m.total.formattingCost).toBeGreaterThan(0);
  });

  it("devuelve null sin dictados", () => {
    expect(computeMetrics([], TODAY)).toBeNull();
  });

  it("suma los totales", () => {
    const m = computeMetrics(
      [
        row(day(2026, 9, 6), { seconds: 30, words: 50 }),
        row(day(2026, 9, 6), { seconds: 90, words: 150 }),
      ],
      TODAY,
    );

    expect(m?.total.dictations).toBe(2);
    expect(m?.total.seconds).toBe(120);
    expect(m?.total.words).toBe(200);
  });

  it("separa hoy, la semana y el mes por día de calendario", () => {
    const m = computeMetrics(
      [
        row(day(2026, 9, 6)), // hoy
        row(day(2026, 9, 2)), // esta semana
        row(day(2026, 8, 20)), // este mes (30 días)
        row(day(2026, 6, 1)), // más viejo
      ],
      TODAY,
    );

    expect(m?.today.dictations).toBe(1);
    expect(m?.week.dictations).toBe(2);
    expect(m?.month.dictations).toBe(3);
    expect(m?.total.dictations).toBe(4);
  });

  it("cuenta la semana por días del almanaque, no por 168 horas", () => {
    // Un dictado de hace 5 días a las 23:00 entra, aunque el reloj diga otra cosa:
    // la semana se cuenta por días, que es lo que la persona quiere decir.
    const m = computeMetrics([row(day(2026, 9, 1, 23))], TODAY);
    expect(m?.week.dictations).toBe(1);
  });

  describe("racha", () => {
    it("cuenta los días seguidos hasta hoy", () => {
      const m = computeMetrics(
        [row(day(2026, 9, 4)), row(day(2026, 9, 5)), row(day(2026, 9, 6))],
        TODAY,
      );
      expect(m?.streak).toBe(3);
    });

    it("sigue viva si hoy todavía no dictaste", () => {
      // Cortarla a la medianoche sería castigar por no haber empezado el día
      // dictando. Se cuenta desde ayer.
      const m = computeMetrics([row(day(2026, 9, 4)), row(day(2026, 9, 5))], TODAY);
      expect(m?.streak).toBe(2);
    });

    it("se corta con un día salteado", () => {
      const m = computeMetrics(
        [row(day(2026, 9, 1)), row(day(2026, 9, 2)), row(day(2026, 9, 6))],
        TODAY,
      );
      expect(m?.streak).toBe(1);
    });

    it("es cero si el último dictado es de anteayer o antes", () => {
      const m = computeMetrics([row(day(2026, 9, 3))], TODAY);
      expect(m?.streak).toBe(0);
    });

    it("varios dictados en el mismo día cuentan como un día", () => {
      const m = computeMetrics(
        [row(day(2026, 9, 6, 9)), row(day(2026, 9, 6, 18)), row(day(2026, 9, 5))],
        TODAY,
      );
      expect(m?.streak).toBe(2);
      expect(m?.activeDays).toBe(2);
    });

    it("el audio por día se divide por los días con uso, no por los transcurridos", () => {
      // Es lo que contesta "cuánto grabo por día". Contra los días corridos, un fin de
      // semana sin trabajar hunde el número a la mitad y deja de decir nada.
      const m = computeMetrics(
        [
          row(day(2026, 9, 1), { seconds: 120 }),
          row(day(2026, 9, 1), { seconds: 60 }),
          row(day(2026, 9, 6), { seconds: 60 }),
        ],
        TODAY,
      );

      // 240 segundos en dos días con uso, aunque hayan pasado seis.
      expect(m?.activeDays).toBe(2);
      expect(m?.daysSinceFirst).toBe(6);
      expect(m?.secondsPerActiveDay).toBe(120);
    });
  });

  it("cuenta los días desde el primero incluyendo hoy", () => {
    const m = computeMetrics([row(day(2026, 9, 4)), row(day(2026, 9, 6))], TODAY);
    expect(m?.daysSinceFirst).toBe(3);
  });

  it("un solo dictado hoy da un día, no cero", () => {
    const m = computeMetrics([row(day(2026, 9, 6))], TODAY);
    expect(m?.daysSinceFirst).toBe(1);
  });

  it("encuentra el día con más dictados", () => {
    const m = computeMetrics(
      [
        row(day(2026, 9, 4)),
        row(day(2026, 9, 5)),
        row(day(2026, 9, 5)),
        row(day(2026, 9, 5)),
        row(day(2026, 9, 6)),
      ],
      TODAY,
    );
    expect(m?.bestDay.dictations).toBe(3);
  });

  describe("mediana de duración", () => {
    it("con una cantidad impar toma el del medio", () => {
      const m = computeMetrics(
        [
          row(day(2026, 9, 6), { seconds: 10 }),
          row(day(2026, 9, 6), { seconds: 100 }),
          row(day(2026, 9, 6), { seconds: 40 }),
        ],
        TODAY,
      );
      expect(m?.medianSeconds).toBe(40);
    });

    it("con una cantidad par promedia los dos del medio", () => {
      const m = computeMetrics(
        [
          row(day(2026, 9, 6), { seconds: 10 }),
          row(day(2026, 9, 6), { seconds: 20 }),
          row(day(2026, 9, 6), { seconds: 40 }),
          row(day(2026, 9, 6), { seconds: 100 }),
        ],
        TODAY,
      );
      expect(m?.medianSeconds).toBe(30);
    });

    it("no depende del orden en que vengan las filas", () => {
      const seconds = [90, 5, 45, 200, 12];
      const rows = seconds.map((s) => row(day(2026, 9, 6), { seconds: s }));
      const reversed = [...rows].reverse();
      expect(computeMetrics(rows, TODAY)?.medianSeconds).toBe(
        computeMetrics(reversed, TODAY)?.medianSeconds,
      );
    });
  });

  it("clasifica las duraciones en los cuatro tramos, con los bordes donde dice", () => {
    const m = computeMetrics(
      [
        row(day(2026, 9, 6), { seconds: 9 }), // menos de 10
        row(day(2026, 9, 6), { seconds: 10 }), // 10 a 30
        row(day(2026, 9, 6), { seconds: 29 }), // 10 a 30
        row(day(2026, 9, 6), { seconds: 30 }), // 30 a 60
        row(day(2026, 9, 6), { seconds: 60 }), // más de 1 min
      ],
      TODAY,
    );

    expect(m?.durations.map((d) => d.value)).toEqual([1, 2, 1, 1]);
  });

  it("pone el lunes primero en los días de la semana", () => {
    // 2026-09-07 es lunes.
    const m = computeMetrics([row(day(2026, 9, 7))], day(2026, 9, 7, 15));
    expect(m?.weekdays[0]).toEqual({ label: "Lun", value: 1 });
    expect(m?.weekdays[6].label).toBe("Dom");
  });

  it("agrupa por hora local del dictado", () => {
    const m = computeMetrics([row(day(2026, 9, 6, 14))], TODAY);
    expect(m?.hours[14].value).toBe(1);
    expect(m?.hours[13].value).toBe(0);
  });

  it("agrupa por modelo y ordena por segundos", () => {
    const m = computeMetrics(
      [
        row(day(2026, 9, 6), { seconds: 10, model: "whisper-large-v3" }),
        row(day(2026, 9, 6), { seconds: 100, model: "nova-3", formatting: UNFORMATTED }),
      ],
      TODAY,
    );

    expect(m?.models[0].model).toBe("nova-3");
    expect(m?.models).toHaveLength(2);
  });

  it("nombra los modelos vacíos en vez de mostrar una fila en blanco", () => {
    const m = computeMetrics([row(day(2026, 9, 6), { model: "" })], TODAY);
    expect(m?.models[0].model).toBe("(sin registrar)");
  });

  describe("proyección mensual", () => {
    it("recién instalada divide por los días de uso, no por 30", () => {
      // Con tres días de uso, dividir por 30 daría una proyección diez veces más
      // chica que la realidad y no serviría para decidir nada.
      const m = computeMetrics([row(day(2026, 9, 4)), row(day(2026, 9, 6))], TODAY);
      expect(m?.projectionDays).toBe(3);
    });

    it("con más de un mes encima se estabiliza en 30", () => {
      const m = computeMetrics([row(day(2026, 5, 1)), row(day(2026, 9, 6))], TODAY);
      expect(m?.projectionDays).toBe(30);
    });
  });

  it("calcula el ahorro contra tipear, y nunca lo deja negativo", () => {
    // 400 palabras a 40 ppm son 10 minutos de tipeo contra 1 minuto de dictado.
    const m = computeMetrics([row(day(2026, 9, 6), { seconds: 60, words: 400 })], TODAY);

    expect(m?.typingHours).toBeCloseTo(400 / TYPING_WPM / 60, 10);
    expect(m?.savedHours).toBeGreaterThan(0);

    // Un dictado larguísimo con dos palabras: tipearlo hubiera sido más rápido.
    // El cartel dice "ahorraste", así que el piso es cero, no un número negativo.
    const slow = computeMetrics([row(day(2026, 9, 6), { seconds: 3600, words: 2 })], TODAY);
    expect(slow?.savedHours).toBe(0);
  });

  it("no divide por cero cuando no hay palabras ni segundos", () => {
    const m = computeMetrics([row(day(2026, 9, 6), { seconds: 0, words: 0 })], TODAY);

    expect(m?.wordsPerMinute).toBe(0);
    expect(m?.costPerThousandWords).toBe(0);
    expect(m?.averageSeconds).toBe(0);
    expect(Number.isFinite(m?.projectedMonthlyCost ?? Number.NaN)).toBe(true);
  });

  describe("filas con la fecha rota", () => {
    it("ignora una fila corrupta y calcula con el resto", () => {
      const m = computeMetrics(
        [
          { createdAt: "no soy una fecha", seconds: 60, words: 100, model: "nova-3", formatting: UNFORMATTED },
          row(day(2026, 9, 4)),
          row(day(2026, 9, 6)),
        ],
        TODAY,
      );

      expect(m?.total.dictations).toBe(2);
      expect(m?.daysSinceFirst).toBe(3);
      expect(Number.isNaN(m?.daysSinceFirst ?? Number.NaN)).toBe(false);
    });

    it("no se rompe si la corrupta es la primera del arreglo", () => {
      const m = computeMetrics(
        [
          { createdAt: "", seconds: 30, words: 10, model: "nova-3", formatting: UNFORMATTED },
          row(day(2026, 9, 6)),
        ],
        TODAY,
      );

      expect(m?.firstAt.getTime()).not.toBeNaN();
      expect(m?.lastAt.getTime()).not.toBeNaN();
      expect(m?.streak).toBe(1);
    });

    it("devuelve null si TODAS las fechas están rotas", () => {
      // Devolver ceros se leería como "no usaste la app", que es falso y peor que
      // no mostrar nada.
      const m = computeMetrics(
        [{ createdAt: "basura", seconds: 60, words: 100, model: "nova-3", formatting: UNFORMATTED }],
        TODAY,
      );
      expect(m).toBeNull();
    });
  });
});

describe("series", () => {
  const m = computeMetrics(
    [row(day(2026, 9, 6)), row(day(2026, 9, 6)), row(day(2026, 9, 4)), row(day(2026, 8, 30))],
    TODAY,
  )!;

  it("incluye los días sin dictados y termina en el día pedido", () => {
    const points = series(m.days, 3, 1, TODAY);
    expect(points.map((p) => [p.from, p.dictations])).toEqual([
      ["2026-09-04", 1],
      ["2026-09-05", 0],
      ["2026-09-06", 2],
    ]);
  });

  it("junta varios días en un tramo", () => {
    const [previous, latest] = series(m.days, 2, 7, TODAY);
    expect([previous.from, previous.to, previous.dictations]).toEqual(["2026-08-24", "2026-08-30", 1]);
    expect([latest.from, latest.to, latest.dictations]).toEqual(["2026-08-31", "2026-09-06", 3]);
    expect(latest.cost).toBeCloseTo(m.total.cost * 0.75);
  });
});
