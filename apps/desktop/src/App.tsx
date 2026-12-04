import { useEffect, useState } from "react";
import { flushSync } from "react-dom";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";

import DashboardPanel from "./components/DashboardPanel";
import DictionaryPanel from "./components/DictionaryPanel";
import HelpPanel from "./components/HelpPanel";
import HistoryPanel from "./components/HistoryPanel";
import HomePanel from "./components/HomePanel";
import Modal from "./components/Modal";
import Settings from "./components/Settings";
import {
  AccountIcon,
  BookIcon,
  ChartIcon,
  CloseIcon,
  GearIcon,
  HelpIcon,
  HistoryIcon,
  HomeIcon,
  LogoMark,
  MaximizeIcon,
  MinimizeIcon,
  PanelIcon,
  SearchIcon,
} from "./components/icons";
import { getSettings, hideSettingsWindow } from "./lib/bridge";
import { EVENTS } from "./lib/events";
import { useDictation } from "./state/useDictation";
import type { DictationController } from "./state/controller";
import type { DictationSnapshot } from "./state/types";

/**
 * Las pantallas que ocupan el panel: se navega a ellas y se quedan.
 *
 * Son las que se usan mientras se trabaja —mirar el historial, cargar una palabra— y
 * las que tienen sentido como destino. Ver `Overlay` para las otras.
 */
export type Section = "home" | "history" | "dictionary" | "dashboard";

/**
 * Las que se abren encima y se cierran: Ajustes y Ayuda.
 *
 * No son destinos, son idas y vueltas: se entra a cambiar o a mirar una cosa y se
 * vuelve a lo que se estaba haciendo.
 *
 * El Dashboard **no** está acá a propósito: ahí sí se está un rato, leyendo.
 */
export type Overlay = "settings" | "help";

const NAV: { id: Section; label: string; icon: () => React.ReactElement }[] = [
  { id: "home", label: "Inicio", icon: HomeIcon },
  { id: "history", label: "Historial", icon: HistoryIcon },
  { id: "dictionary", label: "Diccionario", icon: BookIcon },
  { id: "dashboard", label: "Dashboard", icon: ChartIcon },
];

export default function App({ controller }: { controller: DictationController }) {
  const snapshot = useDictation(controller);
  const [section, setSection] = useState<Section>("home");
  const [sidebarOpen, setSidebarOpen] = useState(true);
  // `null` = no hay nada abierto encima. Uno solo a la vez: son todos idas y
  // vueltas, y dos superpuestos dejarían a la persona sin saber qué cierra Escape.
  const [overlay, setOverlay] = useState<Overlay | null>(null);

  const closeOverlay = () => setOverlay(null);

  /** Abre el historial con el cursor en el buscador. */
  const openSearch = () => {
    // El buscador no existe hasta que se dibuja la sección.
    flushSync(() => setSection("history"));
    document.getElementById("history-search")?.focus();
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!event.ctrlKey || event.shiftKey || event.altKey || event.key.toLowerCase() !== "f") return;
      event.preventDefault();
      if (!overlay) openSearch();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [overlay]);

  return (
    <div className="app">
      {/* Un solo botón que se corre junto con la barra: si hubiera uno de cada lado, al
          apretarlo se perdería el foco. */}
      <button
        type="button"
        className={`iconbtn sidetoggle ${sidebarOpen ? "" : "sidetoggle--closed"}`}
        aria-label={sidebarOpen ? "Ocultar la barra lateral" : "Mostrar la barra lateral"}
        aria-expanded={sidebarOpen}
        onClick={() => setSidebarOpen((open) => !open)}
      >
        <PanelIcon />
      </button>

      <aside className={`sidebar ${sidebarOpen ? "" : "sidebar--hidden"}`}>
        <div className="brand" data-tauri-drag-region>
          <LogoMark />
          <span className="brand__name">dictArg.</span>
        </div>

        <button type="button" className="navsearch" onClick={openSearch}>
          <SearchIcon />
          Buscar…
          <span className="navsearch__keys" aria-hidden="true">
            <kbd className="kbd">Ctrl</kbd>
            <kbd className="kbd">F</kbd>
          </span>
        </button>

        <nav className="nav">
          {/* Uno solo para todas las secciones: se desliza hasta la que está activa. */}
          <span
            className="nav__marker"
            aria-hidden="true"
            style={{ transform: `translateY(${NAV.findIndex((item) => item.id === section) * 100}%)` }}
          />
          {NAV.map(({ id, label, icon: Glyph }) => (
            <button
              key={id}
              type="button"
              className={`nav__item ${section === id ? "is-active" : ""}`}
              aria-current={section === id ? "page" : undefined}
              onClick={() => setSection(id)}
            >
              <span className="nav__icon">
                <Glyph />
              </span>
              {label}
            </button>
          ))}
        </nav>

        {/* No son secciones: se abren encima y se cierran. */}
        <div className="nav nav--other">
          <span className="nav__label">Otros</span>
          <button type="button" className="nav__item" onClick={() => setOverlay("settings")}>
            <span className="nav__icon">
              <GearIcon />
            </span>
            Ajustes
          </button>
          <button type="button" className="nav__item" onClick={() => setOverlay("help")}>
            <span className="nav__icon">
              <HelpIcon />
            </span>
            Ayuda
          </button>
        </div>

        <div className="sidebar__grow" />

        <UserCard snapshot={snapshot} onOpen={() => setOverlay("settings")} />
      </aside>

      <div className="app__main">
        {/* Arrastra la ventana; los botones no llevan el atributo, así siguen siendo
            clicables. */}
        <div className="titlebar" data-tauri-drag-region>
          <div className="titlebar__group">
            <button
              type="button"
              className="iconbtn"
              aria-label="Ajustes"
              onClick={() => setOverlay("settings")}
            >
              <AccountIcon />
            </button>
            <button
              type="button"
              className="iconbtn"
              aria-label="Ayuda"
              onClick={() => setOverlay("help")}
            >
              <HelpIcon />
            </button>
            <span className="titlebar__spacer" />
            <button
              type="button"
              className="iconbtn"
              aria-label="Minimizar"
              onClick={() => void getCurrentWindow().minimize()}
            >
              <MinimizeIcon />
            </button>
            <button
              type="button"
              className="iconbtn"
              aria-label="Maximizar"
              onClick={() => void getCurrentWindow().toggleMaximize()}
            >
              <MaximizeIcon />
            </button>
            <button
              type="button"
              className="iconbtn iconbtn--close"
              aria-label="Cerrar a la bandeja"
              title="dictArg sigue funcionando en la bandeja"
              onClick={() => void hideSettingsWindow()}
            >
              <CloseIcon />
            </button>
          </div>
        </div>

        <main className="panel">
          {section === "home" && <HomePanel onOpen={setSection} />}
          {section === "history" && <HistoryPanel />}
          {section === "dictionary" && <DictionaryPanel />}
          {section === "dashboard" && <DashboardPanel />}
        </main>
      </div>

      <Modal open={overlay === "settings"} onClose={closeOverlay} label="Ajustes">
        <Settings controller={controller} />
      </Modal>

      <Modal open={overlay === "help"} onClose={closeOverlay} label="Ayuda">
        <HelpPanel shortcut={snapshot.shortcut} />
      </Modal>
    </div>
  );
}

/**
 * Quién usa la app y, abajo, el estado del dictado.
 *
 * El estado importa de reojo, no como titular, y acá está visible en todas las
 * secciones.
 */
function UserCard({ snapshot, onOpen }: { snapshot: DictationSnapshot; onOpen: () => void }) {
  const [name, setName] = useState("");

  useEffect(() => {
    const load = () =>
      void getSettings()
        .then((settings) => setName(settings.userName.trim()))
        .catch(() => setName(""));
    load();
    const pending = listen(EVENTS.settingsChanged, load);
    return () => void pending.then((off) => off());
  }, []);

  const copy: Record<DictationSnapshot["status"], { kind: string; text: string }> = {
    idle: { kind: "ready", text: "Micrófono listo" },
    recording: { kind: "recording", text: "Grabando…" },
    processing: { kind: "busy", text: "Transcribiendo…" },
    success: { kind: "ready", text: "Texto insertado" },
    error: { kind: "error", text: snapshot.message ?? "Algo falló" },
  };
  const state = copy[snapshot.status];

  return (
    <button
      type="button"
      className={`user micstate--${state.kind}`}
      title={snapshot.message ?? "Abrir Ajustes"}
      onClick={onOpen}
    >
      <span className="user__avatar" aria-hidden="true">
        {name ? name[0].toUpperCase() : <AccountIcon />}
      </span>
      <span className="user__text">
        <span className="user__name">{name || "Agregá tu nombre"}</span>
        <span className="user__state">
          <span className="micstate__dot" aria-hidden="true" />
          <span className="micstate__text">{state.text}</span>
        </span>
      </span>
    </button>
  );
}
