# AGENTS.md

`starpatch` — minimal Stardew Valley mod manager (`pywebview` + React/TypeScript + Python; macOS first, planned migration to Tauri + Rust). See `README.md`.

## Commands

- **Dev (Vite HMR + pywebview window):** `make dev`
- **All tests:** `make test`
- **Lint & typecheck:** `make lint`
- **Production frontend build:** `make build`
- **Single backend test:** `uv run --directory backend pytest tests/<file>.py -k <name>`
- **Single frontend test:** `npm --prefix frontend test -- <file>`

## Docs

Read on demand—only load files relevant to the current task:

- `docs/decisions.md` — Why architectural, IPC, storage, and UI library choices were made (read before changing stack, structure, or conventions).
- `docs/architecture.md` — Module boundaries, `pywebview` ↔ Tauri migration seam, data layout, and macOS/SMAPI mechanics.
- `docs/specs/v1.md` — v1 functional behavior, contracts, edge cases, and non-goals.

Add temporary multi-session plans in `docs/plans/<task>.md` only when needed, and delete once shipped.

## Rules

- **Keep this file minimal (<100 lines).** Map, not manual—move details to `docs/`.
- **Keep docs in sync with code.** Update affected docs in the same change as code, and log non-obvious architectural choices in `docs/decisions.md`.
- **Use `shadcn/ui` (Base UI `base-nova`) + `@pick-ui-library` for frontend UI.** Add primitives via `npx shadcn@latest add <component> --cwd frontend` into `frontend/src/components/ui/` (backed by `@base-ui/react`, `sonner`, `lucide-react`) alongside `zustand` and `react-virtuoso`. Never hand-roll UI primitives.
- **Keep the IPC seam strict.** React components must never touch `window.pywebview` directly; route all backend calls and events through `frontend/src/api/` so swapping to Tauri `invoke`/`emit` later changes one adapter.
- **Isolate OS specifics.** Put all macOS/Windows/Linux paths, SMAPI/game detection, symlinks, and process launching in `backend/src/starpatch/platform/`; keep `domain/` pure and testable without `pywebview`.
