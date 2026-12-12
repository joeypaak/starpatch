# Architecture

## Repository Layout

```text
├── Makefile              # Canonical dev / test / lint / build entrypoints
├── src-tauri/            # Tauri 2 + Rust preview on macOS
├── backend/              # Python 3.12+ (uv) + pywebview + Pydantic
│   ├── pyproject.toml
│   ├── src/starpatch/
│   │   ├── main.py       # Window bootstrap (Vite dev URL vs built dist)
│   │   ├── bridge/       # pywebview js_api commands + evaluate_js event bus
│   │   ├── domain/       # Pure UI-free logic & Pydantic models (unit-tested)
│   │   └── platform/     # OS-specific adapters (macOS first; Windows/Linux later)
│   └── tests/
└── frontend/             # React + TypeScript + Vite + Tailwind CSS + shadcn/ui (npm)
    ├── components.json   # shadcn/ui (base-nova / @base-ui/react)
    ├── src/
    │   ├── api/          # Sole IPC boundary for pywebview and Tauri
    │   ├── store/        # Zustand state stores
    │   ├── components/   # shadcn/ui components under ui/ + shared wrappers (incl. PlayDrawer)
    │   ├── pages/        # ModsProfilesPage, SystemPage, SettingsPage, MainPage (in PlayDrawer)
    │   ├── i18n.ts       # Lightweight EN / KO interface strings
    │   └── App.tsx
    └── package.json
```

## Backend Layering & Invariants

1. **`domain/` (pure, OS- and UI-agnostic):**
   - Pydantic schemas (`AppStatus`, future `ModPack`, `Profile`, `Settings`, `DependencyIssue`).
   - JSON5-tolerant `manifest.json` parser, archive import normalization, dependency graph checks, atomic versioned JSON store, symlink staging planner.
   - **Invariant:** Never imports `webview` or hardcodes OS paths; fully unit-tested with `pytest`.
2. **`platform/` (isolated OS adapters):**
   - Defines a small platform interface (`PlatformAdapter`) with `macos.py` as the first implementation.
   - Owns app-data directory lookup, Stardew Valley (Steam + GOG) & SMAPI detection, archive extraction fallbacks (`bsdtar` for `.rar` on macOS), symlink creation, headless SMAPI installation, and game process spawning/tracking.
3. **`bridge/` (thin RPC + event layer):**
   - Exposes a flat command class (`ApiBridge`) to `pywebview`'s `js_api`, returning JSON-serializable dicts matching a uniform result envelope:
     - Success: `{ "ok": true, "data": <payload> }`
     - Failure: `{ "ok": false, "error": { "code": "<stable_code>", "message": "<human_message>" } }`
   - Pushes async notifications (SMAPI install progress, game exit) to the frontend via `window.evaluate_js(...)` dispatching a custom window event (`starpatch:event`).

## Frontend Architecture & Tauri Migration Seam

- **Strict IPC boundary (`frontend/src/api/`):**
  - `types.ts` mirrors backend Pydantic DTOs and error shapes.
  - `transport.ts` is the **only** file that reads `window.pywebview.api` (and listens for `starpatch:event`).
  - `client.ts` exposes typed async functions (e.g., `getAppStatus()`) to Zustand stores and components.
- **Rust preview** — `transport.ts` detects Tauri and uses `invoke` and `listen`. The registered commands are `get_app_status`, `get_app_state` and `window_toggle_zoom`. Profile selection passes an optional ID to the state query. The preview has no event producers yet.
- **Rust modules** — `src-tauri/src/main.rs` runs filesystem queries on a blocking worker. `platform.rs` handles macOS paths and game detection. `state.rs` reads v1 JSON and reconstructs Vanilla. `library.rs` scans manifests and checks dependencies. Game state stays idle and the default mod import count stays zero until launch and import are ported.
- **UI library contract:** `shadcn/ui` (`base-nova`, backed by `@base-ui/react` + `lucide-react`) under `frontend/src/components/ui/`, paired with `sonner`, `zustand`, and `react-virtuoso` for virtualized mod lists.
- **Native mod drops:** `main.py` binds pywebview's document drop event to emit `files_dropped` with native full paths; the app imports those paths through the existing API/store flow. `useFileDrag` only prevents browser navigation and tracks visual drag feedback, letting drops bubble to the native listener. React never derives paths from `File.name` or starts a second import from the DOM drop event.
- **Development reloads:** Vite hot-reloads frontend changes only. After changing Python code or adding bridge commands, stop and restart `make dev` to load the new backend; refreshing the webview is not enough. Profile reordering reports a missing command with an explicit restart instruction, and other save failures include the backend error.

## Data Layout (macOS)

All persistent state lives under `~/Library/Application Support/Starpatch/`:

```text
Starpatch/
├── settings.json    # schema_version, game_dir_override, include_smapi_builtins, theme, color_scheme, language, show_in_menu_bar
├── profiles.json    # schema_version, active_profile_id, user profiles (Vanilla is built-in)
├── library/         # Master copy of imported top-level mod packs
└── staging/         # Rebuilt with symlinks strictly at Launch time, passed to SMAPI --mods-path
```

- All JSON files carry `schema_version: 1` and are written atomically (write to sibling temp file + `os.replace`) so partial writes never corrupt state and Rust `serde` can read the exact files later.
- `profiles.json` stores `profile_order` as IDs including Vanilla, while only user profile records are persisted. Legacy files without that field retain their existing order with Vanilla first. `reorder_profiles(profile_ids)` accepts an exact permutation of current IDs and preserves selection and profile contents. `ProfileStrip` uses dnd-kit pointer/keyboard sorting on separate shadcn drag handles, so reordering never triggers profile selection or file import.

## macOS Stardew Valley & SMAPI Mechanics

- **Native window chrome (`platform/macos.py`):** Driven by `AppStatus.use_custom_traffic_lights`. Under pre-macOS-26 Python runtimes (detected via Mach-O `LC_BUILD_VERSION` SDK < 26), launches `frameless=True` (`easy_drag=False`, `shadow=True`), hides legacy AppKit buttons, and renders custom `TrafficLights.tsx` wired through `frontend/src/api/` beside `.pywebview-drag-region`. When compiled against macOS 26+ SDK (or `STARPATCH_NATIVE_TRAFFIC_LIGHTS=1`, or Tauri + Rust `titleBarStyle: "Overlay"`), launches with native unified AppKit chrome (`NSWindowToolbarStyleUnified` `52pt`) and React omits custom traffic lights while reserving the `52px × 84px` native traffic-light safe zone (`data-tauri-drag-region`).
- **Auto-detection search order:**
  1. Steam: `~/Library/Application Support/Steam/steamapps/common/Stardew Valley/Contents/MacOS`
  2. GOG / standalone: `/Applications/Stardew Valley.app/Contents/MacOS`
  3. Manual override from `settings.json`.
- **SMAPI detection:** Presence of `StardewModdingAPI` (and `StardewValley-original`) inside `Contents/MacOS/`.
- **Launching:**
  - **Vanilla profile:** Executes `StardewValley-original` when SMAPI is installed, or `StardewValley` when SMAPI is not installed.
  - **Modded profile:** Rebuilds `staging/` symlinks (selected packs + optional SMAPI bundled `ConsoleCommands` and `SaveBackup` from default `Mods/`), then runs `StardewModdingAPI --mods-path "<staging>"` directly as a subprocess (no Terminal popup; SMAPI writes logs to `~/.config/StardewValley/ErrorLogs/SMAPI-latest.txt`).
- **In-app SMAPI install:** Downloads the latest official release zip from GitHub (`Pathoschild/SMAPI`), extracts to a temp dir, marks `internal/macOS/SMAPI.Installer` executable, and runs `--install --no-prompt --game-path "<game_root>"` while streaming progress events to the UI.
