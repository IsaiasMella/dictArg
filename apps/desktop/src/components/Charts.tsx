import { useState, type CSSProperties, type KeyboardEvent } from "react";

import { dayLabel, dictations, num } from "../lib/format";
import { dayKey, type Bucket, type Point } from "../lib/metrics";
import { formatUsd } from "../lib/pricing";

/** "19 nov", o "17 nov al 23 nov" cuando el punto junta varios días. */
const when = (point: Point) =>
  point.from === point.to ? dayLabel(point.from) : `${dayLabel(point.from)} al ${dayLabel(point.to)}`;

const usage = (point: Point) => `${when(point)}: ${dictations(point.dictations)}`;

/**
 * Qué punto se está mirando, con el mouse o con las flechas.
 *
 * El gráfico entero es un solo control: una parada de Tab por barra obligaría a pasar
 * por treinta para llegar a lo que sigue.
 */
function usePicker(count: number, initial: number, step = 1, sticky = false) {
  const [picked, setPicked] = useState<number | null>(null);
  const active = picked ?? initial;
  // Con `sticky`, sacar el mouse deja elegido el último punto que se miró en vez de
  // volver al de arranque.
  const release = sticky ? () => {} : () => setPicked(null);

  const onKeyDown = (event: KeyboardEvent) => {
    const jump = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -step, ArrowDown: step }[event.key];
    if (!jump) return;
    event.preventDefault();
    const next = active + jump;
    if (next >= 0 && next < count) setPicked(next);
  };

  return {
    active,
    picked,
    pick: setPicked,
    control: {
      tabIndex: 0,
      role: "slider",
      "aria-valuemin": 0,
      "aria-valuemax": count - 1,
      "aria-valuenow": active,
      onKeyDown,
      onPointerLeave: release,
      onBlur: release,
    },
  };
}

/** "Lun", para rotular cada barra cuando son pocas. */
const weekday = (key: string) =>
  new Date(`${key}T12:00:00`).toLocaleDateString("es-AR", { weekday: "short" }).replace(".", "");

/**
 * Dictados en el tiempo. Cada vez que se abre la pantalla o se cambia de período arranca
 * en el punto más alto; sacar el mouse deja marcado el último que se miró.
 */
export function Columns({ points }: { points: Point[] }) {
  const max = Math.max(...points.map((point) => point.dictations));
  const peak = points.findIndex((point) => point.dictations === max);
  const { active, pick, control } = usePicker(points.length, peak, 1, true);
  // Con pocas barras, el ancho fijo de las de 30 días deja palitos sueltos en una tarjeta
  // ancha: crecen hasta llenar más o menos la mitad de su columna.
  const few = points.length <= 12;
  const style = { "--bar-max": few ? "44px" : "10px" } as CSSProperties;

  return (
    <div>
      <div
        className={`cols ${few ? "cols--few" : ""}`}
        style={style}
        aria-label="Dictados en el tiempo"
        aria-valuetext={usage(points[active])}
        {...control}
      >
        {points.map((point, index) => (
          <div
            key={index}
            className={`col ${index === active ? "is-on" : ""}`}
            onPointerEnter={() => pick(index)}
          >
            <span
              className="col__bar"
              style={{ height: `${max > 0 ? (point.dictations / max) * 100 : 0}%` }}
            >
              {index === active && (
                <span className={`col__tip ${index < points.length / 2 ? "col__tip--right" : ""}`}>
                  <span>{when(point)}</span>
                  <b>{dictations(point.dictations)}</b>
                </span>
              )}
            </span>
          </div>
        ))}
      </div>
      {few ? (
        <div className="axis axis--each" aria-hidden="true">
          {points.map((point, index) => (
            <span key={point.from} className={index === active ? "is-on" : ""}>
              {weekday(point.from)} {Number(point.from.slice(8))}
            </span>
          ))}
        </div>
      ) : (
        <div className="axis" aria-hidden="true">
          <span>{dayLabel(points[0].from)}</span>
          <span>{dayLabel(points[points.length - 1].to)}</span>
        </div>
      )}
    </div>
  );
}

const WEEKDAYS = ["L", "M", "M", "J", "V", "S", "D"];

/** Un punto por día, de lunes a domingo: más grande y más claro, más dictados. */
export function Dots({ points }: { points: Point[] }) {
  const today = dayKey(new Date());
  const max = Math.max(1, ...points.map((point) => point.dictations));
  const last = points.findIndex((point) => point.from === today);
  const { active, picked, pick, control } = usePicker(last + 1, last, 7);

  return (
    <div>
      <div className="dots" aria-label="Dictados por día" aria-valuetext={usage(points[active])} {...control}>
        {points.map((point, index) => {
          const level = point.dictations / max;
          return (
            <span
              key={point.from}
              className={`dot ${index === picked ? "is-on" : ""}`}
              onPointerEnter={() => pick(index <= last ? index : null)}
            >
              {index <= last && (
                <i
                  style={
                    point.dictations > 0
                      ? {
                          width: 6 + level * 13,
                          height: 6 + level * 13,
                          background: `color-mix(in oklab, var(--celeste) ${Math.round(level * 100)}%, var(--blue-1))`,
                        }
                      : undefined
                  }
                />
              )}
            </span>
          );
        })}
        {WEEKDAYS.map((day, index) => (
          <span key={index} className="dots__day" aria-hidden="true">
            {day}
          </span>
        ))}
      </div>
      <p className="chart__read">{picked === null ? "Cada punto es un día." : usage(points[active])}</p>
    </div>
  );
}

/** Una barra partida en tramos, con su referencia abajo. */
export function Split({ items, format = num }: { items: Bucket[]; format?: (value: number) => string }) {
  return (
    <div>
      <div className="split" aria-hidden="true">
        {items.map(
          (item, index) =>
            item.value > 0 && (
              <span key={item.label} style={{ flexGrow: item.value, background: `var(--blue-${index + 1})` }} />
            ),
        )}
      </div>
      <ul className="split__key">
        {items.map((item, index) => (
          <li key={item.label}>
            <i style={{ background: `var(--blue-${index + 1})` }} />
            <span>{item.label}</span>
            <b>{format(item.value)}</b>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Lo que se fue gastando, acumulado día a día. */
export function Spend({ points }: { points: Point[] }) {
  let sum = 0;
  const totals = points.map((point) => (sum += point.cost));
  const { active, picked, pick, control } = usePicker(points.length, points.length - 1);

  const x = (index: number) => (index / (points.length - 1)) * 100;
  const y = (index: number) => 100 - (sum > 0 ? (totals[index] / sum) * 100 : 0);
  const line = totals.map((_, index) => `${x(index)},${y(index)}`).join(" ");
  const read = `Hasta el ${dayLabel(points[active].to)}: ${formatUsd(totals[active])}`;

  return (
    <div>
      <div
        className="spend"
        aria-label="Costo acumulado"
        aria-valuetext={read}
        {...control}
        onPointerMove={(event) => {
          const box = event.currentTarget.getBoundingClientRect();
          const ratio = (event.clientX - box.left) / box.width;
          pick(Math.round(Math.min(1, Math.max(0, ratio)) * (points.length - 1)));
        }}
      >
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          <polygon points={`0,100 ${line} 100,100`} />
          <polyline points={line} />
        </svg>
        {picked !== null && <span className="spend__cross" style={{ left: `${x(active)}%` }} />}
        <span className="spend__dot" style={{ left: `${x(active)}%`, top: `${y(active)}%` }} />
      </div>
      <p className="chart__read">{read}</p>
    </div>
  );
}
