# starpatch ✦

Starpatch is a project for managing Stardew Valley mods.

For when “just one more mod” turns into a second farm chore.

## Development on macOS

Install Rust with rustfmt and Clippy, Xcode Command Line Tools, Node.js and npm. From the repository root run `make install`, then `make dev`. The Tauri CLI starts Vite on port 1420 and builds the Rust desktop host.

- `make test` runs Rust and React tests.
- `make lint` checks Rust formatting, Clippy and TypeScript.
- `make build` builds the standalone release executable at `src-tauri/target/release/starpatch`. Packaging and signing are deferred.

Starpatch reads and writes the existing v1 files under `~/Library/Application Support/Starpatch/`. Close earlier versions before opening this one. See [architecture](docs/architecture.md) for the storage layout and [v1 behavior](docs/specs/v1.md) for import and launch details.
