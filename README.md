<p align="center">
  <img src="src-tauri/icons/icon.png" width="128" height="128" alt="Starpatch starfruit icon">
</p>

# Starpatch

Starpatch is a macOS mod manager for Stardew Valley. Keep one library of mods, choose which ones each profile uses, and launch vanilla or modded games from the same window.

- Import mod folders and ZIP, 7z, RAR or tar.gz archives by dragging them onto the window.
- Find missing dependencies and enable those already in your library.
- Detect Steam and GOG installations, choose a custom game folder, or install SMAPI from the System tab.
- Switch between English and Korean, choose a color scheme, and optionally launch from the menu bar.

Profiles share game saves and mod configuration files. Starpatch copies imports into its own library and builds a temporary set of links when you launch a modded profile. Your profiles, settings and library live in `~/Library/Application Support/Starpatch/`.

## Install on macOS

1. Open **Apple menu → About This Mac**. If you see an Apple M-series chip, choose `starpatch-macos-arm64.dmg`. For an Intel processor, choose `starpatch-macos-x86_64.dmg`.
2. Download the matching DMG and its `.sha256` file from [Starpatch Releases](https://github.com/joeypaak/starpatch/releases). For preview builds, look for a release marked **Pre-release**.
3. In Terminal, check the download. For Intel, replace `arm64` with `x86_64` in the command below.

   ```sh
   cd ~/Downloads
   shasum -a 256 -c starpatch-macos-arm64.dmg.sha256
   ```

4. When the check prints `OK`, open the DMG, drag **Starpatch** into **Applications**, and eject the disk image.
5. Open **Starpatch** from Applications. On the first launch, check **System** for your game folder. SMAPI is required for modded profiles.

### If macOS blocks the first launch

Preview builds use an ad-hoc signature. They lack an Apple Developer ID signature and Apple notarization, so macOS may say it cannot verify the developer. Only proceed if you trust the source and the checksum matches.

1. Try opening Starpatch from Applications and dismiss the warning.
2. Open **System Settings → Privacy & Security**. Scroll to **Security** and find the message about Starpatch.
3. Click **Open Anyway**, authenticate if prompted, then confirm **Open**. macOS saves this exception for the app.

If the button is missing, try opening the app again and return to Privacy & Security. If macOS reports malware or a damaged app, stop and check the download. See [Apple’s guide to opening apps safely](https://support.apple.com/en-us/102445).

## Development

Starpatch uses Tauri 2, Rust, React and TypeScript. Install Node.js 24 with npm, stable Rust with rustfmt and Clippy, and Xcode 26 or later with its command line tools. Select the full Xcode installation in Xcode’s Locations settings.

| Command | Purpose |
| --- | --- |
| `make install` | Install locked frontend and Rust dependencies |
| `make dev` | Start Vite on port 1420 and open the Tauri window |
| `make test` | Run Rust and frontend tests |
| `make lint` | Check formatting, Clippy and TypeScript |
| `make build` | Build the standalone release executable |
| `make dmg` | Build the app and disk image under `src-tauri/target/release/bundle/` |

The [starfruit SVG](src-tauri/icons/Starpatch.icon/Assets/Starfruit.svg) recreates the supplied Stardew Valley sprite one square at a time. Open [Starpatch.icon](src-tauri/icons/Starpatch.icon) in Apple Icon Composer to edit the Liquid Glass appearance. Stardew Valley and the original starfruit artwork are by ConcernedApe.

See the [architecture](docs/architecture.md) and [v1 specification](docs/specs/v1.md) for implementation details.

## Preview releases

[GitHub Actions](.github/workflows/desktop.yml) checks pull requests and pushes to `migration/tauri-rust`. Each macOS runner builds a DMG and SHA-256 file for its architecture. Workflow artifacts expire after 14 days.

Push the migration branch first. Tag a commit on that branch with `v<Cargo version>-tauri.<sequence>`, using a new positive sequence number for each preview. For example, for version 0.1.0 and sequence 5:

```sh
git push -u origin migration/tauri-rust
git tag -a v0.1.0-tauri.5 migration/tauri-rust -m "Starpatch Tauri preview 5"
git push origin v0.1.0-tauri.5
```

After both builds pass, the release job verifies the downloads and creates a draft prerelease using the built-in GitHub token. Review the notes and assets under **Releases** before publishing.
