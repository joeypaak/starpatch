# Architecture

## Desktop host

Starpatch uses Wails 3 on macOS. `main.go` embeds the built frontend in the executable. `Taskfile.yml` and `build/` hold the build steps, `Info.plist` files and icon source; the Makefile is the short way to run them.

### Go packages under `internal/`

Each package only imports the ones below it in this list.

- `desktop` is the only package that uses Wails. It owns the windows, menus, dialogs, optional menu bar icon, native theme and drop events. The menu bar's Play action uses the same frontend launch flow as the window. `native_darwin.go` holds the few AppKit calls that Wails has no function for.
- `app` has `Service`, whose exported methods are what the frontend can call. A mutex serializes state changes, launch checks and staging rebuilds. Native pickers and SMAPI downloads run outside the lock. A goroutine waits for the game and clears the running state before it reports the exit. `Service` reaches the desktop only through the functions in `Host`, so its tests need no window.
- `mods` reads relaxed JSON manifests (`json5.go`), groups nested sub-mods into toggleable packs and resolves required dependencies case-insensitively, including content pack targets and optional SMAPI built-ins. It copies source folders or extracts archives into private temporary directories, and checks IDs before installing a pack. Confirmed replacements retain the existing folder ID and preserve profile membership.
- `store` validates and saves settings and profiles. Files newer than schema v1 are rejected.
- `platform` isolates macOS paths, game detection, archive extraction, Finder actions, SMAPI installation, symlink staging and process launch. System tools get argument arrays, never a shell command line.

## Frontend and IPC

React, Zustand and react-virtuoso use the typed functions in `frontend/src/api/client.ts`. Only `client.ts` and `transport.ts` import Wails. `make bindings` generates `frontend/bindings/` from the exported methods of `app.Service` and `desktop.Windows`; the folder isn't in git, and builds, tests and lint generate it first. The generated types have `string` where the app has a fixed set of values, so `client.ts` returns the narrower types from `types.ts`.

### `frontend/src/`

```text
App.tsx       # The main window: header, tabs, Play drawer and events from Go
pages/        # One file per tab, the Play drawer's contents (MainPage) and the About window
components/   # Parts that know about Starpatch, such as ModRow and ProfileStrip
  ui/         # shadcn/ui components, adapted to this app
store/        # Zustand: the last AppState from Go, and what the window itself remembers
hooks/ lib/   # Appearance, file drags, the mouse light, dragging and other helpers
api/          # Everything that talks to Go
styles/       # How parts are drawn and how they move
```

Use the shared parts before writing new ones: `Section` and `SettingRow` for a card of settings, `Choice` for a row of options, `ConfirmDialog` before something that can't be undone, and `Card` for any other sheet.

### Appearance

`hooks/useAppearance.ts` puts the color scheme, mode, design and animations on `<html>`, in both windows. Three stylesheets read them:

- `index.css` has the colors of each scheme.
- `styles/design.css` says how parts are drawn, in Soft 3D or Flat, and where each color goes.
- `styles/motion.css` says how they move, in Vivid or Reduced.

The last two find parts by `data-slot` and win over Tailwind's classes, so colors and shadows of buttons, switches and option rows are there and not in the components. `lib/mouseLight.ts` only measures where the light is. A color that differs between schemes also goes into the list in `lib/colors.ts`, or it jumps instead of fading.

### Calls and events

A Go method returns a value or an `app.Error` with a `code` and `message`. Wails passes that on as the `cause` of a rejected promise, and `transport.ts` turns it into a `BridgeError`. Go's nil slices would arrive as `null`, so Go always sends lists that exist.

The transport listens for `starpatch:event` carrying `{type, payload}`. Go emits installation progress, game exits, menu launch requests, settings changes and native drag events. Only `files_dropped` provides import paths; Wails sends them because `<html>` has `data-file-drop-target`. DOM drag handlers provide feedback and prevent browser navigation. The window buttons are always macOS's own and sit on top of the page, and the `.drag-region` CSS class marks the header that moves the window. Each page asks for the title bar height, measured from the native close button, before mounting. About starts hidden, loads only settings and detection status, then shows after layout to avoid a flash of the default theme.

## Data Layout (macOS)

All persistent state lives under `~/Library/Application Support/Starpatch/`:

```text
Starpatch/
├── settings.json    # schema_version, game_dir_override, include_smapi_builtins, theme, color_scheme, design, animations, language, show_in_menu_bar
├── profiles.json    # schema_version, active_profile_id, user profiles (Vanilla is built-in)
├── library/         # Master copy of imported top-level mod packs
└── staging/         # Rebuilt with symlinks strictly at Launch time, passed to SMAPI --mods-path
```

- Settings and profiles use `schema_version: 1`. Each save flushes and syncs a temporary sibling before atomically replacing the destination.
- `profiles.json` stores `profile_order` as IDs including Vanilla, while only user profile records are persisted. Legacy files without that field retain their existing order with Vanilla first. `ReorderProfiles` accepts an exact permutation of current IDs and preserves selection and profile contents. `ProfileStrip` uses dnd-kit pointer/keyboard sorting on separate shadcn drag handles, so reordering never triggers profile selection or file import.

## macOS Stardew Valley & SMAPI Mechanics

- A valid manual override takes priority, followed by Steam at `~/Library/Application Support/Steam/steamapps/common/Stardew Valley/Contents/MacOS` and GOG at `/Applications/Stardew Valley.app/Contents/MacOS`.
- **SMAPI detection:** Presence of `StardewModdingAPI` (and `StardewValley-original`) inside `Contents/MacOS/`.
- **Launching:**
  - **Vanilla profile:** Executes `StardewValley-original` when SMAPI is installed, or `StardewValley` when SMAPI is not installed.
  - **Modded profile:** Rebuilds `staging/` symlinks (selected packs + optional SMAPI bundled `ConsoleCommands` and `SaveBackup` from default `Mods/`), then runs `StardewModdingAPI --mods-path "<staging>"` directly as a subprocess (no Terminal popup; SMAPI writes logs to `~/.config/StardewValley/ErrorLogs/SMAPI-latest.txt`).
- **In-app SMAPI install:** Go downloads the latest official release zip from GitHub (`Pathoschild/SMAPI`), extracts to a temp dir, marks `internal/macOS/SMAPI.Installer` executable, and runs `--install --no-prompt --game-path "<game_root>"` while streaming progress events to the UI.
