import { useCallback, useEffect, useState } from "react";

import {
  addDictionaryTerm,
  listDictionary,
  removeDictionaryTerm,
  type DictionaryTerm,
} from "../lib/db";
import ConfirmDialog from "./ConfirmDialog";
import { BookIcon, TrashIcon } from "./icons";
import PanelHeader from "./PanelHeader";

/**
 * El diccionario del usuario.
 *
 * Esta pantalla sólo lista, agrega y borra los términos guardados en SQLite. El sesgo
 * del reconocimiento y el reemplazo de las confusiones los aplica `dictionary.rs`
 * al dictar.
 */

/** Cómo se separan las palabras en los dos campos. */
const SEPARATOR = ",";

/**
 * Tope de largo de un término, el mismo que valida `addDictionaryTerm` en `db.ts`.
 *
 * Está repetido acá para avisar antes de intentar guardar. El que manda es el de
 * `db.ts`: éste es una cortesía, no una validación.
 */
const MAX_LENGTH = 80;

type State =
  | { type: "loading" }
  | { type: "ready"; terms: DictionaryTerm[] }
  | { type: "error"; message: string };

type Notice = { text: string } | null;

export default function DictionaryPanel() {
  const [state, setState] = useState<State>({ type: "loading" });
  const [term, setTerm] = useState("");
  const [confusions, setConfusions] = useState("");
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);
  // `null` = no se está confirmando nada.
  const [pendingDelete, setPendingDelete] = useState<DictionaryTerm | null>(null);

  const load = useCallback(async () => {
    try {
      setState({ type: "ready", terms: await listDictionary() });
    } catch (error) {
      setState({ type: "error", message: messageOf(error) });
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // Deepgram no aprovecha una lista guardada como una sola palabra: se separa acá.
  const words = splitList(term);

  const add = async () => {
    if (words.length === 0 || state.type !== "ready") return;

    if (words.some((word) => word.length > MAX_LENGTH)) {
      setNotice({ text: `Cada palabra puede tener hasta ${MAX_LENGTH} caracteres.` });
      return;
    }

    const misspellings = splitList(confusions);
    if (words.length > 1 && misspellings.length > 0) {
      setNotice({ text: "Para indicar cómo sale mal, agregá las palabras de a una." });
      return;
    }

    setSaving(true);
    setNotice(null);
    try {
      for (const word of words) {
        const added = await addDictionaryTerm(word, misspellings);
        // Se inserta en memoria en vez de recargar: la base ya devolvió la fila guardada,
        // y volver a leerla para traer lo que se acaba de escribir es sólo una espera más.
        setState((previous) =>
          previous.type === "ready"
            ? { type: "ready", terms: sortTerms([...withoutTerm(previous.terms, added.term), added]) }
            : previous,
        );
      }
      setTerm("");
      setConfusions("");
    } catch (error) {
      setNotice({ text: messageOf(error) });
    } finally {
      setSaving(false);
    }
  };

  const remove = async (item: DictionaryTerm) => {
    setPendingDelete(null);
    setNotice(null);
    try {
      await removeDictionaryTerm(item.id);
      setState((previous) =>
        previous.type === "ready"
          ? { type: "ready", terms: previous.terms.filter((t) => t.id !== item.id) }
          : previous,
      );
    } catch (error) {
      setNotice({ text: messageOf(error) });
    }
  };

  return (
    <>
      <PanelHeader
        title="Diccionario"
        subtitle="Las palabras que el modelo escribe mal, escritas como van."
      />

      <div className="panel__body scroll">
        {state.type === "loading" && (
          <div className="skeleton__stack" aria-hidden="true">
            <span className="skeleton skeleton--row" />
            <span className="skeleton skeleton--row" />
            <span className="skeleton skeleton--row" />
          </div>
        )}

        {state.type === "error" && (
          <>
            <p className="notice notice--error">{state.message}</p>
            <div className="actions">
              <button type="button" className="btn" onClick={() => void load()}>
                Reintentar
              </button>
            </div>
          </>
        )}

        {state.type === "ready" && (
          <>
            <div className="termform">
              <div className="termform__fields">
                <input
                  type="text"
                  className="input input--boxed"
                  placeholder="Cómo se escribe. Si son varias, separalas con comas"
                  value={term}
                  spellCheck={false}
                  onChange={(event) => setTerm(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") void add();
                  }}
                />
                <input
                  type="text"
                  className="input input--boxed"
                  placeholder="Cómo suele salir mal, separado por comas (opcional)"
                  value={confusions}
                  spellCheck={false}
                  onChange={(event) => setConfusions(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") void add();
                  }}
                />
              </div>
              <button
                type="button"
                className="btn btn--primary"
                disabled={saving || words.length === 0}
                onClick={() => void add()}
              >
                {saving ? "Agregando…" : "Agregar"}
              </button>
            </div>

            <p className="termform__note">
              Con el término solo alcanza para que el modelo lo reconozca mejor. Las
              confusiones son para lo que nunca va a acertar: poniendo{" "}
              <strong>Postgres QL</strong> como confusión de <strong>PostgreSQL</strong>, se
              corrige en cada dictado.
            </p>

            {notice && (
              <div className="notice notice--error">
                {notice.text}
              </div>
            )}

            {state.terms.length === 0 ? (
              <div className="empty">
                <span className="empty__soon">
                  <BookIcon />
                </span>
                <span className="empty__title">Todavía no cargaste ninguna palabra</span>
                <span className="empty__note">
                  Nombres propios, términos de tu trabajo y marcas. Agregalos una vez y no
                  vas a tener que corregirlos en cada dictado.
                </span>
              </div>
            ) : (
              <div className="terms">
                {state.terms.map((item) => (
                  <div className="term" key={item.id}>
                    <div className="term__body">
                      <span className="term__word">{item.term}</span>
                      {item.confusions.length > 0 ? (
                        <span className="term__confusions">
                          en vez de {item.confusions.join(", ")}
                        </span>
                      ) : (
                        <span className="term__confusions term__confusions--empty">
                          sólo para que lo reconozca mejor
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      className="rowbtn rowbtn--danger"
                      aria-label={`Borrar ${item.term}`}
                      onClick={() => setPendingDelete(item)}
                    >
                      <TrashIcon />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {state.type === "ready" && state.terms.length > 0 && (
              <p className="listfoot">
                {state.terms.length === 1 ? "1 palabra" : `${state.terms.length} palabras`}
              </p>
            )}
          </>
        )}
      </div>

      <ConfirmDialog
        open={pendingDelete !== null}
        danger
        title="Borrar del diccionario"
        body={
          <>
            <strong>{pendingDelete?.term}</strong> deja de corregirse en los dictados que
            vengan. Los que ya están en el historial no cambian.
          </>
        }
        confirmLabel="Borrar"
        onConfirm={() => pendingDelete && void remove(pendingDelete)}
        onCancel={() => setPendingDelete(null)}
      />
    </>
  );
}

/**
 * Lo que se escribió en un campo, separado.
 *
 * Se parte por coma y no por espacio porque una confusión puede tener espacios
 * adentro, como "Postgres QL".
 */
function splitList(raw: string): string[] {
  return raw
    .split(SEPARATOR)
    .map((part) => part.trim())
    .filter(Boolean);
}

/** Alfabético, para que el término recién agregado quede en su lugar y no al final. */
function sortTerms(terms: DictionaryTerm[]): DictionaryTerm[] {
  return [...terms].sort((a, b) => a.term.localeCompare(b.term, "es"));
}

/**
 * Saca el término repetido antes de insertar el que devolvió la base.
 *
 * `addDictionaryTerm` hace `ON CONFLICT DO UPDATE`: agregar una palabra que ya estaba le pisa
 * las confusiones y devuelve **la misma fila**. Sin esto quedaría duplicada en pantalla
 * hasta la próxima recarga.
 */
function withoutTerm(terms: DictionaryTerm[], term: string): DictionaryTerm[] {
  return terms.filter((t) => t.term.toLowerCase() !== term.toLowerCase());
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
