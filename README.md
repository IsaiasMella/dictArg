# dictArg

Español | [English](README.en.md)

[![CI](https://github.com/IsaiasMella/dictArg/actions/workflows/ci.yml/badge.svg)](https://github.com/IsaiasMella/dictArg/actions/workflows/ci.yml)

Hablar es más rápido que escribir, pero lo que dictás sale con muletillas y sin puntuación. dictArg lo limpia y lo pega en la aplicación de Windows donde tenés el cursor.

Apretás `Ctrl + Windows`, hablás, volvés a apretar y el texto aparece.

Está hecha con Tauri 2: la interfaz en React + TypeScript y el resto en Rust.

¿La estás evaluando para un proceso de selección? Tenés mi permiso para descargarla, ejecutarla y probarla.

## Probala

1. [Descargá el instalador](https://github.com/IsaiasMella/dictArg/releases/latest) y abrilo. Como no está firmado, Windows puede mostrar una advertencia: tocá "Más información" y después "Ejecutar de todas formas".
2. Cargá en Ajustes tu key de [Deepgram](https://console.deepgram.com). La de [Groq](https://console.groq.com/keys) es opcional y sirve para formatear el texto.
3. Poné el cursor donde quieras escribir, apretá `Ctrl + Windows`, hablá y volvé a apretar.

## Cómo funciona

```mermaid
flowchart LR
    A["Atajo global<br/>(Rust)"] --> B["Grabación<br/>(React)"]
    B --> C["Transcripción<br/>(Rust + Deepgram)"]
    C --> D["Formateo y control<br/>(Rust + Groq)"]
    D --> E["Historial<br/>(SQLite)"]
    E --> F["Pegado donde<br/>estabas (Rust)"]
```

## Lo más difícil

- **No confiar en el modelo de IA.** A veces contesta el dictado en vez de formatearlo, lo resume o agrega palabras. Antes de pegar, la app compara la respuesta con lo que dijiste, y lo que no pasa el control vuelve a como lo dijiste. Está en [`review.rs`](apps/desktop/src-tauri/src/polish/review.rs) y [`compare.rs`](apps/desktop/src-tauri/src/polish/compare.rs).
- **Un atajo de solo modificadores.** La función de Windows para registrar atajos no acepta `Ctrl + Windows`, porque exige una tecla final. Por eso la app usa un hook de teclado propio, en [`hotkey.rs`](apps/desktop/src-tauri/src/hotkey.rs).
- **Detectar que la interfaz se colgó.** La grabación depende de una ventana oculta. Si no responde al atajo, la app avisa y la recupera, para que no hables sin que se esté grabando. Está en [`heartbeat.rs`](apps/desktop/src-tauri/src/heartbeat.rs).
- **Cuidar las keys.** Se guardan en el llavero del sistema y los pedidos a Deepgram y Groq salen desde Rust. Una vez guardadas, la interfaz no las vuelve a leer. Está en [`keys.rs`](apps/desktop/src-tauri/src/keys.rs).

El porqué de cada decisión está en [`DECISIONS.md`](DECISIONS.md).

## Qué hace

- **Atajo global.** Por defecto es `Ctrl + Windows` (en Ajustes figura como `Ctrl+Super`). Una pulsación empieza a grabar y la siguiente termina. En Ajustes se puede cambiar el atajo o pasar a "mantener apretado para hablar".
- **Transcripción por API.** El audio se manda a Deepgram (modelo `nova-3`).
- **Formateo.** El texto pasa por un modelo de Groq (`openai/gpt-oss-20b`) que saca muletillas, corrige la puntuación y escribe números y listas. Viene prendido por defecto y se apaga con el switch "Formatear el texto" en Ajustes. Si el formateo falla, se pega el texto tal cual salió de la transcripción.
- **Pegado.** El texto se copia al portapapeles y se pega con `Ctrl+V` en la ventana donde estabas. Si tenías algo copiado, vuelve al portapapeles después de pegar. Viene prendido por defecto y se puede apagar en Ajustes.
- **Datos locales.** El historial y el diccionario se guardan en SQLite, en `%APPDATA%\com.isaias.voice\voice.db`. No hay cuentas ni servidor propio: cada persona usa sus propias keys.

La app también tiene un Historial con búsqueda, un Diccionario de palabras propias y un Dashboard de uso y costo estimado.

## Requisitos

- **Windows.** Solo está probado en Windows. El atajo global usa un hook de teclado propio de Windows.
- **Node.js** `^20.19.0 || >=22.12.0`, que es lo que pide Vite 7 (está en `engines` de `package.json`).
- **Rust** estable. Con el `Cargo.lock` actual, las dependencias piden Rust 1.89 o más nuevo.
- Los requisitos de Tauri para Windows, Microsoft C++ Build Tools y WebView2: <https://v2.tauri.app/start/prerequisites/>

## Keys

| Key | Para qué | Dónde se consigue |
|---|---|---|
| `DEEPGRAM_API_KEY` | Transcripción. Obligatoria: sin esta key no se puede dictar. | <https://console.deepgram.com> |
| `GROQ_API_KEY` | Formateo del texto. Sin esta key se pega el texto sin formatear, y Ajustes muestra un aviso. | <https://console.groq.com/keys> |

El uso de cada API se cobra en tu propia cuenta.

## Cómo correrlo

```sh
npm ci
cp .env.example .env    # pegá tus keys en .env
npm run dev
```

- `npm ci` también configura el hook de pre-commit que frena commits con credenciales.
- `npm run dev` cierra cualquier instancia de la app que esté corriendo (`voice.exe`) y levanta el modo desarrollo de Tauri.
- Las keys también se pueden cargar desde Ajustes. Ahí se validan contra la API y se guardan en el llavero del sistema. Si definís una key en el `.env`, tiene prioridad sobre la guardada en Ajustes.
- En la versión instalada, la app busca el `.env` al lado del ejecutable o en `%APPDATA%\com.isaias.voice\.env`.

## Generar el instalador

```sh
npm run build
```

Genera el instalador NSIS en:

```
apps/desktop/src-tauri/target/release/bundle/nsis/dictArg_<versión>_x64-setup.exe
```

La versión es la del campo `version` de `apps/desktop/src-tauri/tauri.conf.json`. El ejecutable suelto queda en `apps/desktop/src-tauri/target/release/voice.exe`.

## Tests y chequeos

```sh
npm run check
cargo clippy --manifest-path apps/desktop/src-tauri/Cargo.toml --all-targets -- -D warnings
cargo test --manifest-path apps/desktop/src-tauri/Cargo.toml
```

`npm run check` corre el chequeo de tipos de TypeScript y los tests de Vitest. El CI (`.github/workflows/ci.yml`) corre en Windows en cada push y en cada PR. Además de estos tres chequeos, compila el frontend y corre `cargo check`.

## Estructura

```
apps/desktop/
  src/          interfaz: ventana principal y pastilla flotante (React + TypeScript)
  src-tauri/    Rust: atajo global, transcripción, formateo, portapapeles, SQLite
  scripts/      dev.mjs (modo desarrollo) y package.mjs (instalador)
.github/workflows/ci.yml
.githooks/pre-commit
.env.example
DECISIONS.md    por qué está hecho así
LICENSE
```

## Contacto

- Portafolio: <https://isaiasmella.com/>
- LinkedIn: <https://www.linkedin.com/in/isaias-mella/>
- Issues: <https://github.com/IsaiasMella/dictArg/issues>

## Licencia

Código fuente disponible bajo [PolyForm Noncommercial 1.0.0](LICENSE). No es open source: el uso comercial no está permitido sin autorización.

Si lo estás evaluando como parte de un proceso de selección, tenés mi permiso para descargarlo, ejecutarlo y probarlo con ese fin.
