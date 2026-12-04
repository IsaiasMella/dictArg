import { useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";

import { listUsageRows } from "./db";
import { EVENTS } from "./events";
import { computeMetrics, type Metrics } from "./metrics";

/**
 * Las métricas del uso, calculadas una sola vez por cambio del historial.
 *
 * Dos pantallas muestran los mismos números y `listUsageRows` trae la tabla entera. El
 * caché es de módulo y no un contexto de React: alcanza y no agrega un proveedor.
 */

let cache: { metrics: Metrics | null } | null = null;
let inFlight: Promise<Metrics | null> | null = null;

/** Quién quiere enterarse cuando el caché se renueva. */
const subscribers = new Set<(metrics: Metrics | null) => void>();

async function recompute(): Promise<Metrics | null> {
  // Si ya hay una consulta en curso, se comparte en vez de largar otra: las dos
  // pantallas se montan casi al mismo tiempo y las dos piden lo mismo.
  inFlight ??= listUsageRows()
    .then((rows) => computeMetrics(rows))
    .catch(() => null)
    .finally(() => {
      inFlight = null;
    });

  const metrics = await inFlight;
  cache = { metrics };
  subscribers.forEach((notify) => notify(metrics));
  return metrics;
}

/** Tira el caché. Lo llama el listener de `historyChanged`. */
function invalidate(): void {
  cache = null;
  void recompute();
}

// Un solo listener para todo el módulo, montado la primera vez que alguien usa el hook.
let listening = false;

function listenForChanges(): void {
  if (listening) return;
  listening = true;
  void listen(EVENTS.historyChanged, invalidate);
}

export interface MetricsState {
  metrics: Metrics | null;
  loading: boolean;
}

export function useMetrics(): MetricsState {
  const [state, setState] = useState<MetricsState>(() =>
    cache ? { metrics: cache.metrics, loading: false } : { metrics: null, loading: true },
  );

  useEffect(() => {
    listenForChanges();

    const notify = (metrics: Metrics | null) => setState({ metrics, loading: false });
    subscribers.add(notify);

    if (cache) {
      notify(cache.metrics);
    } else {
      void recompute();
    }

    return () => {
      subscribers.delete(notify);
    };
  }, []);

  return state;
}
