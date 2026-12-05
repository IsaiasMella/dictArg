# dictArg

[Español](README.md) | English

[![CI](https://github.com/IsaiasMella/dictArg/actions/workflows/ci.yml/badge.svg)](https://github.com/IsaiasMella/dictArg/actions/workflows/ci.yml)

Speaking is faster than typing, but dictated text comes out with filler words and no punctuation. dictArg cleans it up and pastes it into the Windows app where your cursor is.

Press `Ctrl + Windows`, speak, press it again, and the text appears.

It is built with Tauri 2: the interface in React + TypeScript and everything else in Rust. The interface, the code comments and `DECISIONS.md` are in Spanish.

Evaluating it as part of a hiring process? You have my permission to download it, run it and try it out.

## Try it

1. [Download the installer](https://github.com/IsaiasMella/dictArg/releases/latest) and open it. It isn't signed, so Windows may show a warning: click "More info" and then "Run anyway".
2. Add your [Deepgram](https://console.deepgram.com) key in Settings ("Ajustes"). The [Groq](https://console.groq.com/keys) key is optional and is used to format the text.
3. Put the cursor where you want to write, press `Ctrl + Windows`, speak, and press it again.

## How it works

```mermaid
flowchart LR
    A["Global shortcut<br/>(Rust)"] --> B["Recording<br/>(React)"]
    B --> C["Transcription<br/>(Rust + Deepgram)"]
    C --> D["Formatting and checks<br/>(Rust + Groq)"]
    D --> E["History<br/>(SQLite)"]
    E --> F["Pasted where<br/>you were (Rust)"]
```

## The hardest parts

- **Not trusting the AI model.** Sometimes it answers the dictation instead of formatting it, summarizes it or adds words. Before pasting, the app compares the response with what you said, and anything that fails the check goes back to the way you said it. See [`review.rs`](apps/desktop/src-tauri/src/polish/review.rs) and [`compare.rs`](apps/desktop/src-tauri/src/polish/compare.rs).
- **A shortcut made only of modifier keys.** The Windows function for registering shortcuts doesn't accept `Ctrl + Windows`, because it requires a final key. That's why the app uses its own keyboard hook, in [`hotkey.rs`](apps/desktop/src-tauri/src/hotkey.rs).
- **Detecting that the interface has frozen.** Recording depends on a hidden window. If it doesn't respond to the shortcut, the app warns you and recovers it, so you don't talk without being recorded. See [`heartbeat.rs`](apps/desktop/src-tauri/src/heartbeat.rs).
- **Protecting the API keys.** They are stored in the system keychain, and the requests to Deepgram and Groq are sent from Rust. Once saved, the interface never reads them again. See [`keys.rs`](apps/desktop/src-tauri/src/keys.rs).

The reasons behind each decision are in [`DECISIONS.md`](DECISIONS.md).

## What it does

- **Global shortcut.** The default is `Ctrl + Windows` (shown as `Ctrl+Super` in Settings). Press once to start recording and again to stop. In Settings you can change the shortcut or switch to "hold to talk".
- **Transcription through an API.** The audio is sent to Deepgram (`nova-3` model).
- **Formatting.** The text goes through a Groq model (`openai/gpt-oss-20b`) that removes filler words, fixes punctuation and writes out numbers and lists. It is on by default and can be turned off in Settings. If formatting fails, the text is pasted exactly as it was transcribed.
- **Pasting.** The text is copied to the clipboard and pasted with `Ctrl+V` into the window you were in. If you had something copied, it goes back to the clipboard afterwards. This is on by default and can be turned off in Settings.
- **Local data.** The history and dictionary are stored in SQLite, in `%APPDATA%\com.isaias.voice\voice.db`. There are no accounts and no server of its own: each person uses their own keys.

The app also has a searchable History, a Dictionary for your own words, and a Dashboard with usage and estimated cost.

## Requirements

- **Windows.** It has only been tested on Windows. The global shortcut uses a Windows-specific keyboard hook.
- **Node.js** `^20.19.0 || >=22.12.0`, as required by Vite 7 (see `engines` in `package.json`).
- **Rust** stable. With the current `Cargo.lock`, the dependencies need Rust 1.89 or newer.
- Tauri's requirements for Windows, Microsoft C++ Build Tools and WebView2: <https://v2.tauri.app/start/prerequisites/>

## Keys

| Key | What it's for | Where to get it |
|---|---|---|
| `DEEPGRAM_API_KEY` | Transcription. Required: you can't dictate without it. | <https://console.deepgram.com> |
| `GROQ_API_KEY` | Text formatting. Without it the text is pasted unformatted, and Settings shows a notice. | <https://console.groq.com/keys> |

Each API's usage is billed to your own account.

## Running it

```sh
npm ci
cp .env.example .env    # paste your keys into .env
npm run dev
```

- `npm ci` also sets up the pre-commit hook that blocks commits containing credentials.
- `npm run dev` closes any running instance of the app (`voice.exe`) and starts Tauri's development mode.
- You can also add the keys in Settings. They are checked against the API there and stored in the system keychain. A key defined in `.env` takes priority over the one saved in Settings.
- In the installed version, the app looks for `.env` next to the executable or in `%APPDATA%\com.isaias.voice\.env`.

## Building the installer

```sh
npm run build
```

It generates the NSIS installer in:

```
apps/desktop/src-tauri/target/release/bundle/nsis/dictArg_<version>_x64-setup.exe
```

The version is the `version` field in `apps/desktop/src-tauri/tauri.conf.json`. The standalone executable is in `apps/desktop/src-tauri/target/release/voice.exe`.

## Tests and checks

```sh
npm run check
cargo clippy --manifest-path apps/desktop/src-tauri/Cargo.toml --all-targets -- -D warnings
cargo test --manifest-path apps/desktop/src-tauri/Cargo.toml
```

`npm run check` runs the TypeScript type check and the Vitest tests. CI (`.github/workflows/ci.yml`) runs on Windows on every push and every PR. On top of these three checks, it builds the frontend and runs `cargo check`.

## Structure

```
apps/desktop/
  src/          interface: main window and floating pill (React + TypeScript)
  src-tauri/    Rust: global shortcut, transcription, formatting, clipboard, SQLite
  scripts/      dev.mjs (development mode) and package.mjs (installer)
.github/workflows/ci.yml
.githooks/pre-commit
.env.example
DECISIONS.md    why it is built this way (in Spanish)
LICENSE
```

## Contact

- Portfolio: <https://isaiasmella.com/>
- LinkedIn: <https://www.linkedin.com/in/isaias-mella/>
- Issues: <https://github.com/IsaiasMella/dictArg/issues>

## License

Source code available under [PolyForm Noncommercial 1.0.0](LICENSE). It is not open source: commercial use is not allowed without authorization.

If you are evaluating it as part of a hiring process, you have my permission to download it, run it and try it out for that purpose.
