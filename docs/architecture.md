# Architecture

## Desktop host

Starpatch uses Tauri 2 on macOS. The CLI starts Vite for development and embeds the frontend build in the release executable. `src-tauri/tauri.conf.json` configures the main window, asset paths, and event and window-drag permissions for the main and About windows.

### Rust modules under `src-tauri/src/`

- `main.rs` registers the client commands, dispatches blocking work to worker threads, and owns the shared session. A mutex serializes state changes, launch checks and staging rebuilds. Native pickers and SMAPI downloads run outside the lock. A child waiter clears running state before reporting exit.
- `desktop.rs` owns Tauri dialogs, native window actions, About window reuse, theme sync, and the optional menu bar. The menu Play action uses the same frontend launch flow as the window.
- `state.rs` validates settings, reconstructs profiles, applies edits and builds snapshots. Files newer than schema v1 are rejected.
- `library.rs` reads relaxed JSON manifests, groups nested sub-mods into toggleable packs and resolves required dependencies case-insensitively, including content pack targets and optional SMAPI built-ins.
- `importer.rs` copies source folders or extracts archives into private temporary directories. It checks IDs before installing a pack. Confirmed replacements retain the existing folder ID and preserve profile membership. Removal clears references in every profile.
- `platform.rs` isolates macOS paths, game detection, archive extraction, Finder actions, headless installation, symlink staging and process launch. The host uses system tools via argument arrays.

## Frontend and IPC

React, Zustand and react-virtuoso use the typed functions in `frontend/src/api/client.ts`. Only `transport.ts` imports Tauri APIs. It calls `invoke(command, { args })` with positional arguments and unwraps `{ok: true, data}` or throws a `BridgeError` for `{ok: false, error: {code, message}}`. The JSON types live in `types.ts`.

The transport listens for `starpatch:event` carrying `{type, payload}`. Rust emits installation progress, game exits, menu launch requests, settings changes and native drag events. Only `files_dropped` provides import paths. DOM drag handlers provide feedback and prevent browser navigation. Native traffic lights use the overlay titlebar and the React header reserves the drag region. Each webview measures the native close button’s center in window coordinates before mounting. About starts hidden, loads only settings and detection status, then shows after layout to avoid a flash of the default theme.

## Data Layout (macOS)

All persistent state lives under `~/Library/Application Support/Starpatch/`:

```text
Starpatch/
├── settings.json    # schema_version, game_dir_override, include_smapi_builtins, theme, color_scheme, language, show_in_menu_bar
├── profiles.json    # schema_version, active_profile_id, user profiles (Vanilla is built-in)
├── library/         # Master copy of imported top-level mod packs
└── staging/         # Rebuilt with symlinks strictly at Launch time, passed to SMAPI --mods-path
```

- Settings and profiles use `schema_version: 1`. Each save flushes and syncs a temporary sibling before atomically replacing the destination.
- `profiles.json` stores `profile_order` as IDs including Vanilla, while only user profile records are persisted. Legacy files without that field retain their existing order with Vanilla first. `reorder_profiles(profile_ids)` accepts an exact permutation of current IDs and preserves selection and profile contents. `ProfileStrip` uses dnd-kit pointer/keyboard sorting on separate shadcn drag handles, so reordering never triggers profile selection or file import.

## macOS Stardew Valley & SMAPI Mechanics

- A valid manual override takes priority, followed by Steam at `~/Library/Application Support/Steam/steamapps/common/Stardew Valley/Contents/MacOS` and GOG at `/Applications/Stardew Valley.app/Contents/MacOS`.
- **SMAPI detection:** Presence of `StardewModdingAPI` (and `StardewValley-original`) inside `Contents/MacOS/`.
- **Launching:**
  - **Vanilla profile:** Executes `StardewValley-original` when SMAPI is installed, or `StardewValley` when SMAPI is not installed.
  - **Modded profile:** Rebuilds `staging/` symlinks (selected packs + optional SMAPI bundled `ConsoleCommands` and `SaveBackup` from default `Mods/`), then runs `StardewModdingAPI --mods-path "<staging>"` directly as a subprocess (no Terminal popup; SMAPI writes logs to `~/.config/StardewValley/ErrorLogs/SMAPI-latest.txt`).
- **In-app SMAPI install:** Downloads the latest official release zip from GitHub (`Pathoschild/SMAPI`), extracts to a temp dir, marks `internal/macOS/SMAPI.Installer` executable, and runs `--install --no-prompt --game-path "<game_root>"` while streaming progress events to the UI.
