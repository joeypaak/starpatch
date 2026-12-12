# starpatch ✦

Starpatch is a project for managing Stardew Valley mods.

## Development on macOS

Install Rust with rustfmt and Clippy, Xcode Command Line Tools, Node.js and npm. From the repository root run `make install`, then `make dev`. The Tauri CLI starts Vite on port 1420 and builds the Rust desktop host.

- `make test` runs Rust and React tests.
- `make lint` checks Rust formatting, Clippy and TypeScript.
- `make build` builds the standalone release executable at `src-tauri/target/release/starpatch`. Packaging and signing are deferred.

Starpatch reads and writes the existing v1 files under `~/Library/Application Support/Starpatch/`. Close earlier versions before opening this one. See [architecture](docs/architecture.md) for the storage layout and [v1 behavior](docs/specs/v1.md) for import and launch details.

## GitHub Actions

[Desktop CI and delivery](.github/workflows/desktop.yml) runs on pull requests, pushes to `migration/tauri-rust`, and pushed tags matching `v*-tauri.*`. You can also run it manually from Actions once the workflow is on the default branch.

Each run installs locked dependencies, lints, tests and builds on Apple Silicon and Intel macOS runners. The Actions artifacts contain a ZIP of the standalone executable and a SHA-256 checksum for each architecture. They expire after 14 days.

### Prepare a Tauri prerelease

1. Commit the changes on `migration/tauri-rust` and push with `git push -u origin migration/tauri-rust`.
2. Use the Cargo version and a positive sequence number. For version `0.1.0`, run `git tag -a v0.1.0-tauri.1 migration/tauri-rust -m "Starpatch Tauri preview 1"` and `git push origin v0.1.0-tauri.1`. Increment the sequence for each preview.
3. After both architecture builds pass, review and publish the draft prerelease under GitHub Releases.

The release job uses the repository's built-in GitHub token with write access to contents. No personal access token is needed. The executables have no Developer ID signature or Apple notarization. To check an Apple Silicon download, put both files in one directory and run `shasum -a 256 -c starpatch-macos-arm64.zip.sha256`. Use `x86_64` for Intel.
