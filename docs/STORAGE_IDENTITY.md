# Storage identity

Erkinode uses one stable technical identity across upgrades:

- application and credential-store name `Erkinode`, including `~/Library/Application Support/Erkinode/` on macOS;
- bundle ID `io.github.k1lst1x.erkinode`;
- local custom protocol `erkinode://app/`;
- renderer bridge and IPC names `window.erkinode` and `erkinode:*`;
- portable backup family `erkinode-backup` with an independent numeric `formatVersion`;
- developer test environment variables beginning with `ERKINODE_`.

These identifiers are established by the first public beta and must remain stable. Changing the storage namespace, bundle ID, or credential-store identity later can make an existing encrypted vault appear missing or inaccessible. Any future migration requires an explicit versioned format, recovery and rollback behavior, and tests using real data produced by an earlier signed build.

The source repository folder can be renamed without moving the OS vault. New portable backups use the filename `erkinode-backup.vault`. Imports retain explicit compatibility with the historical `harbor-backup-v1` and `erkinode-backup-v1` markers. Every supported released format has a synthetic encrypted fixture in the test suite; future schema changes must add an ordered migration and preserve those tests.

## Portable and custom data directories

By default, installed builds use the standard OS profile directory (for example `~/Library/Application Support/Erkinode/` on macOS or `%APPDATA%\Erkinode` on Windows). To keep vault data, Chromium session data, logs, and crash dumps together in one folder beside the app:

- **Windows Portable.exe** automatically uses `Erkinode-data` inside `PORTABLE_EXECUTABLE_DIR` (the folder containing the portable executable).
- **Sidecar marker** (`.portable`) or existing `Erkinode-data` folder beside the app bundle / executable / AppImage activates portable mode.
- **Sidecar config** (`portable.json`) beside the app accepts `{ "dataDir": "my-data" }` (relative paths stay inside the application folder; absolute paths are supported). Invalid JSON fails explicitly rather than falling back to the user profile.
- **Environment variable** `ERKINODE_DATA_DIR=/absolute/path` overrides storage location at launch.

On Windows, `safeStorage` still encrypts secrets with DPAPI bound to the current Windows user account. Portable mode avoids writing app files into `%APPDATA%`, while moving encrypted data to a different computer or account requires exporting and restoring a password-protected `.vault` backup.
