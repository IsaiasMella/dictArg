// Sube la versión de dictArg en todos los archivos donde está escrita.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const repoFile = (path) => fileURLToPath(new URL(`../../../${path}`, import.meta.url));

const PACKAGE = repoFile("apps/desktop/package.json");
const NPM_LOCK = repoFile("package-lock.json");
const CARGO = repoFile("apps/desktop/src-tauri/Cargo.toml");
// Cargo lo actualiza solo al compilar. Está acá para poder deshacerlo.
const CARGO_LOCK = repoFile("apps/desktop/src-tauri/Cargo.lock");
const JSON_FILES = [PACKAGE, repoFile("package.json"), repoFile("apps/desktop/src-tauri/tauri.conf.json")];

/** "major" sube el primer número y pone los otros en cero; si no, sube el último. */
function nextVersion(version, major) {
  const [a, b, c] = version.split(".").map(Number);
  return major ? `${a + 1}.0.0` : `${a}.${b}.${c + 1}`;
}

/** Devuelve la versión nueva y cómo volver atrás si la compilación falla. */
export function bumpVersion(major) {
  const originals = [...JSON_FILES, NPM_LOCK, CARGO, CARGO_LOCK].map((path) => [path, readFileSync(path, "utf8")]);
  const version = nextVersion(JSON.parse(readFileSync(PACKAGE, "utf8")).version, major);

  // Sólo la primera aparición, que es la de dictArg: las demás son de dependencias.
  const replaceVersion = (path, pattern) =>
    writeFileSync(path, readFileSync(path, "utf8").replace(pattern, (_, key) => `${key}${version}"`));
  for (const path of JSON_FILES) replaceVersion(path, /("version": ")[^"]+"/);
  replaceVersion(CARGO, /^(version = ")[^"]+"/m);

  const lock = JSON.parse(readFileSync(NPM_LOCK, "utf8"));
  lock.version = version;
  lock.packages[""].version = version;
  lock.packages["apps/desktop"].version = version;
  writeFileSync(NPM_LOCK, `${JSON.stringify(lock, null, 2)}\n`);

  return { version, undo: () => originals.forEach(([path, text]) => writeFileSync(path, text)) };
}
