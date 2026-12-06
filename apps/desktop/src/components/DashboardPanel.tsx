import { useState, type ReactNode } from "react";

import {
  comma,
  dayLabel,
  dictations,
  duration,
  monthLabel,
  num,
  shortDate,
} from "../lib/format";
import { TYPING_WPM, series, type Metrics, type Period } from "../lib/metrics";
import { useMetrics } from "../lib/useMetrics";
import { formatUsd, ratePerHour } from "../lib/pricing";
import { Columns, Dots, Spend, Split } from "./Charts";
import PanelHeader from "./PanelHeader";
import Stat from "./Stat";

/**
 * Todo lo que se puede saber del uso a partir del historial local.
 *
 * Las cuentas viven en `lib/metrics.ts`; acá sólo se muestran.
 */
export default function DashboardPanel() {
  const { metrics, loading } = useMetrics();

  if (loading) {
    return (
      <>
        <PanelHeader title="Dashboard" subtitle="Tu uso de dictArg, medido." />
        <div className="panel__body scroll">
          <div className="stats">
            <span className="skeleton skeleton--card" />
            <span className="skeleton skeleton--card" />
            <span className="skeleton skeleton--card" />
            <span className="skeleton skeleton--card" />
          </div>
          <div className="skeleton skeleton--row skeleton--chart" />
        </div>
      </>
    );
  }

  if (!metrics) {
    return (
      <>
        <PanelHeader title="Dashboard" subtitle="Tu uso de dictArg, medido." />
        <div className="panel__body scroll">
          <div className="empty">
            <span className="empty__title">Todavía no hay nada que medir</span>
            <span className="empty__note">
              En cuanto dictes por primera vez, acá va a aparecer cuánto usás dictArg, cuánto
              hablaste y cuánto cuestan las APIs de transcripción y formateo.
            </span>
          </div>
        </div>
      </>
    );
  }

  const m = metrics;
  const costPerDictation = m.total.dictations > 0 ? m.total.cost / m.total.dictations : 0;
  const spoken = m.total.seconds / 3600;
  const longest = Math.max(m.typingHours, spoken);
  const now = new Date();
  // La grilla de actividad va de lunes a domingo, así que termina el domingo que viene.
  const sunday = new Date(now);
  sunday.setDate(now.getDate() + ((7 - now.getDay()) % 7));

  return (
    <>
      <PanelHeader title="Dashboard" subtitle="Tu uso de dictArg, medido." />
      <div className="panel__body scroll">
        <div className="stats">
          <Stat value={num(m.total.dictations)} label="Dictados" />
          <Stat value={duration(m.total.seconds)} label="Audio total" />
          <Stat value={num(m.total.words)} label="Palabras" />
          <Stat value={`${num(m.daysSinceFirst)} d`} label={`Desde el ${shortDate(m.firstAt)}`} />
        </div>

        <div className="charts">
          <UsageCard m={m} />

          {/* Dos columnas sueltas y no una grilla: las tarjetas tienen alturas distintas. */}
          <div className="charts__col">
            <Card title="Tu actividad" value={comma(m.perActiveDay)} note="dictados por día de uso">
              <Dots points={series(m.days, 35, 1, sunday)} />
              <Rows
                items={[
                  ["Audio por día de uso", duration(m.secondsPerActiveDay)],
                  [`Mejor día, ${dayLabel(m.bestDay.day)}`, dictations(m.bestDay.dictations)],
                ]}
              />
            </Card>

            <Card title="Duración de tus dictados" value={duration(m.averageSeconds)} note="de promedio">
              <Split items={m.durations} />
              <Rows
                items={[
                  ["Mediana", duration(m.medianSeconds)],
                  ["El más largo", duration(m.longestSeconds)],
                ]}
              />
            </Card>
          </div>

          <div className="charts__col">
            <Card title="Tiempo ahorrado" value={duration(m.savedHours * 3600)}>
              <div className="versus">
                <Versus label={`Tipeando a ${TYPING_WPM} ppm`} hours={m.typingHours} max={longest} />
                <Versus label="Dictando" hours={spoken} max={longest} on />
              </div>
              <Rows items={[["Palabras por minuto, hablando", num(m.wordsPerMinute)]]} />
            </Card>

            <Card title="Costo, últimos 30 días" value={formatUsd(m.month.cost)}>
              <Spend points={series(m.days, 30, 1, now)} />
              <Rows
                items={[
                  ["Por mes, a este ritmo", formatUsd(m.projectedMonthlyCost)],
                  ["Por dictado", formatUsd(costPerDictation)],
                  ["Cada mil palabras", formatUsd(m.costPerThousandWords)],
                  ["En total", formatUsd(m.total.cost)],
                ]}
              />
            </Card>

            <Card title="Costo de APIs, por proveedor" value={formatUsd(m.total.cost)} note="en total">
              <Split
                format={formatUsd}
                items={[
                  { label: "Deepgram, transcripción", value: m.total.transcriptionCost },
                  { label: "Groq, formateo", value: m.total.formattingCost },
                ]}
              />
              {m.estimatedFormatting > 0 && (
                <p className="chart__read">
                  El costo de Groq es estimado en {dictations(m.estimatedFormatting)} sin tokens
                  registrados.
                </p>
              )}
            </Card>
          </div>
        </div>

        <details className="numbers">
          <summary>Ver los números en tablas</summary>
          <div className="dtable__wrap">
            <table className="dtable">
              <thead>
                <tr>
                  <th>Período</th>
                  <th className="num">Dictados</th>
                  <th className="num">Audio</th>
                  <th className="num">Promedio</th>
                  <th className="num">Costo</th>
                </tr>
              </thead>
              <tbody>
                <PeriodRow label="Hoy" period={m.today} />
                <PeriodRow label="Últimos 7 días" period={m.week} />
                <PeriodRow label="Últimos 30 días" period={m.month} />
                <PeriodRow label="Todo" period={m.total} />
              </tbody>
            </table>
          </div>

          {m.models.length > 0 && (
            <div className="dtable__wrap dtable__wrap--spaced">
              <table className="dtable">
                <thead>
                  <tr>
                    <th>Modelo</th>
                    <th className="num">Dictados</th>
                    <th className="num">Audio</th>
                    <th className="num">Tarifa</th>
                    <th className="num">Costo</th>
                  </tr>
                </thead>
                <tbody>
                  {m.models.map((model) => (
                    <tr key={model.model}>
                      <td>{model.model}</td>
                      <td className="num">{num(model.dictations)}</td>
                      <td className="num">{duration(model.seconds)}</td>
                      <td className="num">US${ratePerHour(model.model)}/h</td>
                      <td className="num">{formatUsd(model.cost)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div className="dtable__wrap dtable__wrap--spaced">
            <table className="dtable">
              <thead>
                <tr>
                  <th>Mes</th>
                  <th className="num">Dictados</th>
                  <th className="num">Audio</th>
                  <th className="num">Costo</th>
                </tr>
              </thead>
              <tbody>
                {m.months.map((month) => (
                  <tr key={month.month}>
                    <td>{monthLabel(month.month)}</td>
                    <td className="num">{num(month.dictations)}</td>
                    <td className="num">{duration(month.seconds)}</td>
                    <td className="num">{formatUsd(month.cost)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>

        <p className="dash__note dash__note--tight">
          Todo esto sale del historial de esta computadora, así que llega hasta donde llegue la
          retención configurada en Ajustes: lo que se podó ya no cuenta. El último dictado fue el{" "}
          {shortDate(m.lastAt)}.
        </p>
      </div>
    </>
  );
}

const RANGES = [
  { label: "7 días", count: 7, size: 1 },
  { label: "30 días", count: 30, size: 1 },
  { label: "6 meses", count: 26, size: 7 },
  { label: "1 año", count: 52, size: 7 },
];

/** Cuántos dictados hubo, en el período que se elija. */
function UsageCard({ m }: { m: Metrics }) {
  const [label, setLabel] = useState("30 días");
  // Un período más largo que el historial mostraría lo mismo que el anterior, con más
  // lugar vacío.
  const ranges = RANGES.filter(
    (_, index) => index < 2 || m.daysSinceFirst > RANGES[index - 1].count * RANGES[index - 1].size,
  );
  const range = ranges.find((item) => item.label === label) ?? ranges[1];
  const points = series(m.days, range.count, range.size, new Date());
  const total = points.reduce((sum, point) => sum + point.dictations, 0);
  const seconds = points.reduce((sum, point) => sum + point.seconds, 0);

  return (
    <Card title="Cuánto lo usás" value={dictations(total)} note={`${duration(seconds, "0 s")} de audio`} wide>
      <div className="pills">
        {ranges.map((item) => (
          <button
            key={item.label}
            type="button"
            className="pill"
            aria-pressed={item === range}
            onClick={() => setLabel(item.label)}
          >
            {item.label}
          </button>
        ))}
      </div>
      <Columns key={range.label} points={points} />
    </Card>
  );
}

function Card({
  title,
  value,
  note,
  wide,
  children,
}: {
  title: string;
  value: string;
  note?: string;
  wide?: boolean;
  children: ReactNode;
}) {
  return (
    <section className={`chart ${wide ? "chart--wide" : ""}`}>
      <h2 className="chart__title">{title}</h2>
      <p className="chart__value">
        {value} {note && <span>{note}</span>}
      </p>
      {children}
    </section>
  );
}

function Rows({ items }: { items: [string, string][] }) {
  return (
    <dl className="chart__rows">
      {items.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function Versus({ label, hours, max, on }: { label: string; hours: number; max: number; on?: boolean }) {
  return (
    <div className={`versus__row ${on ? "is-on" : ""}`}>
      <span>{label}</span>
      <b>{duration(hours * 3600)}</b>
      <i style={{ width: `${max > 0 ? (hours / max) * 100 : 0}%` }} />
    </div>
  );
}

function PeriodRow({ label, period }: { label: string; period: Period }) {
  const average = period.dictations > 0 ? period.seconds / period.dictations : 0;
  return (
    <tr>
      <td>{label}</td>
      <td className="num">{num(period.dictations)}</td>
      <td className="num">{duration(period.seconds)}</td>
      <td className="num">{period.dictations > 0 ? duration(average) : "—"}</td>
      <td className="num">{formatUsd(period.cost)}</td>
    </tr>
  );
}
