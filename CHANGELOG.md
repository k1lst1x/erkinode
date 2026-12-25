# Changelog

## 1.0.0 — 2026-12-23

First clean public release of Erkinode — a free, open-source SSH, SFTP, and local terminal desktop workspace.

### Terminal and SSH

- Secure SSH connections with host key verification (TOFU), SHA-256 pinning, changed-key blocking, jump hosts with cycle rejection, loopback tunnels, password/key/agent auth, and keyboard-interactive prompts.
- Built-in local terminals powered by native PTYs (Zsh, Bash, Dash on macOS/Linux; PowerShell 7 / Windows PowerShell on Windows) with folder picker, split panes, search, and process-tree cleanup.
- Terminal context menu on right-click or middle-click (scroll wheel) with Copy, Paste, Search, Insert snippet, Clear terminal, Open SFTP, and Disconnect, plus short action notices and middle-click autoscroll prevention.
- Native clipboard paste (`webContents.paste()`) with accurate empty-clipboard detection, bracketed-paste awareness, and an in-app confirmation dialog for non-bracketed multiline pastes.
- Clickable HTTP/HTTPS links in terminal output using `Ctrl+Click` (Windows/Linux) or `Cmd+Click` (macOS), including wrapped lines, balanced parentheses, and IPv6 URLs.
- Automatic, bounded, read-only remote OS detection with distribution branding icons and encrypted caching.
- Safe interactive `sudo` password prompt detection with an explicit one-time choice to send the in-memory SSH password or enter it manually.

### SFTP and file management

- Remote file browsing, permissions (`chmod`), mkdir, rename, and delete with safety confirmations.
- Conflict-protected text file editor with atomic remote saves.
- Recursive file and folder uploads/downloads with progress tracking, symlink safety checks, and refusal to overwrite existing destinations.
- Sandboxed local folder picker requiring explicit user consent.

### Local security and storage

- Zero tracking, telemetry, or third-party cloud sync.
- Encrypted local vault anchored in the OS credential store (macOS Keychain, Windows DPAPI, Linux Secret Service with strict rejection of plaintext `basic_text` fallback).
- Optional local PIN lock (disabled by default) supporting **4-digit or 6-digit** PINs stored only as salted Scrypt verifiers, with launch, sleep, manual (`Cmd/Ctrl+Shift+L`), and configurable inactivity locking, rate limiting, and session teardown on lock.
- Versioned portable encrypted backups (`erkinode-backup`, AES-256-GCM + Scrypt) with authenticated metadata and backward compatibility for legacy `erkinode-backup-v1` and `harbor-backup-v1` envelopes.
- Portable data storage mode: Windows portable builds keep data in `Erkinode-data` beside the executable via `PORTABLE_EXECUTABLE_DIR`, and any build supports `.portable`, `portable.json`, or `ERKINODE_DATA_DIR`, visible in **Settings → Data storage**.
- Process-level guard against the Node.js/macOS positive-errno `RangeError` on TCP stream reads.
- Sandboxed Electron renderer with context isolation, strict CSP, allowlisted IPC, and blocked external navigations.

### Localization and packaging

- Complete interface, native dialogs, menus, and error messages in English, Russian, and Kazakh (`en`, `ru`, `kk`).
- Native packages for macOS (Apple Silicon `arm64` and Intel `x64`, DMG and ZIP, ad-hoc signed and verified), Windows (`x64` Setup.exe and Portable.exe), and Linux (`x64` AppImage), with SHA-256 checksums and GitHub build-provenance attestations.

Installers are not yet signed with platform-trusted developer certificates or notarized. macOS arm64 is validated locally; installed desktop testing on Windows, Linux, and Intel Mac remains ongoing.
