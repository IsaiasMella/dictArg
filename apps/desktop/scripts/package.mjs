// Sube la versión, compila dictArg y genera el instalador local de Windows.
//
//   npm run build         0.2.2 -> 0.2.3
//   npm run build major   0.2.2 -> 1.0.0
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { bumpVersion } from "./version.mjs";

const bump = process.argv[2];
if (bump && bump !== "major") {
  console.error(`[dictarg] no conozco "${bump}": usá "npm run build" o "npm run build major"`);
  process.exit(1);
}

const appDir = fileURLToPath(new URL("..", import.meta.url));
const { version, undo } = bumpVersion(bump === "major");
console.log(`[dictarg] compilando la versión ${version}`);

function fail(reason, code = 1) {
  undo();
  console.error(`[dictarg] ${reason}; la versión quedó como estaba`);
  process.exit(code);
}

const { status } = spawnSync("npm run tauri build", {
  cwd: appDir,
  shell: true,
  stdio: "inherit",
});
if (status !== 0) fail("la compilación falló", status ?? 1);

const exe = join(appDir, "src-tauri", "target", "release", process.platform === "win32" ? "voice.exe" : "voice");
if (!existsSync(exe)) fail("la compilación terminó sin generar el ejecutable");
console.log(`\n[dictarg] ejecutable listo: ${exe}`);

if (process.platform === "win32") {
  const installer = join(appDir, "src-tauri", "target", "release", "bundle", "nsis", `dictArg_${version}_${process.arch}-setup.exe`);
  if (!existsSync(installer)) fail("falta el instalador NSIS");
  console.log(`[dictarg] instalador listo: ${installer}`);
}
