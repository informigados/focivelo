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
- Preserve the approval step for rhythm changes and update both locales when changing visible text.
- Record user-facing changes under **Unreleased** in the [changelog](CHANGELOG.md).
- Stage only the files relevant to your change. Inspect `git diff --cached` and run `npm run check:public-tree` before committing. Keep local builds, test captures, private design material, credentials, and user data out of Git.

## 📄 License

Contributions to the project are shared under the [MIT License](LICENSE). See the [code of conduct](CODE_OF_CONDUCT.md) for community expectations.
