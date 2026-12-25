# AGENTS.md

`starpatch` — minimal Stardew Valley mod manager (`Wails 3` + React/TypeScript + Go, for macOS and Windows). See `README.md`.

## Commands

On Windows, work in WSL: `wails3` there builds, tests and opens the Windows app. Put `GOOS=windows` before `go` commands.

- **Dev (Vite HMR + app window):** `wails3 dev`
- **All tests:** `wails3 task test`
- **Lint & typecheck:** `wails3 task lint`
- **Production desktop build:** `wails3 build`
- **macOS app and disk image:** `wails3 task darwin:package:dmg`
- **Windows installer, also on a Mac:** `wails3 package GOOS=windows`
- **Check that Windows code compiles, on a Mac:** `GOOS=windows CGO_ENABLED=0 go vet ./...`
- **Single backend test:** `go test ./internal/<package> -run <name>`
- **TypeScript bindings, after changing a Go method:** `wails3 task common:generate:bindings`
- **Single frontend test:** `npm --prefix frontend test -- <file>`

## Docs

Read on demand—only load files relevant to the current task:

- `docs/decisions.md` — Why architectural, IPC, storage, and UI library choices were made (read before changing stack, structure, or conventions).
- `docs/architecture.md` — Go packages, Wails bindings, data layout, and macOS, Windows and SMAPI mechanics.
- `docs/specs/v1.md` — v1 functional behavior, contracts, edge cases, and non-goals.

Add temporary multi-session plans in `docs/plans/<task>.md` only when needed, and delete once shipped.

## Rules

- **Keep this file minimal (<100 lines).** Map, not manual—move details to `docs/`.
- **Keep docs in sync with code.** Update affected docs in the same change as code, and log non-obvious architectural choices in `docs/decisions.md`.
- **Use `shadcn/ui` (Base UI `base-nova`) + `@pick-ui-library` for frontend UI.** Add primitives via `npx shadcn@latest add <component> --cwd frontend` into `frontend/src/components/ui/` (backed by `@base-ui/react`, `sonner`, `lucide-react`) alongside `zustand` and `react-virtuoso`. Never hand-roll UI primitives.
- **Reuse before you style.** Look for a shared part in `frontend/src/components/` first. Colors, shadows and movement of controls belong in `index.css`, `styles/design.css` and `styles/motion.css`, not in components (see `docs/architecture.md`).
- **Keep the IPC seam strict.** Route calls to Go and events through `frontend/src/api/`. React components never import `frontend/bindings` or `@wailsio/runtime`.
- **Isolate OS specifics.** Keep OS paths, game detection, archive tools, SMAPI installation, links and process launching in `internal/platform`, and windows, menus and dialogs in `internal/desktop`. What differs between systems goes into `system_darwin.go` and `system_windows.go` there, with the same functions in both; words that differ go into `frontend/src/i18n.ts`. Keep domain logic testable without a running window.
- **Write Go for a reader who is learning it.** Prefer the standard library, plain names and short comments that say why; mark language explanations with `Go note:`.
