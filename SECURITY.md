# 🛡️ Security Policy

Focivelo stores tasks, focus history, preferences, and backups on the device. Reports are especially useful when they identify a risk to those records or a flaw in how the desktop shell or PWA handles untrusted input.

## 📦 Supported Scope

Reports about the current source tree and the latest published stable release are in scope. Include the exact version or commit and the affected platform.

- 🗃️ SQLite and IndexedDB storage, migrations, and backup restoration
- 🖥️ Desktop IPC permissions, WebView content boundaries, and installer behavior
- 🌐 PWA caching, local data exposure, and state isolation between tabs
- 🎵 Local media imports and audio decoding
- 🔄 Stable update manifests, signature verification, and update installation
- 📄 Exports or alerts that expose private task or session details
- 🔌 MCP snapshot contents, task proposal validation, and confirmation boundaries

## 🔒 Report a Vulnerability Privately

Use **Report a vulnerability** from the repository’s **Security** tab when private reporting is enabled. If that option is unavailable, contact the maintainers privately through an available contact method on the [INformigados GitHub profile](https://github.com/informigados). Keep suspected vulnerabilities out of public issues, discussions, and pull requests during triage.

Include the affected version and platform, the prerequisites, the observed impact, and enough information to reproduce the issue. Use synthetic data in attachments and redact credentials, private paths, and personal history.

## 🧭 Follow-up

The maintainers may request more information, assess the impact, and coordinate disclosure when a fix is available. For ordinary bugs and feature requests, see [CONTRIBUTING.md](CONTRIBUTING.md).
