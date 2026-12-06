import { describe, expect, it } from "vitest";

import {
  RATE_PER_HOUR,
  costOf,
  formatUsd,
  formattingCost,
  ratePerHour,
  tokenCost,
  type FormattingInput,
} from "./pricing";

const NO_TOKENS: FormattingInput = {
  status: "aplicado",
  reason: null,
  model: null,
  inputTokens: null,
  cachedTokens: null,
  outputTokens: null,
  rawChars: 370,
  textChars: 370,
};

describe("tokenCost", () => {
  it("cobra la entrada, la caché y la salida cada una a su tarifa", () => {
    // 1M de entrada de los que 400k salieron de caché, más 1M de salida.
    expect(tokenCost("openai/gpt-oss-20b", 1_000_000, 400_000, 1_000_000)).toBeCloseTo(
      0.6 * 0.075 + 0.4 * 0.0375 + 0.3,
      10,
    );
  });

  it("no deja que la caché supere a la entrada", () => {
    expect(tokenCost("openai/gpt-oss-20b", 100, 500, 0)).toBeCloseTo((100 * 0.0375) / 1e6, 12);
  });
});

describe("formattingCost", () => {
  it("con tokens guardados es exacto", () => {
    const use = { ...NO_TOKENS, model: "openai/gpt-oss-20b", inputTokens: 2_000_000, cachedTokens: 0, outputTokens: 0 };
    expect(formattingCost(use)).toEqual({ cost: 0.15, estimated: false });
  });

  it("sin tokens, estima los dictados que Groq contestó", () => {
    const result = formattingCost(NO_TOKENS);
    expect(result.estimated).toBe(true);
    // 1250 + 100 tokens de entrada, 150 + 100 de salida.
    expect(result.cost).toBeCloseTo((1350 * 0.075 + 250 * 0.3) / 1e6, 12);
  });

  it("una respuesta rechazada por la revisión también se pagó", () => {
    expect(formattingCost({ ...NO_TOKENS, status: "fallback", reason: "palabra_nueva" }).cost).toBeGreaterThan(0);
  });

  it("no cobra lo que nunca llegó a Groq", () => {
    for (const reason of ["desactivado", "sin_credencial", "timeout", "red", "http_429"]) {
      const status = reason === "desactivado" ? "omitido" : "fallback";
      expect(formattingCost({ ...NO_TOKENS, status, reason })).toEqual({ cost: 0, estimated: false });
    }
    expect(formattingCost({ ...NO_TOKENS, status: null })).toEqual({ cost: 0, estimated: false });
  });
});

describe("ratePerHour", () => {
  it("devuelve la tarifa del modelo que se usa hoy", () => {
    expect(ratePerHour("nova-3")).toBe(0.258);
  });

  it("conserva las tarifas de los modelos retirados", () => {
    // El historial viejo se sigue cotizando a lo que costó entonces, no a lo que
    // costaría hoy: el costo no se recalcula retroactivamente.
    expect(ratePerHour("whisper-large-v3")).toBe(0.111);
    expect(ratePerHour("whisper-large-v3-turbo")).toBe(0.04);
  });

  it("cae al modelo actual si el guardado no está en la tabla", () => {
    expect(ratePerHour("modelo-que-no-existe")).toBe(RATE_PER_HOUR["nova-3"]);
    expect(ratePerHour("")).toBe(RATE_PER_HOUR["nova-3"]);
  });
});

describe("costOf", () => {
  it("cobra por hora de audio", () => {
    expect(costOf(3600, "nova-3")).toBeCloseTo(0.258, 10);
    expect(costOf(1800, "nova-3")).toBeCloseTo(0.129, 10);
  });

  it("no cobra por duraciones vacías, negativas o rotas", () => {
    expect(costOf(0, "nova-3")).toBe(0);
    expect(costOf(-30, "nova-3")).toBe(0);
    expect(costOf(Number.NaN, "nova-3")).toBe(0);
    expect(costOf(Number.POSITIVE_INFINITY, "nova-3")).toBe(0);
  });
});

/**
 * La tarjeta de Inicio tiene que dar
 * **exactamente** el mismo número que el Dashboard.
 *
 * Inicio agrupa en SQL (`usageSummary().byModel`) y el Dashboard suma fila por fila
 * (`metrics.accumulate`). Son dos caminos distintos hacia el mismo total, y sólo
 * coinciden porque el costo es lineal en los segundos. Si alguien le agrega a la
 * tarifa un mínimo por pedido o un redondeo, dejan de coincidir — y este test es el
 * que lo va a decir.
 */
describe("Inicio y Dashboard cotizan igual", () => {
  const rows = [
    { seconds: 130, model: "nova-3" },
    { seconds: 45, model: "nova-3" },
    { seconds: 900, model: "whisper-large-v3" },
    { seconds: 62, model: "whisper-large-v3-turbo" },
    { seconds: 7, model: "nova-3" },
    { seconds: 300, model: "" },
  ];

  it("el agrupado por modelo da lo mismo que fila por fila", () => {
    const rowByRow = rows.reduce((t, r) => t + costOf(r.seconds, r.model), 0);

    const byModel = new Map<string, number>();
    for (const row of rows) {
      byModel.set(row.model, (byModel.get(row.model) ?? 0) + row.seconds);
    }
    const grouped = [...byModel].reduce((t, [model, seconds]) => t + costOf(seconds, model), 0);

    expect(grouped).toBeCloseTo(rowByRow, 12);
  });
});

describe("formatUsd", () => {
  it("usa cuatro decimales por debajo del centavo", () => {
    // Con dos decimales, cualquier uso corto muestra US$0.00 y se lee como error.
    expect(formatUsd(0.0043)).toBe("US$0.0043");
  });

  it("usa dos decimales de un centavo para arriba", () => {
    expect(formatUsd(1.5)).toBe("US$1.50");
    expect(formatUsd(0.01)).toBe("US$0.01");
  });

  it("muestra el cero sin decimales largos", () => {
    expect(formatUsd(0)).toBe("US$0.00");
  });
});
