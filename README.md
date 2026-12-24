<p align="center">
  <img src="build/appicon.png" width="128" height="128" alt="Starpatch starfruit icon">
</p>

# Starpatch

Starpatch is a macOS mod manager for Stardew Valley. Keep one library of mods, choose which ones each profile uses, and launch vanilla or modded games from the same window.

- Import mod folders and ZIP, 7z, RAR or tar.gz archives by dragging them onto the window.
- Find missing dependencies and enable those already in your library.
- Detect Steam and GOG installations, choose a custom game folder, or install SMAPI from the System tab.
- Switch between English and Korean, choose a color scheme, a design (Soft 3D or Flat) and how much moves, and optionally launch from the menu bar.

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

Starpatch uses Wails 3, Go, React and TypeScript. Install Node.js 24 with npm, Go 1.26 or later, and Xcode 26 or later with its command line tools. Building the app icon also needs macOS 26 or later. Select the full Xcode installation in Xcode’s Locations settings.

| Command | Purpose |
| --- | --- |
| `make install` | Install the `wails3` command and the locked frontend and Go dependencies |
| `make dev` | Start Vite on port 1420 and open the app; Go changes restart it |
| `make test` | Run Go and frontend tests |
| `make lint` | Check formatting, `go vet` and TypeScript |
| `make bindings` | Generate the TypeScript functions for the Go methods |
| `make build` | Build the release executable, `bin/Starpatch` |
| `make app` | Build `bin/Starpatch.app` |
| `make dmg` | Build the app and `bin/Starpatch.dmg` |

The [starfruit SVG](build/appicon.icon/Assets/Starfruit.svg) recreates the supplied Stardew Valley sprite one square at a time. Open [appicon.icon](build/appicon.icon) in Apple Icon Composer to edit the Liquid Glass appearance. Stardew Valley and the original starfruit artwork are by ConcernedApe.

See the [architecture](docs/architecture.md) and [v1 specification](docs/specs/v1.md) for implementation details.

## Preview releases

[GitHub Actions](.github/workflows/desktop.yml) checks pull requests and pushes to `migration/wails-go`. Each macOS runner builds a DMG and SHA-256 file for its architecture. Workflow artifacts expire after 14 days.

Push the migration branch first. Tag a commit on that branch with `v<app version>-wails.<sequence>`, using a new positive sequence number for each preview. For example, for version 0.1.0 and sequence 1:

```sh
git push -u origin migration/wails-go
git tag -a v0.1.0-wails.1 migration/wails-go -m "Starpatch Wails preview 1"
git push origin v0.1.0-wails.1
```

After both builds pass, the release job verifies the downloads and creates a draft prerelease using the built-in GitHub token. Review the notes and assets under **Releases** before publishing.

The version number is in several files. Change it in `internal/app/service.go`; `make test` then names the others that have to follow.
