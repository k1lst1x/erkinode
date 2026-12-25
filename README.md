# Erkinode

![Erkinode — Your servers. Your freedom.](branding/erkinode-wordmark-dark.svg)

**Your servers. Your freedom.**

A free, open-source SSH, SFTP, and local terminal desktop workspace, licensed under **MIT OR Apache-2.0**, at your option. No account, subscription, paid feature tier, advertising, or telemetry. The name combines Kazakh _erkin_ (free, unconstrained) with _node_.

Save your hosts, open SSH and local terminals, and manage remote files from one local application. An independent implementation inspired by common SSH workflows; no Termius code or branding is included.

**Status: 1.0.0 desktop release. Full Termius feature parity is not claimed.**

## Screenshots

| Hosts & detected OS icons | Terminal context menu |
| --- | --- |
| ![Hosts workspace](docs/screenshots/hosts.png) | ![Terminal context menu](docs/screenshots/terminal-menu.png) |

| SFTP file browser | Security & portable storage |
| --- | --- |
| ![SFTP file browser](docs/screenshots/sftp.png) | ![Security and storage settings](docs/screenshots/settings-security.png) |

## Quick start

- **macOS:** open `Erkinode.app` from the DMG or ZIP in `/Applications`. Apple Silicon (`arm64`) and Intel (`x64`) builds are provided.
- **Windows:** use `Setup.exe` for standard installation, or `Portable.exe` for no-install use (stores data in `Erkinode-data` beside the executable).
- **Linux:** make the `x64` AppImage executable (`chmod +x`) and launch it. A supported keyring (GNOME Keyring or KWallet) is required to save secrets.

Official installers are not yet signed with platform-trusted developer certificates or notarized. Check `SHA256SUMS.txt` and GitHub build-provenance attestations (`gh attestation verify FILE --repo k1lst1x/erkinode`) before running a downloaded file.

## Add your first host

1. Select **New host** (`Cmd+N` on macOS, `Ctrl+N` elsewhere). Enter a name, address, SSH port, and username.
2. Under **Authentication**, choose a password, private key, or SSH agent. Leave credentials blank to enter them on connection. Encrypted keys can use a saved or per-connection passphrase.
3. Optionally set a group, tags, notes, color, and jump host. Save.
4. Open **SSH** or **SFTP**. Verify the first SHA-256 host fingerprint with the administrator through an independent channel before trusting it.
5. A changed fingerprint blocks the connection. Investigate before removing the old fingerprint under **Keys and trust**.

If a saved password is rejected, use **Enter password again** in the failed connection tab for a one-time retry. This does not replace the saved password; edit the host to update it permanently. Connection errors and technical details remain visible until the tab is closed or retried.

A **jump host** is an intermediate SSH server for reaching a target on a private network. Add the intermediate server as a host, then select it in the target’s **Jump host** field. For an ordinary direct SSH connection, keep **Direct connection**.

## Local terminal, context menu, and links

Choose **Local terminal** in the sidebar or press **`Cmd+T`** (macOS) / **`Ctrl+Shift+T`** (Windows/Linux). Use **Open in folder…** (`Cmd+Shift+T` / `Ctrl+Alt+T`) to choose a starting directory. Your default login shell runs on macOS/Linux; Windows uses PowerShell 7 if installed, then Windows PowerShell.

- **Context menu:** right-click or middle-click (scroll wheel) inside any terminal for **Copy**, **Paste**, **Search**, **Insert snippet**, **Clear terminal**, **Open SFTP** (SSH tabs), and **Disconnect**. Action notices confirm copy, paste, or an empty clipboard.
- **Safe paste:** native clipboard paste works across single-line and bracketed-paste shells. Non-bracketed multiline pastes open an in-app confirmation before sending text.
- **Clickable links:** hold **`Cmd`** (macOS) or **`Ctrl`** (Windows/Linux) and click any `http://` or `https://` URL printed in the terminal to open it in your default browser.
- **`sudo` helper:** standard interactive `sudo` prompts offer an explicit one-time **Use SSH password** button alongside manual typing. Passwords are never echoed or sent automatically.

See [local terminal architecture and validation](docs/LOCAL_TERMINAL.md).

## Features

- Native local terminals alongside SSH tabs, split panes, folder selection, login shells, and clean process-tree shutdown.
- Automatic remote OS labels and icons after successful SSH authentication, with an encrypted last-seen cache. [Detection details](docs/REMOTE_SYSTEMS.md).
- Host creation, editing, deletion, groups, tags, notes, favorites, search, and grid/list views.
- Passwords, private keys, `SSH_AUTH_SOCK` agents, and keyboard-interactive authentication prompts.
- Native private-key import, Ed25519 generation, and public-key display.
- Explicit trust for unknown keys, SHA-256 pinning, rejection of changed keys, and jump chains with cycle detection.
- SSH tabs, side-by-side split view, xterm.js, PTY resize, UTF-8/ANSI, scrollback, search, context menu, and clickable HTTP/HTTPS links.
- SFTP browser, conflict-protected text editor, recursive uploads/downloads with progress tracking, and sandboxed local folder access.
- Snippets insert text for review without pressing Enter automatically.
- Local SSH tunnels bound to `127.0.0.1`, stopped explicitly or when their connection closes.
- Encrypted local vault using Electron `safeStorage` (macOS Keychain, Windows DPAPI, Linux Secret Service; `basic_text` rejected), optional **4- or 6-digit** local PIN lock, and portable AES-256-GCM + Scrypt backups (`erkinode-backup`, backward-compatible with legacy `erkinode-backup-v1` and `harbor-backup-v1`).
- Portable data storage (`Erkinode-data` beside Windows `Portable.exe`, `.portable` / `portable.json`, or `ERKINODE_DATA_DIR`), inspectable in **Settings → Data storage**.
- Context isolation, renderer sandbox, local custom protocol (`erkinode://`), strict CSP, allowlisted IPC, and sender validation. No telemetry, ads, or cloud service.

## Known limitations

- No drag-and-drop, transfer resume, or server-to-server copying. New files use mode `600` and directories `700`. Recursive transfers do not preserve timestamps, ownership, ACLs, or archive attributes.
- No Mosh, Telnet, Serial, SOCKS/HTTP proxy, remote/dynamic forwarding, agent forwarding, OpenSSH config import, or managed SSH certificates.
- No AI autocomplete, cloud sync, mobile clients, team vaults, collaborative terminals, session recording, saved workspaces, or automatic in-app updates.
- SSH agents must be available to the application process. FIDO2/hardware-key interoperability requires separate validation.
- Up to 24 connections and eight jump nodes. The editor is not for large/binary files.
- The optional 4- or 6-digit PIN is a local workspace lock, not the vault's encryption key and not a biometric lock. On Windows, DPAPI ties encrypted vault storage (including in portable mode) to the current Windows user account; use encrypted `.vault` export/import to move between PCs.
- Only macOS arm64 has been validated locally. Windows, Linux, and Intel Mac builds pass CI packaging and require real desktop validation.

## Build from source

Use **Node.js 24 LTS** and **pnpm 11**. Dependencies are pinned in `pnpm-lock.yaml`.

```sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm native:setup
node node_modules/electron/install.js
pnpm dev
```

```sh
pnpm check          # TypeScript, production build, unit/integration tests
pnpm test:ui        # Electron E2E tests using temporary SSH/SFTP fixtures
pnpm run pack       # Packaged app directory for the current OS
pnpm run dist       # Installers/archives for the current OS
```

Source changes do not update an already installed `.app` or `.exe`; run `pnpm run pack` or `pnpm run dist`, quit the running copy, and reopen the new build. On macOS, run the opt-in OpenSSH interoperability test with:

```sh
ERKINODE_OPENSSH_TEST=1 pnpm test
```

## Portable and custom data folders

By default, installed builds keep encrypted data in the OS profile (e.g. `~/Library/Application Support/Erkinode/` on macOS, `%APPDATA%\Erkinode` on Windows). To keep vault, session data, logs, and crash dumps in one folder beside the app:

- **Windows Portable.exe:** automatically uses `Erkinode-data` beside the executable (`PORTABLE_EXECUTABLE_DIR`).
- **Marker / config:** place a `.portable` file or `portable.json` (`{ "dataDir": "Erkinode-data" }`) beside the app bundle, executable, or AppImage.
- **Env override:** launch with `ERKINODE_DATA_DIR=/absolute/path`.

See [storage identity](docs/STORAGE_IDENTITY.md) for full details and DPAPI notes.

## Structure

```text
electron/           Main process, encrypted vault, storage paths, SSH/SFTP, transfers, IPC
src/                React/TypeScript interface and xterm.js
shared/             Connection parsing, URL validation, remote OS identities
src/i18n/           React localization bindings
locales/            Shared English/Russian/Kazakh catalogs and translator runtime
tests/              Vault, storage, links, SSH/SFTP, local access, OpenSSH interoperability
scripts/            Development, packaging, screenshot, and UI checks
site/               Download website, browser OS detection, and user guides
docs/               Architecture, validation, screenshots, platform and publishing docs
.github/workflows/  Checks, native artifacts, public releases, and GitHub Pages
```

## Publish

In GitHub Desktop, publish this repository publicly and push `main`. Before or right after the first push, set **Settings → Pages → Source → GitHub Actions**, configure the **`release`** environment under **Settings → Environments**, and protect `v*` tags via **Settings → Rules → Rulesets**.

Run **Actions → Publish desktop release → Run workflow** on `main` to build and publish macOS (`arm64` & `x64`, DMG + ZIP), Windows (`x64`, Setup.exe + Portable.exe), and Linux (`x64`, AppImage) plus `SHA256SUMS.txt` and GitHub build-provenance attestations. See [publishing](docs/PUBLISHING.md) and [platform support](docs/PLATFORMS.md).

## Documentation and license

English is the default and fallback language. Choose English, Русский, or Қазақша in **Settings → Language**; the choice is saved locally. See [localization](docs/LOCALIZATION.md).

[Validation](docs/VALIDATION.md) records checks and their limits. `private: true` in `package.json` prevents accidental npm publication.

Licensed under **MIT OR Apache-2.0**, at your option: [MIT](LICENSE-MIT), [Apache-2.0](LICENSE-APACHE), and [license overview](LICENSE). Third-party components retain their own licenses.

[Contributing](CONTRIBUTING.md) · [Open-source principles](docs/OPEN_SOURCE.md) · [Architecture](docs/ARCHITECTURE.md) · [Brand](branding/README.md)

Release naming: [VERSIONING.md](docs/VERSIONING.md). Changes: [CHANGELOG.md](CHANGELOG.md).
