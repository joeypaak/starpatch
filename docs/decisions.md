# Decisions

Short log of non-obvious architectural and tooling choices. Add an entry when a decision affects stack, structure, contracts, or conventions—supersede prior entries rather than silently reversing them.

Format: **Date** · **Status** · **Context** · **Decision** · **Consequences**

---

## 001 — Minimal AI-native documentation setup

- **Date:** 2026-12-01
- **Status:** Accepted
- **Context:** Initializing `starpatch` as a greenfield repository developed with AI coding agents. Research (ETH Zurich's 2026 `AGENTS.md` evaluation, OpenAI's Harness Engineering, and Anthropic/HumanLayer context-engineering guidance) shows that bloated or boilerplate context files increase token cost, dilute attention, and can reduce agent task success—while stale docs actively mislead agents.
- **Decision:** Use a single root `AGENTS.md` (<100 lines) as a universal entry point and progressive-disclosure map, paired with on-demand markdown files under `docs/` (starting with this single-file decision log). Omit tool-specific shims (`CLAUDE.md`, `.cursorrules`, etc.) because `AGENTS.md` is natively supported across modern coding agents (including Claude Code v2.1.277+ as fallback). Do not pre-create empty folders or placeholder docs.
- **Consequences:**
  - Minimal upfront context overhead and a single source of truth across agents.
  - Deeper docs (`docs/architecture.md`, `docs/specs/`, `docs/plans/`, or nested `AGENTS.md` files) are added only when earned by real complexity.
  - If a tool without native `AGENTS.md` support is later used, add a 1-line pointer (e.g., `@AGENTS.md`) instead of duplicating instructions.

---

## 002 — `pywebview` `js_api` + Pydantic (no FastAPI) for Tauri/Rust parity

- **Date:** 2026-12-01
- **Status:** Superseded by 010 and 014. Keeping all calls behind `frontend/src/api/` still holds.
- **Context:** Starpatch v1 is a minimal single-user desktop utility in Python + React that will later migrate to Tauri + Rust once feature-stable. FastAPI was initially considered for the backend, but adds an unnecessary local Uvicorn HTTP server, port allocation, CORS/auth hardening, and packaging friction.
- **Decision:** Drop FastAPI. Use `pywebview`'s native `js_api` bridge (`window.pywebview.api`) for commands and `evaluate_js` for backend→frontend events, paired with standalone Pydantic models for typed schemas. Isolate all frontend IPC calls behind `frontend/src/api/` and keep `backend/` (`uv` + Python 3.12+) separate from `frontend/` (`npm` + Vite + React + TS + Tailwind).
- **Consequences:**
  - Zero local HTTP server overhead; Vite HMR still works inside `pywebview` during `make dev`.
  - Command RPC (`window.pywebview.api.<cmd>`) and event pushes map 1:1 to Tauri's `invoke` and `listen`, so migrating to Rust replaces `backend/` with `src-tauri/` and swaps one transport file in `frontend/src/api/`.
  - Browser-tab-only debugging uses a typed mock/fallback path rather than live localhost REST endpoints.

---

## 003 — Symlink staging via `--mods-path`, direct SMAPI launch, and versioned JSON state

- **Date:** 2026-12-01
- **Status:** Accepted. The host is Go since 014, 013 added the `.app` and disk image, and 019 added Windows.
- **Context:** Profiles need fast, zero-duplication mod switching without mutating Stardew Valley's default `Mods/` folder, and user data must survive the future Python → Rust migration untouched.
- **Decision:** Keep a single managed `library/` and rebuild a symlinked `staging/` directory only at launch time, passed to `StardewModdingAPI --mods-path <staging>` via direct subprocess execution (no Terminal window popup). Store profiles and settings as versioned plain JSON files (`schema_version` + atomic writes) under the OS app-data directory (`~/Library/Application Support/Starpatch/` on macOS). Defer `.app` bundling and paid Apple signing/notarization during the development phase.
- **Consequences:**
  - Zero disk duplication across profiles, safe profile editing while the game is running (since `staging/` only mutates on launch), and exact child-process lifecycle tracking without macOS Terminal permission prompts.
  - Plain JSON schemas deserialize identically in Python Pydantic and Rust `serde`.
  - Users launch modded profiles through Starpatch rather than Steam; future Windows support will use junctions/symlinks inside the isolated `platform/` layer.

---

## 004 — `shadcn/ui` (Base UI `base-nova`) + `@pick-ui-library` for frontend UI

- **Date:** 2026-12-01
- **Status:** Accepted
- **Context:** Hand-rolling accessible desktop UI controls slows iteration and produces focus/keyboard bugs; we want cohesive, ready-to-compose UI components without giving up `@base-ui/react` and the curated `@pick-ui-library` stack.
- **Decision:** Use `shadcn/ui` configured with `style: "base-nova"` (`@base-ui/react` primitives + `lucide-react` icons + Tailwind v4 CSS tokens) under `frontend/src/components/ui/`, paired with `sonner` for toasts, `zustand` for state, and `react-virtuoso` for virtualized mod lists. Do not hand-roll UI primitives.
- **Consequences:**
  - Consistent macOS-friendly styling, accessibility, and keyboard navigation with owned component code under `src/components/ui/`.
  - Keeps `@base-ui/react` underneath every interactive primitive while leveraging `shadcn` CLI ergonomics (`npx shadcn@latest add`).

---

## 005 — Magic UI spinning text for the running-game indicator

- **Date:** 2026-12-02
- **Status:** Accepted. Since 018 it follows the Animations setting.
- **Context:** The circular main-menu Play button needs a three-ring spinning-text indicator while the game is running.
- **Decision:** Add Magic UI's registry `SpinningText` component through the shadcn CLI, using its `motion` dependency for the decorative animation. Interactive controls remain shadcn/Base UI.
- **Consequences:** Adds Motion to the frontend; the component respects the user's reduced-motion preference, and decorative repeated text is hidden from assistive technology in favor of a single localized button label.

---

## 006 — Persistent profile order and accessible horizontal sorting

- **Date:** 2026-12-02
- **Status:** Accepted
- **Context:** Profiles must support left/right reordering without conflicting with profile selection, action menus, or native mod file drops.
- **Decision:** Compose dnd-kit sortable pointer/keyboard behavior with shadcn drag-handle buttons. Persist an additive `profile_order` ID list in `profiles.json`, including Vanilla, and validate exact permutations through `reorder_profiles`.
- **Consequences:** Existing v1 files load without migration; Vanilla's position can change without persisting mutable built-in profile data. Sorting previews immediately, rolls back on save failure, and leaves active selection and mod membership unchanged.

---

## 007 — Official color schemes (`Rosé Pine`, `Everforest`, `Gruvbox`) with `Rosé Pine` default

- **Date:** 2026-12-04
- **Status:** Accepted. 011 added Nord, and 017 changed the default.
- **Context:** Users want recognizable, well-balanced community color schemes (**Rosé Pine**, **Everforest**, and **Gruvbox**) with **Rosé Pine** as the default, while preserving macOS `System` / `Light` / `Dark` appearance syncing and backward compatibility with existing `settings.json` files.
- **Decision:** Keep `theme` (`"system" | "light" | "dark"`) as the light/dark appearance mode and add an orthogonal `color_scheme` field (`"rosepine" | "everforest" | "gruvbox"`, default `"rosepine"`) to `Settings`. Map each scheme's official Light and Dark palettes directly to Tailwind/shadcn CSS tokens in `frontend/src/index.css` via `html[data-theme="<scheme>"]` combined with `.dark` (Rosé Pine Dawn / Main, Everforest Light Medium / Dark Medium, Gruvbox Light / Dark), and sync the corresponding `NSWindow` background color in `platform/macos.py`.
- **Consequences:**
  - Existing v1 `settings.json` files without `color_scheme` load cleanly with `"rosepine"` and require no schema migration.
  - Every color scheme supports `System`, `Light`, and `Dark` modes across both the main window and the About window without visual flashes or mismatched native window chrome.

---

## 008 — Offline full-Unicode emoji picker (`frimousse` + `emojibase-data`)

- **Date:** 2026-12-04
- **Status:** Accepted
- **Context:** Users want to assign any macOS-supported emoji to profiles without allowing arbitrary text input or relying on macOS-only `orderFrontCharacterPalette` / `WKWebView` responder workarounds.
- **Decision:** Add the shadcn-compatible `frimousse` emoji picker component (`frontend/src/components/ui/emoji-picker.tsx`) backed by a custom offline resolver (`frontend/src/lib/emojiData.ts`) that lazily imports bundled `emojibase-data` (`en` and `ko`) with zero CDN requests.
- **Consequences:**
  - All standard Unicode emojis are searchable and rendered in macOS's native Apple Color Emoji font, with zero network dependency and no free-text input bypass.
  - Emoji datasets are dynamically code-split per locale and remain completely portable across the future Tauri + Rust / Windows / Linux migration.

## 009 — Introduce Tauri 2 alongside pywebview

- **Date** 2026-12-12
- **Status** Superseded by 010.
- **Decision** Keep Python as the default host during the port. The opt-in Rust host reads v1 data in place and keeps profile selection in the webview session. Both hosts use the existing response envelope and the same React client.
- **Consequences** Users can inspect their actual library without migrating files or running two backends in one process. The transport rejects unported actions with `NOT_MIGRATED`. Add persistence parity tests before enabling writes to shared data.

## 010 — Make Tauri 2 and Rust the sole desktop runtime

- **Date** 2026-12-12
- **Status** Superseded by 014. Supersedes 002 and 009.
- **Decision** Replace the Python host and the read-only preview with one Rust implementation. Preserve v1 data paths, JSON field names, response envelopes, and frontend command names. Use Tauri for IPC, dialogs, window management, native drops, menu bar and theme. Use macOS bsdtar, curl and open through the platform adapter.
- **Consequences** Existing libraries and profiles work in place. Stable folder IDs avoid rewriting every profile on replacement. Other operating systems need platform adapters. The default development, test, lint and release commands require Rust and Node.

## 011 — Size overlay titlebars from AppKit

- **Date** 2026-12-12
- **Status** Accepted. The measuring code is Go and Objective-C since 014.
- **Context** A fixed header height left the main and About titles below the macOS traffic lights.
- **Decision** Measure the native close button in window coordinates on the main thread. Each webview uses twice the distance from the top to the button center as its titlebar height, with a 28-point fallback. About starts hidden and requests only status and settings before its first visible layout.
- **Consequences** Both windows keep native controls and themed text. The AppKit pointer stays inside the Rust desktop adapter. Nord extends decision 007 with a Snow Storm light variant and a Polar Night dark variant, with contrast adjustments for text and actions.

## 012 — Deliver tested macOS executables through GitHub Actions

- **Date** 2026-12-12
- **Status** Accepted. 013 changed the file format, and 014 and 019 the tag and branch names.
- **Decision** Use the Makefile on native Apple Silicon and Intel runners. Keep build jobs read-only. Only a Tauri prerelease tag matching the Cargo base version and pointing to a commit on `migration/tauri-rust` can create a draft prerelease, using a separate job with contents write access and no source checkout.
- **Consequences** The release job verifies and uploads the same archives produced by the build matrix. Publication stays manual while app bundling, Developer ID signing and notarization remain deferred.

## 013 — macOS disk images and layered app icons

- **Date** 2026-12-12
- **Status** Accepted. Supersedes the ZIP delivery format in 012. 016 replaced the bundlers.
- **Decision** Use Tauri’s app and DMG bundlers with an ad-hoc signature. Xcode 26 or later compiles the layered Icon Composer source into a Liquid Glass asset catalog and a legacy ICNS fallback. macOS supplies the corner mask. The PNG preview serves as the runtime icon.
- **Consequences** Each architecture ships a disk image and SHA-256 checksum. Gatekeeper may require per-app approval until Developer ID signing and notarization are available.

## 014 — Replace Tauri and Rust with Wails 3 and Go

- **Date** 2026-12-24
- **Status** Accepted. Supersedes 010 and the tag and branch names in 012. 019 changed those names again.
- **Context** The maintainer reads TypeScript and Python and is learning Go, but doesn't read Rust. Sokgi made the same move first.
- **Decision** Rewrite the host in Go with the same behavior, v1 data files and React UI. Use Wails' generated, typed bindings instead of string command names and `{ok, data, error}` envelopes. Prefer the standard library: the only direct dependencies are Wails and `golang.org/x/sys`. Preview tags are `v<version>-wails.<n>` on `migration/wails-go`.
- **Consequences** Existing libraries and profiles work in place. The development, test, lint and release commands need Go, Node and the `wails3` command instead of Rust. The oldest supported system is macOS 13.

## 015 — Own reader for SMAPI's relaxed JSON

- **Date** 2026-12-24
- **Status** Accepted
- **Context** A manifest that can't be read makes a mod disappear from the library. The Go JSON5 package we tried rejected files that SMAPI and the Rust version accept, such as ones with a tab inside a string, a non-breaking space or a second byte order mark.
- **Decision** Parse manifests with `internal/mods/json5.go`, which only uses the standard library, and test it with those files and a fuzz test.
- **Consequences** About one file more to maintain. It is more lenient than Rust's in two ways: a broken Unicode escape becomes `�`, and a version written as a number (`1.2`) is read instead of ignored.

## 016 — App identity and native details under Wails

- **Date** 2026-12-24
- **Status** Accepted. Supersedes the bundlers in 013.
- **Decision** The bundle identifier is `sh.paak.starpatch`, and `.dev` is added in development. The build uses `wails3` for the icon catalog, app and disk image, and signs ad hoc. SMAPI is downloaded with Go's `net/http` instead of curl. The menu bar icon is created and destroyed with its setting instead of hidden, because macOS remembers hidden items.
- **Consequences** macOS treats Starpatch as a new app, so it can ask for permissions or first-launch approval again. Profiles, settings and mods are stored by folder name, not by identifier, and stay where they are.

## 017 — Default color scheme, from Sokgi

- **Date** 2026-12-24
- **Status** Accepted. Supersedes Rosé Pine as the starting scheme in 007.
- **Decision** Add the scheme `default` and start new installs with it. Its colors come from the light and dark themes of Sokgi, the maintainer's other app, and the gold of the star from Sokgi's logo. Sokgi's see-through borders are mixed with the page color into solid ones, because Starpatch's components make borders see-through themselves. Buttons and what is selected have the color of paper in this scheme, as in Sokgi; blue is only for switches that are on, badges, progress and focus.
- **Consequences** The values are copied, so a change in Sokgi has to be copied by hand. A `settings.json` without `color_scheme` now gets Default. Versions of Starpatch from before this scheme refuse a `settings.json` that has it.

## 018 — Soft 3D, Flat and animations, from Sokgi

- **Date** 2026-12-24
- **Status** Accepted.
- **Decision** Two new settings, apart from the color scheme: `design` (`soft`, the default, or `flat`) and `animations` (`vivid`, the default, or `reduced`). Both work with all five schemes and come from Sokgi. They end up as `data-design` and `data-motion` on `<html>`.
  - `frontend/src/styles/design.css` says how parts are drawn (sunken, raised, floating, sheet, flat) and `styles/motion.css` how they move. They find the parts by `data-slot` and `data-variant`. They are not in a Tailwind layer, so they win over the classes in the shadcn/ui components.
  - `lib/mouseLight.ts` measures how close the pointer is and CSS draws the light, so moving the mouse never renders React again.
  - `lib/colors.ts` registers the color variables, so that all colors change together when the scheme or the mode changes.
  - The pill in option rows and in the tabs at the bottom is one element that slides (`ui/sliding-pill.tsx`). It and the knobs of switches can be dragged. This replaces the CSS-only line under the tabs; in Flat the pill looks like that line.
  - The system's Reduce Motion always wins. In Reduced, one rule in `motion.css` stops every movement, so components need no `motion-reduce:` classes.
- **Why** Making only Default look like Sokgi left most of the app, and the four other schemes, in another style. As separate settings, any colors go with either design.
- **Consequences** Schemes with a strong main color keep it on their main buttons, which get the rounded look of Sokgi's Record button. New parts need a `data-slot`; to be lit as well, they go into `LIT` in `mouseLight.ts` and the matching list in `design.css`. Opening and closing is animated by `motion.css` instead of `tw-animate-css`, which is no longer installed. So the `animate-in` classes of a newly added shadcn/ui popup do nothing: remove them, and add its `data-slot` to `motion.css`. The code is copied, so changes in Sokgi have to be copied by hand.

## 019 — Windows, next to macOS

- **Date** 2026-12-24
- **Status** Accepted. Supersedes the tag and branch names in 014. 020 changes how to develop on a PC.
- **Context** The maintainer also has a Windows PC and wants to use and develop Starpatch on both. Sokgi already runs on both.
- **Decision**
  - One code base. `system_darwin.go` and `system_windows.go` have the same functions, so the compiler says when one is missing.
  - No C code on Windows. A PC needs only Git, Go, Node, NSIS and `wails3` to build Starpatch, and a Mac can build it too.
  - Junctions instead of symlinks in `staging/`, because Windows only lets administrators and developers make symlinks.
  - Data in `%LOCALAPPDATA%` and not in the roaming folder, which some companies and schools copy to a server: a library can be large.
  - An NSIS installer for the current user only, as in Sokgi, which needs no administrator. Uninstalling keeps the user's data.
  - Windows keeps its own title bar, colored like the page, instead of one drawn by us. Its buttons, snapping and accessibility then work as everywhere.
  - `Taskfile.yml` has the test and lint steps, because Windows has no `make`.
  - The migration is over: work happens on `main`, and preview tags are `v<version>-preview.<n>`. GitHub builds, installs, opens and uninstalls the Windows app for every pull request.
- **Consequences** The installer is not signed, so Windows warns about it. The Xbox version of the game isn't found by itself. The Windows files were copied from Sokgi, so changes there have to be copied by hand.

---

## 020 — Development on a PC happens in WSL

- **Date** 2026-12-25
- **Status** Accepted. Supersedes the tools on a PC in 019.
- **Context** The maintainer dislikes developing on Windows itself and wants only the app to open there.
- **Decision**
  - All tools live in WSL. Nothing but WSL is installed on Windows.
  - The commands are `wails3` commands, the same on a Mac and in WSL. The Makefile is gone: it only gave the tasks a second name, and Sokgi has none.
  - On Linux, `Taskfile.yml` builds for Windows. A Linux version of `system_*.go` would be a third system to maintain, and its tests would say nothing about Windows.
  - So the Go tests are Windows programs too. `go test` starts them from WSL, without a window, and they use the real Windows folders, links and programs.
  - The development build keeps its console. WSL ends a Windows program together with its Linux side only if it has one, and `wails3 dev` needs that to restart the app.
  - GitHub's `windows` job still builds in Windows itself, so that a release doesn't depend on WSL. The `wsl` job checks the way of working described in the README.
- **Consequences** An editor's Go plugin has to be told `GOOS=windows`. Ubuntu also finds programs of Windows, such as `npm`, so its own have to come first in `PATH`. The project has to be in the Linux file system, because WSL doesn't report changes to files on `C:`.
