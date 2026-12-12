# starpatch ✦

Starpatch is a project for managing Stardew Valley mods.

For when “just one more mod” turns into a second farm chore.

## Tauri 2 preview on macOS

With Rust, Xcode Command Line Tools and Node installed, run `npm --prefix frontend ci` and then `make tauri-dev`. Run one desktop host at a time because both use Vite on port 5173.

The preview reads existing settings, profiles and mods from `~/Library/Application Support/Starpatch/`. You can switch profiles to inspect dependencies. Reloading restores the saved selection. Imports, edits, launch, SMAPI installation, native drops and menu integration still require the Python app (`make install`, then `make dev`).

Run `make tauri-test` for Rust tests and `make tauri-build` for the standalone release executable in `src-tauri/target/release/starpatch`. Packaging and signing are deferred.
