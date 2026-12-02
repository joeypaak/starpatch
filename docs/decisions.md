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
