# AGENTS.md

`starpatch` — minimal Stardew Valley mod manager (`Tauri 2` + React/TypeScript + Rust, macOS first). See `README.md`.

## Commands

- **Dev (Vite HMR + Tauri window):** `make dev`
- **All tests:** `make test`
- **Lint & typecheck:** `make lint`
- **Production desktop build:** `make build`
- **macOS app and disk image:** `make dmg`
- **Single backend test:** `cargo test --manifest-path src-tauri/Cargo.toml <name>`
- **Single frontend test:** `npm --prefix frontend test -- <file>`

## Docs

Read on demand—only load files relevant to the current task:

- `docs/decisions.md` — Why architectural, IPC, storage, and UI library choices were made (read before changing stack, structure, or conventions).
- `docs/architecture.md` — Module boundaries, Tauri IPC, data layout, and macOS/SMAPI mechanics.
- `docs/specs/v1.md` — v1 functional behavior, contracts, edge cases, and non-goals.

Add temporary multi-session plans in `docs/plans/<task>.md` only when needed, and delete once shipped.

## Rules

- **Keep this file minimal (<100 lines).** Map, not manual—move details to `docs/`.
- **Keep docs in sync with code.** Update affected docs in the same change as code, and log non-obvious architectural choices in `docs/decisions.md`.
- **Use `shadcn/ui` (Base UI `base-nova`) + `@pick-ui-library` for frontend UI.** Add primitives via `npx shadcn@latest add <component> --cwd frontend` into `frontend/src/components/ui/` (backed by `@base-ui/react`, `sonner`, `lucide-react`) alongside `zustand` and `react-virtuoso`. Never hand-roll UI primitives.
- **Keep the IPC seam strict.** Route Tauri commands and events through `frontend/src/api/`. React components never call Tauri directly.
- **Isolate OS specifics.** Keep OS paths, game detection, archive tools, SMAPI installation, symlinks and process launching in `src-tauri/src/platform.rs`. Keep domain logic testable without a running window.
