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
- **Status:** Accepted
- **Context:** Starpatch v1 is a minimal single-user desktop utility in Python + React that will later migrate to Tauri + Rust once feature-stable. FastAPI was initially considered for the backend, but adds an unnecessary local Uvicorn HTTP server, port allocation, CORS/auth hardening, and packaging friction.
- **Decision:** Drop FastAPI. Use `pywebview`'s native `js_api` bridge (`window.pywebview.api`) for commands and `evaluate_js` for backend→frontend events, paired with standalone Pydantic models for typed schemas. Isolate all frontend IPC calls behind `frontend/src/api/` and keep `backend/` (`uv` + Python 3.12+) separate from `frontend/` (`npm` + Vite + React + TS + Tailwind).
- **Consequences:**
  - Zero local HTTP server overhead; Vite HMR still works inside `pywebview` during `make dev`.
  - Command RPC (`window.pywebview.api.<cmd>`) and event pushes map 1:1 to Tauri's `invoke` and `listen`, so migrating to Rust replaces `backend/` with `src-tauri/` and swaps one transport file in `frontend/src/api/`.
  - Browser-tab-only debugging uses a typed mock/fallback path rather than live localhost REST endpoints.

---

## 003 — Symlink staging via `--mods-path`, direct SMAPI launch, and versioned JSON state

- **Date:** 2026-12-01
- **Status:** Accepted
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
- **Status:** Accepted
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
- **Status:** Accepted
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
- **Status** Accepted for migration
- **Decision** Keep Python as the default host during the port. The opt-in Rust host reads v1 data in place and keeps profile selection in the webview session. Both hosts use the existing response envelope and the same React client.
- **Consequences** Users can inspect their actual library without migrating files or running two backends in one process. The transport rejects unported actions with `NOT_MIGRATED`. Add persistence parity tests before enabling writes to shared data.

## 010 — Make Tauri 2 and Rust the sole desktop runtime

- **Date** 2026-12-12
- **Status** Accepted. Supersedes 002 and 009.
- **Decision** Replace the Python host and the read-only preview with one Rust implementation. Preserve v1 data paths, JSON field names, response envelopes, and frontend command names. Use Tauri for IPC, dialogs, window management, native drops, menu bar and theme. Use macOS bsdtar, curl and open through the platform adapter.
- **Consequences** Existing libraries and profiles work in place. Stable folder IDs avoid rewriting every profile on replacement. Other operating systems need platform adapters. The default development, test, lint and release commands require Rust and Node.

## 011 — Size overlay titlebars from AppKit

- **Date** 2026-12-12
- **Status** Accepted
- **Context** A fixed header height left the main and About titles below the macOS traffic lights.
- **Decision** Measure the native close button in window coordinates on the main thread. Each webview uses twice the distance from the top to the button center as its titlebar height, with a 28-point fallback. About starts hidden and requests only status and settings before its first visible layout.
- **Consequences** Both windows keep native controls and themed text. The AppKit pointer stays inside the Rust desktop adapter. Nord extends decision 007 with a Snow Storm light variant and a Polar Night dark variant, with contrast adjustments for text and actions.

## 012 — Deliver tested macOS executables through GitHub Actions

- **Date** 2026-12-12
- **Status** Accepted
- **Decision** Use the Makefile on native Apple Silicon and Intel runners. Keep build jobs read-only. Only a Tauri prerelease tag matching the Cargo base version and pointing to a commit on `migration/tauri-rust` can create a draft prerelease, using a separate job with contents write access and no source checkout.
- **Consequences** The release job verifies and uploads the same archives produced by the build matrix. Publication stays manual while app bundling, Developer ID signing and notarization remain deferred.

## 013 — macOS disk images and layered app icons

- **Date** 2026-12-12
- **Status** Accepted. Supersedes the ZIP delivery format in 012.
- **Decision** Use Tauri’s app and DMG bundlers with an ad-hoc signature. Xcode 26 or later compiles the layered Icon Composer source into a Liquid Glass asset catalog and a legacy ICNS fallback. macOS supplies the corner mask. The PNG preview serves as the runtime icon.
- **Consequences** Each architecture ships a disk image and SHA-256 checksum. Gatekeeper may require per-app approval until Developer ID signing and notarization are available.
