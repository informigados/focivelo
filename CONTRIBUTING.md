# 🤝 Contributing to Focivelo

Thanks for helping improve Focivelo. Good contributions make focus sessions easier to manage and personal data easier to keep safe.

## 🧰 Set Up Locally

Follow the [README](README.md#-quick-start) for desktop or PWA setup. Use Node.js 24 LTS, the pinned Rust toolchain, and the checked-in lockfiles.

## 🧪 Verify Your Change

Run the Rust tests and TypeScript build from the repository root.

```bash
npm ci
cargo fmt --all --check
cargo test --workspace --locked
npm run test:unit
npm run build
```

On Windows, close other Focivelo instances before running the native WebView2 suite.

```powershell
npm run tauri -- build --debug --no-bundle
npm run test:e2e
```

Set `FOCIVELO_TEST_EXE` to the debug executable if you use a custom `CARGO_TARGET_DIR`.

For browser changes, build the PWA and run Playwright.

```bash
npm run web:build
npx playwright install chromium
npm run web:test
```

Install Firefox or WebKit through Playwright and set `FOCIVELO_BROWSER_NAME` to `firefox` or `webkit` to repeat the suite on those engines.

## 🐛 Report a Bug

Include the app version or commit, the operating system, the browser or WebView version when relevant, and the steps you took. Describe what you expected and what happened. Use synthetic tasks and sessions in examples. Send suspected vulnerabilities through the [security policy](SECURITY.md).

## 🔀 Open a Pull Request

- Keep the change focused. Explain its behavior and how you verified it.
- Add a regression test when changing timer state, storage, migrations, imports, or recommendations.
- Preserve the approval step for rhythm changes and update all four locales when changing visible text.
- Record user-facing changes under **Unreleased** in the [changelog](CHANGELOG.md).
- Stage only the files relevant to your change. Inspect `git diff --cached` and run `npm run check:public-tree` before committing. Keep local builds, test captures, private design material, credentials, and user data out of Git.

## 📦 Windows release artifacts

The ordinary desktop build works without a signing key. To publish a Windows release that the in-app updater can install, use the authorized update signing identity and load its private key and password into `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` for the build process. Keep both values in the release secret store. The desktop configuration includes the public key used by previously installed versions.

```powershell
npm run tauri -- build --bundles nsis --config src-tauri/tauri.updater-build.json
node scripts/windows-update-manifest.mjs target/release/bundle/nsis/Focivelo_1.2.0_x64-setup.exe
./scripts/portable-windows.ps1
```

Use the installer filename for the version being released. Upload the installer, its `.sig`, `latest.json`, the portable ZIP, and the SHA-256 checksums to the same stable GitHub release. Publish the draft after confirming the files and testing the installed upgrade path. The update signature authenticates the installer for Focivelo. Windows publisher authentication uses Authenticode separately.

Hosted Windows CI tests the timer, persisted state, and tray in the debug build through Windows UI Automation, then builds the release packages. Run `npm run test:e2e` with `FOCIVELO_TEST_EXE` pointing to the packaged executable on an interactive Windows machine with working WebView2 DevTools for the full native suite. Set `FOCIVELO_SIGNED_ARTIFACTS` to the folder containing the signed installer and `latest.json` and run `cargo test -p focivelo signed_release_artifacts -- --ignored` to verify the prepared release signature.

## 📄 License

Contributions to the project are shared under the [MIT License](LICENSE). See the [code of conduct](CODE_OF_CONDUCT.md) for community expectations.
