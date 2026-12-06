import { useCallback, useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";

import { getSettings } from "../lib/bridge";
import { listTranscriptions, usageSummary, type Transcription, type UsageSummary } from "../lib/db";
import { EVENTS } from "../lib/events";
import { duration } from "../lib/format";
import { useMetrics } from "../lib/useMetrics";
import EntryRow from "./EntryRow";
import PanelHeader from "./PanelHeader";
import Stat from "./Stat";
import type { Section } from "../App";

export default function HomePanel({ onOpen }: { onOpen: (section: Section) => void }) {
  const [usage, setUsage] = useState<UsageSummary | null>(null);
  const [recent, setRecent] = useState<Transcription[]>([]);
  const [name, setName] = useState("");
  const { metrics } = useMetrics();

  const load = useCallback(() => {
    void usageSummary().then(setUsage).catch(() => setUsage(null));
    void listTranscriptions("", null, 3)
      .then((page) => setRecent(page.items))
      .catch(() => setRecent([]));
    void getSettings()
      .then((settings) => setName(settings.userName.trim()))
      .catch(() => setName(""));
  }, []);

  useEffect(() => {
    load();
    const changed = listen(EVENTS.historyChanged, load);
    const settings = listen(EVENTS.settingsChanged, load);
    return () => {
      void changed.then((off) => off());
      void settings.then((off) => off());
    };
  }, [load]);

  const dictations = usage?.dictations ?? 0;
  const average = dictations > 0 ? (usage?.totalSeconds ?? 0) / dictations : 0;

  return (
    <>
      <PanelHeader title={name ? `Hola, ${name}` : "Hola"} />
      <div className="panel__body scroll">
      <div className="stats">
        <Stat value={String(dictations)} label="Dictados" />
        <Stat value={duration(usage?.totalSeconds ?? 0)} label="Audio total" />
        <Stat value={dictations > 0 ? `${Math.round(average)} s` : "—"} label="Duración promedio" />
        {/* Lo que habría llevado tipear lo mismo, menos lo que se tardó dictando. El costo
            de las APIs queda en el Dashboard: es un dato de quien opera la app, no de quien
            la usa. */}
        <Stat value={duration((metrics?.savedHours ?? 0) * 3600)} label="Tiempo ahorrado" />
      </div>

      <div className="promo">
        <div className="promo__text">
          <span className="promo__title">Agregá tu vocabulario</span>
          <span className="promo__note">
            Nombres propios, términos de tu trabajo y marcas. Cargalos una vez y se van a
            escribir correctamente en cada dictado.
          </span>
        </div>
        <button type="button" className="promo__action" onClick={() => onOpen("dictionary")}>
          Abrir diccionario
        </button>
      </div>

      <div className="sectionhead">
        <h2 className="sectionhead__title">Últimos dictados</h2>
        {recent.length > 0 && (
          <button type="button" className="btn--tiny" onClick={() => onOpen("history")}>
            Ver todo
          </button>
        )}
      </div>

      {recent.length === 0 ? (
        <div className="empty">
          <span className="empty__title">Todavía no dictaste nada</span>
          <span className="empty__note">
            Poné el cursor donde quieras escribir, apretá el atajo y hablá. Lo que dictes va a
            aparecer acá.
          </span>
        </div>
      ) : (
        <div className="entries">
          {recent.map((entry) => (
            <EntryRow key={entry.id} entry={entry} />
          ))}
        </div>
      )}
      </div>
    </>
  );
}
