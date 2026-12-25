# Architecture

## Desktop host

Starpatch uses Wails 3 on macOS and Windows. `main.go` embeds the built frontend in the executable. `Taskfile.yml` holds the tasks and `build/` the build steps: `build/darwin` has the `Info.plist` files, `build/windows` the manifest and the NSIS installer. `wails3 dev`, `wails3 build` and `wails3 package` run those tasks too.

There is no Linux version. On Linux, which is WSL on a Windows PC, `Taskfile.yml` builds for Windows. Go, Node, Vite and the frontend tests run in Linux. WSL starts the Windows programs that Go makes, which are the app and the Go tests, in Windows. The app reaches Vite through `localhost`, which WSL shares with Windows, and gets Vite's address through `WSLENV`.

### Go packages under `internal/`

Each package only imports the ones below it in this list.

- `desktop` is the only package that uses Wails. It owns the windows, menus, dialogs, optional menu bar or tray icon, native theme and drop events. The icon's Play action uses the same frontend launch flow as the window.
- `app` has `Service`, whose exported methods are what the frontend can call. A mutex serializes state changes, launch checks and staging rebuilds. Native pickers and SMAPI downloads run outside the lock. A goroutine waits for the game and clears the running state before it reports the exit. `Service` reaches the desktop only through the functions in `Host`, so its tests need no window.
- `mods` reads relaxed JSON manifests (`json5.go`), groups nested sub-mods into toggleable packs and resolves required dependencies case-insensitively, including content pack targets and optional SMAPI built-ins. It copies source folders or extracts archives into private temporary directories, and checks IDs before installing a pack. Confirmed replacements retain the existing folder ID and preserve profile membership.
- `store` validates and saves settings and profiles. Files newer than schema v1 are rejected.
- `platform` isolates paths, game detection, archive extraction, opening folders, SMAPI installation, staging links and process launch. System tools get argument arrays, never a shell command line.

In `desktop` and `platform`, `system_darwin.go` and `system_windows.go` have the same functions, each for its own system. Go only compiles the one for the system it builds for. Windows needs no C code, so it can be built and checked from any computer.

## Frontend and IPC

React, Zustand and react-virtuoso use the typed functions in `frontend/src/api/client.ts`. Only `client.ts` and `transport.ts` import Wails. `wails3 task common:generate:bindings` generates `frontend/bindings/` from the exported methods of `app.Service` and `desktop.Windows`; the folder isn't in git, and builds, tests and lint generate it first. The generated types have `string` where the app has a fixed set of values, so `client.ts` returns the narrower types from `types.ts`.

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

The transport listens for `starpatch:event` carrying `{type, payload}`. Go emits installation progress, game exits, menu launch requests, settings changes and native drag events. Only `files_dropped` provides import paths; Wails sends them because `<html>` has `data-file-drop-target`. DOM drag handlers provide feedback and prevent browser navigation. On macOS, Go sends events when files enter or leave the window; on Windows the DOM events are enough.

The window buttons are always the system's own. On macOS they sit on top of the page, and the `.drag-region` CSS class marks the header that moves the window. Each page asks for the title bar height, measured from the native close button, before mounting. On Windows the system draws the whole title bar, so that height is 0, and `useAppearance` calls `ColorTitlebar` to give it the background of the page. About starts hidden, loads only settings and detection status, then shows after layout to avoid a flash of the default theme.

## Data Layout

All persistent state lives under `~/Library/Application Support/Starpatch/` on macOS and `%LOCALAPPDATA%\Starpatch\` on Windows:

```text
Starpatch/
├── settings.json    # schema_version, game_dir_override, include_smapi_builtins, theme, color_scheme, design, animations, language, show_in_menu_bar
├── profiles.json    # schema_version, active_profile_id, user profiles (Vanilla is built-in)
├── library/         # Master copy of imported top-level mod packs
├── staging/         # Rebuilt with links strictly at Launch time, passed to SMAPI --mods-path
└── webview/         # Windows only: files of the web view
```

- Settings and profiles use `schema_version: 1`. Each save flushes and syncs a temporary sibling before atomically replacing the destination.
- `profiles.json` stores `profile_order` as IDs including Vanilla, while only user profile records are persisted. Legacy files without that field retain their existing order with Vanilla first. `ReorderProfiles` accepts an exact permutation of current IDs and preserves selection and profile contents. `ProfileStrip` uses dnd-kit pointer/keyboard sorting on separate shadcn drag handles, so reordering never triggers profile selection or file import.

## Stardew Valley & SMAPI Mechanics

- **Launching:** The game is a direct subprocess without a visible console. SMAPI reads commands from its console and asks again at once when there is nothing to read, which would keep a processor core busy. So the game gets a pipe as its input that stays open and never says anything. The game holds both ends of it, so it stays open after Starpatch quits.
- **In-app SMAPI install:** Go downloads the latest official release zip from GitHub (`Pathoschild/SMAPI`), extracts it to a temporary folder, and runs the installer for this system with `--install --no-prompt --game-path "<game_root>"` while it sends progress events to the UI. To check this with the real SMAPI: `STARPATCH_TEST_ONLINE=1 go test ./internal/platform -run RealSMAPI -v`.
- Tests never look for the real game: `Dirs.Games` says where stores put it, and tests have their own. The programs that the tests start are copies of the test program itself (see `TestMain`).

### macOS

- A valid manual override takes priority, followed by Steam at `~/Library/Application Support/Steam/steamapps/common/Stardew Valley/Contents/MacOS` and GOG at `/Applications/Stardew Valley.app/Contents/MacOS`.
- **SMAPI detection:** Presence of `StardewModdingAPI` (and `StardewValley-original`) inside `Contents/MacOS/`.
- **Launching:**
  - **Vanilla profile:** Executes `StardewValley-original` when SMAPI is installed, or `StardewValley` when SMAPI is not installed.
  - **Modded profile:** Rebuilds `staging/` symlinks (selected packs + optional SMAPI bundled `ConsoleCommands` and `SaveBackup` from default `Mods/`), then runs `StardewModdingAPI --mods-path "<staging>"`. SMAPI writes logs to `~/.config/StardewValley/ErrorLogs/SMAPI-latest.txt`.
- **Installer:** `internal/macOS/SMAPI.Installer`, marked executable first. The lines it writes are shown as progress.
- **Archives:** The system's bsdtar opens all formats.

### Windows

- After a valid manual override come the folders that Steam and GOG wrote in the registry, all Steam libraries in `libraryfolders.vdf`, and the usual folders. `storeFolders` follows SMAPI's own list. The Xbox app's version has to be chosen by hand.
- **Programs:** `Stardew Valley.exe` for Vanilla, and `StardewModdingAPI.exe` next to it for modded profiles. SMAPI renames nothing. Its log is `%APPDATA%\StardewValley\ErrorLogs\SMAPI-latest.txt`.
- **Links:** `staging/` has junctions. Go reports those as irregular files, not as symlinks, so use `platform.IsLink`. Files in OneDrive are irregular too: use `platform.IsFile` instead of `IsRegular`.
- **Installer:** `internal/windows/SMAPI.Installer.exe` clears its console, which fails when its output goes to another program. It runs in a hidden console of its own, so only our own steps are shown as progress.
- **Archives:** Go opens ZIP files, because the tar of Windows can't write every letter in a file name. That tar opens the other formats; versions from before late 2023 don't know 7z and RAR.
- **Renaming** goes through `platform.Rename`, which tries again while an antivirus program has the file open.
