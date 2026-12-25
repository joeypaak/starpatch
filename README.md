<p align="center">
  <img src="build/appicon.png" width="128" height="128" alt="Starpatch starfruit icon">
</p>

# Starpatch

Starpatch is a mod manager for Stardew Valley on macOS and Windows. Keep one library of mods, choose which ones each profile uses, and launch vanilla or modded games from the same window.

- Import mod folders and ZIP, 7z, RAR or tar.gz archives by dragging them onto the window.
- Find missing dependencies and enable those already in your library.
- Detect Steam and GOG installations, choose a custom game folder, or install SMAPI from the System tab.
- Switch between English and Korean, choose a color scheme, a design (Soft 3D or Flat) and how much moves, and optionally launch from the menu bar or system tray.

Profiles share game saves and mod configuration files. Starpatch copies imports into its own library and builds a temporary set of links when you launch a modded profile. Your profiles, settings and library live in `~/Library/Application Support/Starpatch/` on macOS and `%LOCALAPPDATA%\Starpatch\` on Windows.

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

## Install on Windows

Starpatch needs a 64-bit version of Windows 10 or later.

1. Download `starpatch-windows-setup.exe` and its `.sha256` file from [Starpatch Releases](https://github.com/joeypaak/starpatch/releases).
2. In PowerShell, check the download. It should print `True`.

   ```powershell
   cd ~\Downloads
   (Get-FileHash starpatch-windows-setup.exe).Hash -eq (Get-Content starpatch-windows-setup.exe.sha256).Split()[0]
   ```

3. Open the installer. It installs for your account only, so it doesn't ask for an administrator.
4. Open **Starpatch** from the Start menu and check **System** for your game folder. SMAPI is required for modded profiles.

The installer isn't signed, so Windows may say that it protected your PC. If you trust the source and the check printed `True`, click **More info**, then **Run anyway**.

Windows 10 may not be able to open 7z and RAR archives. Unpack those with another program and import the folder.

Uninstalling Starpatch keeps your profiles, settings and library.

## Development

Starpatch uses Wails 3, Go, React and TypeScript. It needs Node.js 24 with npm and Go 1.26 or later.

**On macOS**, also install Xcode 26 or later with its command line tools. Building the app icon also needs macOS 26 or later. Select the full Xcode installation in Xcode’s Locations settings. Then run this:

```sh
go install github.com/wailsapp/wails/v3/cmd/wails3@v3.1.0
git clone https://github.com/joeypaak/starpatch
cd starpatch
wails3 dev
```

If the terminal can't find `wails3`, add `~/go/bin` to your `PATH`.

**On Windows**, all of this happens in WSL, a Linux that runs inside Windows. Only Starpatch itself opens in Windows.

1. Run `wsl --install` in PowerShell and restart the PC. Then open **Ubuntu** from the Start menu and choose a name and a password.
2. Run this in Ubuntu. NSIS builds the installer.

   ```sh
   sudo apt update && sudo apt install -y git nsis
   sudo snap install go --classic
   sudo snap install node --classic --channel=24
   # Ubuntu's own tools first. Otherwise it uses npm from Windows, if you have it.
   echo 'export PATH=/snap/bin:~/go/bin:$PATH' >> ~/.bashrc && source ~/.bashrc
   # Without CGO_ENABLED=0, this may ask for a C compiler and Linux's web view.
   CGO_ENABLED=0 go install github.com/wailsapp/wails/v3/cmd/wails3@v3.1.0
   git clone https://github.com/joeypaak/starpatch ~/starpatch
   cd ~/starpatch
   wails3 dev
   ```

Keep the folder in Ubuntu, not under `/mnt/c`: changes to files there aren't noticed, and everything is slower.

These commands are the same on a Mac and in WSL:

| Command | Purpose |
| --- | --- |
| `wails3 dev` | Open the app; changes to the code show up by themselves |
| `wails3 task test` | Run Go and frontend tests |
| `wails3 task lint` | Check formatting, `go vet` and TypeScript |
| `wails3 build` | Build the release executable, `bin/Starpatch` or `bin/Starpatch.exe` |
| `wails3 package` | Build `bin/Starpatch.app`, or the installer `bin/Starpatch-setup.exe` |
| `wails3 task darwin:package:dmg` | Build the app and `bin/Starpatch.dmg`, only on a Mac |
| `wails3 task common:generate:bindings` | Generate the TypeScript functions for the Go methods |

They install the frontend's packages when needed.

There is no Starpatch for Linux, so in WSL these commands build and test the Windows version. Tell Go the same when you use it directly: `GOOS=windows go test ./internal/mods`. In VS Code with the WSL extension, set `"go.toolsEnvVars": { "GOOS": "windows" }` in the **Remote [WSL]** settings.

A Mac with NSIS (`brew install makensis`) can also build the Windows installer: `wails3 package GOOS=windows`.

The [starfruit SVG](build/appicon.icon/Assets/Starfruit.svg) recreates the supplied Stardew Valley sprite one square at a time. Open [appicon.icon](build/appicon.icon) in Apple Icon Composer to edit the Liquid Glass appearance. Stardew Valley and the original starfruit artwork are by ConcernedApe.

See the [architecture](docs/architecture.md) and [v1 specification](docs/specs/v1.md) for implementation details.

## Releases

[GitHub Actions](.github/workflows/desktop.yml) checks pull requests and pushes to `main`. Each macOS runner builds a DMG for its architecture. One Windows runner builds the installer, and also installs, opens and uninstalls it. Another one follows the WSL steps above and opens the app with `wails3 dev`. Workflow artifacts expire after 14 days.

Tag a commit on `main` with `v<app version>` for a release, or `v<app version>-preview.<sequence>` using a new positive sequence number for a preview. For example, for version 1.0.0:

```sh
git tag -a v1.0.0 origin/main -m "Starpatch v1.0.0"
git push origin v1.0.0
```

After all builds pass, the release job verifies the downloads and creates a draft release (marked as a prerelease for `-preview.` tags) using the built-in GitHub token. Review the notes and assets under **Releases** before publishing.

The version number is in several files. Change it in `internal/app/service.go`; `wails3 task test` then names the others that have to follow.
