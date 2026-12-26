<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="public/brand/logo-fundo-escuro.svg">
    <source media="(prefers-color-scheme: light)" srcset="public/brand/logo-fundo-claro.svg">
    <img src="public/brand/logo-fundo-claro.svg" alt="Focivelo" width="240">
  </picture>
</h1>

Focivelo is a local-first focus timer for study, work, and reading. Plan your tasks, track focus and rest, and review your rhythm at your own pace.

![Tauri](https://img.shields.io/badge/Tauri-2-24C8DB?logo=tauri&logoColor=white)
![Node.js](https://img.shields.io/badge/Node.js-24%20LTS-339933?logo=nodedotjs&logoColor=white)
![SQLite](https://img.shields.io/badge/SQLite-local-003B57?logo=sqlite&logoColor=white)
[![License: MIT](https://img.shields.io/badge/License-MIT-green)](LICENSE)

[Contributing](CONTRIBUTING.md) · [Security](SECURITY.md) · [Changelog](CHANGELOG.md)

![Focivelo on Windows in English, showing the focus timer, daily summary, and sample tasks](.github/assets/focivelo-desktop-en.png)

## ✨ Core Features

- Focus and break presets, a count-up timer, and custom intervals.
- Task planning with a Today view, projects, tags, estimates, session links, and permanent deletion from the archive with confirmation. Linked sessions stay in the history.
- Session history, date comparisons, filtered CSV export, and JSON backup and restore.
- Optional weekly goals and rhythm suggestions for each context. A suggestion changes the adaptive preset only after approval.
- A synchronized desktop mini timer with three layouts, configurable size and placement, and optional always-on-top behavior.
- Close the main window to keep the timer running in the system tray when available. Choose **Quit** from the tray to pause, save, and exit.
- Light, dark, and system themes, adjustable text size and contrast, reduced motion, and interfaces in English, Brazilian Portuguese, European Portuguese, and Spanish.
- Responsive workspace panels, single-row navigation between settings sections, a focused desktop full-screen view, and offline help.
- Personal background images stored locally and optional sign-in startup on installed Windows builds.
- Three built-in timer cues and optional local audio imports, with preview, volume, global mute, and per-event switches. Supported imports are MP3, PCM WAV, M4A, and OGG, depending on device codecs, up to three seconds and 1 MiB each.
- On-demand signed updates from **More → Updates** for the installed Windows x64 edition.

## 📦 Platform Status

| Platform | Validation |
| --- | --- |
| Windows x64 | Local WebView2 end-to-end tests, NSIS install and uninstall checks, and portable ZIP checks. |
| Web/PWA | Local Edge, Firefox, and Playwright WebKit tests, including offline reload after the first successful load. Installation needs a compatible browser and a secure origin. |
| macOS and Linux | Build workflows are prepared. Native runtime and distribution checks are pending. |
| Android and iOS | Planned. |

The [Windows releases](https://github.com/informigados/focivelo/releases) provide an unsigned NSIS installer, a portable ZIP, and SHA-256 checksums. Both Windows packages use the Microsoft Edge WebView2 Runtime.

### 🔄 Updates

Install v1.2.0 using the Windows x64 installer to enable in-app updates. In **More → Updates**, select **Check for updates** to look up the latest stable release. End the current timer stage before selecting **Install and restart**. The updater verifies the downloaded installer and its signed version before running it. The installer replaces the app files and keeps the local data directory.

The portable edition uses the downloads on the official releases page. Quit Focivelo and replace the executable in its existing folder. Keep `portable.flag` and `Focivelo-dados` in that folder. Web users can refresh the page to load a deployed update.

## ⚡ Quick Start

Use Node.js 24 LTS, npm, and Rust through rustup. The Rust toolchain is pinned in [rust-toolchain.toml](rust-toolchain.toml). Desktop builds also need the platform packages listed in the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/). On Windows, these include the MSVC build tools, Windows SDK, and WebView2.

### 🖥️ Desktop

```bash
npm ci
npm run tauri -- dev
```

Build a local Windows installer and portable ZIP from PowerShell.

```powershell
npm run tauri -- build --bundles nsis
./scripts/portable-windows.ps1
```

Extract the portable ZIP to a writable folder. Its `portable.flag` marker directs the app to store its database in `Focivelo-dados` next to the executable.

### 🌐 Web and PWA

```bash
npm ci
rustup target add wasm32-unknown-unknown
cargo install wasm-bindgen-cli --version 0.2.131 --locked
npm run web:build
npm run web:preview
```

Open `http://127.0.0.1:4174` for the local preview. The production output is in `dist-web/`. Serve it at the root of an HTTPS origin with `.wasm` files served as `application/wasm`. Background timer behavior depends on the browser and operating system. Reopening an interrupted session restores the last persisted checkpoint for manual resume.

## 🧱 Project Layout

| Path | Purpose |
| --- | --- |
| `apps/desktop` | Tauri desktop shell and React entry point |
| `apps/web` | PWA entry point, IndexedDB, and offline cache |
| `crates` | Shared Rust domain logic, SQLite storage, and WebAssembly bindings |
| `packages` | Shared React UI, TypeScript contracts, and localization |
| `tests` | Desktop and web end-to-end coverage |

## 🔐 Data and Privacy

The app runs without an account, ads, or telemetry. The desktop stores data in SQLite, while the PWA uses IndexedDB in the current browser profile. JSON backups and CSV exports may contain personal task names and session history. Keep them in a private location.

Recorded session time and optional feedback help you review your routine. The rhythm heuristic offers suggestions for personal use and has yet to undergo product-specific scientific validation.

## 📝 Changelog

See the [changelog](CHANGELOG.md) for the latest changes.

## 👥 Authors

- [INformigados](https://github.com/informigados)
- [Alex Brito](https://github.com/alexbritodev)

## 📄 License

The project is available under the [MIT License](LICENSE). Inter is distributed under the SIL Open Font License 1.1. See the [font notice](public/brand/Inter-Variable-LICENSE.txt) and [brand typography notice](public/brand/Inter-LICENSE.txt). Third-party dependencies retain their own licenses.
