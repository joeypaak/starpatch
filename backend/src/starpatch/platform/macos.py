"""macOS platform adapter for paths, SMAPI, launching, archives, and native window/menu bar."""

from __future__ import annotations

import json
import os
import shutil
import stat
import struct
import subprocess
import sys
import tarfile
import tempfile
import threading
import urllib.request
import zipfile
from collections.abc import Callable
from pathlib import Path
from typing import Any

from starpatch import __version__
from starpatch.domain.models import AppStatus, ColorScheme, GameInstallSource, ThemeMode

GAME_BINARIES = ("StardewModdingAPI", "StardewValley-original", "StardewValley")
SMAPI_RELEASES_API = "https://api.github.com/repos/Pathoschild/SMAPI/releases/latest"
MODERN_MACOS_SDK_MAJOR = 26

_WINDOW_BACKGROUND_RGB: dict[ColorScheme, dict[str, tuple[int, int, int]]] = {
    "rosepine": {"light": (0xFA, 0xF4, 0xED), "dark": (0x19, 0x17, 0x24)},
    "everforest": {"light": (0xF4, 0xF0, 0xD9), "dark": (0x2D, 0x35, 0x3B)},
    "gruvbox": {"light": (0xF2, 0xE5, 0xBC), "dark": (0x28, 0x28, 0x28)},
}


def _detect_executable_sdk_major(executable: Path | None = None) -> int | None:
    """Read Mach-O LC_BUILD_VERSION SDK major version without spawning subprocesses."""
    target = (executable or Path(sys.executable)).resolve()
    try:
        with target.open("rb") as handle:
            header = handle.read(4096)
            if len(header) < 32:
                return None
            magic_be = struct.unpack_from(">I", header, 0)[0]
            offset = 0
            if magic_be in (0xCAFEBABE, 0xCAFEBABF):  # Universal fat binary
                nfat = struct.unpack_from(">I", header, 4)[0]
                if nfat <= 0:
                    return None
                offset = (
                    struct.unpack_from(">I", header, 16)[0]
                    if magic_be == 0xCAFEBABE
                    else struct.unpack_from(">Q", header, 16)[0]
                )
            handle.seek(offset)
            mach_header = handle.read(32)
            if len(mach_header) < 32:
                return None
            magic_le = struct.unpack_from("<I", mach_header, 0)[0]
            if magic_le != 0xFEEDFACF:  # 64-bit little-endian Mach-O
                return None
            ncmds = struct.unpack_from("<I", mach_header, 16)[0]
            sizeofcmds = struct.unpack_from("<I", mach_header, 20)[0]
            cmds = handle.read(sizeofcmds)
            pos = 0
            for _ in range(ncmds):
                if pos + 8 > len(cmds):
                    break
                cmd, cmdsize = struct.unpack_from("<II", cmds, pos)
                if cmdsize < 8 or pos + cmdsize > len(cmds):
                    break
                if cmd == 0x32 and pos + 20 <= len(cmds):  # LC_BUILD_VERSION
                    sdk = struct.unpack_from("<I", cmds, pos + 16)[0]
                    return (sdk >> 16) & 0xFFFF
                pos += cmdsize
    except OSError:
        return None
    return None


def _apply_macos_blended_titlebar(
    ns_window: Any,
    appkit: Any,
    *,
    use_custom_traffic_lights: bool = True,
) -> None:
    """Configure either frameless custom-traffic-light chrome or native unified AppKit chrome."""
    full_size_mask = getattr(
        appkit,
        "NSWindowStyleMaskFullSizeContentView",
        getattr(appkit, "NSFullSizeContentViewWindowMask", 1 << 15),
    )
    ns_window.setStyleMask_(ns_window.styleMask() | full_size_mask)
    ns_window.setTitlebarAppearsTransparent_(True)
    ns_window.setTitleVisibility_(getattr(appkit, "NSWindowTitleHidden", 1))
    ns_window.setMovableByWindowBackground_(False)
    ns_window.setBackgroundColor_(appkit.NSColor.windowBackgroundColor())

    if use_custom_traffic_lights:
        for btn_const in ("NSWindowCloseButton", "NSWindowMiniaturizeButton", "NSWindowZoomButton"):
            btn_type = getattr(appkit, btn_const, None)
            if btn_type is not None and ns_window.respondsToSelector_("standardWindowButton:"):
                btn = ns_window.standardWindowButton_(btn_type)
                if btn is not None:
                    btn.setHidden_(True)
    elif hasattr(appkit, "NSToolbar") and ns_window.respondsToSelector_("setToolbar:"):
        toolbar = appkit.NSToolbar.alloc().initWithIdentifier_("starpatch.titlebar")
        if toolbar.respondsToSelector_("setShowsBaselineSeparator:"):
            toolbar.setShowsBaselineSeparator_(False)
        ns_window.setToolbar_(toolbar)
        if ns_window.respondsToSelector_("setToolbarStyle:"):
            ns_window.setToolbarStyle_(getattr(appkit, "NSWindowToolbarStyleUnified", 3))

    if ns_window.respondsToSelector_("setTitlebarSeparatorStyle:"):
        ns_window.setTitlebarSeparatorStyle_(getattr(appkit, "NSTitlebarSeparatorStyleNone", 1))

    # Ensure titlebar container never draws an opaque background over the webview.
    content_view = ns_window.contentView()
    superview = content_view.superview() if content_view is not None else None
    subviews = superview.subviews() if superview is not None else None
    if subviews is not None:
        titlebar_container = subviews.lastObject()
        if titlebar_container is not None and titlebar_container.respondsToSelector_(
            "setBackgroundColor:"
        ):
            titlebar_container.setBackgroundColor_(appkit.NSColor.clearColor())


def _safe_extract_zip(archive_path: Path, dest_dir: Path) -> None:
    dest_resolved = dest_dir.resolve()
    with zipfile.ZipFile(archive_path) as zf:
        for member in zf.infolist():
            target = (dest_dir / member.filename).resolve()
            if dest_resolved != target and dest_resolved not in target.parents:
                raise ValueError(f"Unsafe archive entry path: {member.filename}")
        zf.extractall(dest_dir)


def _safe_extract_tar(archive_path: Path, dest_dir: Path) -> None:
    with tarfile.open(archive_path, mode="r:*") as tf:
        tf.extractall(dest_dir, filter="data")


def _extract_with_bsdtar(archive_path: Path, dest_dir: Path) -> None:
    bsdtar = shutil.which("bsdtar") or shutil.which("tar")
    if bsdtar is None:
        raise RuntimeError("macOS bsdtar utility not found to extract this archive.")

    # Inspect member paths first to reject path traversal.
    listing = subprocess.run(
        [bsdtar, "-tf", str(archive_path)],
        capture_output=True,
        text=True,
        check=False,
    )
    if listing.returncode != 0:
        msg = listing.stderr.strip() or "Unsupported or encrypted archive."
        raise RuntimeError(f"Cannot read archive ({archive_path.suffix}): {msg}")

    dest_resolved = dest_dir.resolve()
    for line in listing.stdout.splitlines():
        entry = line.strip()
        if not entry:
            continue
        target = (dest_dir / entry).resolve()
        if dest_resolved != target and dest_resolved not in target.parents:
            raise ValueError(f"Unsafe archive entry path: {entry}")

    extracted = subprocess.run(
        [bsdtar, "-xf", str(archive_path), "-C", str(dest_dir)],
        capture_output=True,
        text=True,
        check=False,
    )
    if extracted.returncode != 0:
        msg = extracted.stderr.strip() or "Extraction failed."
        if archive_path.suffix.lower() == ".rar":
            raise RuntimeError(
                f"Could not extract RAR archive ({msg}). Encrypted or solid RARs "
                "must be extracted manually before importing the folder."
            )
        raise RuntimeError(f"Could not extract archive: {msg}")


class _MacOSMenuBarController:
    """Lazy Cocoa NSStatusBar controller created only when toggled on."""

    def __init__(self) -> None:
        self._status_item: Any = None
        self._delegate: Any = None
        self._delegate_cls: Any = None
        self._callbacks: dict[str, Callable[[], None]] = {}

    def _ensure_delegate_class(self) -> Any:
        if self._delegate_cls is not None:
            return self._delegate_cls
        import Foundation
        import objc

        controller = self

        class StarpatchMenuBarDelegate(Foundation.NSObject):
            @objc.IBAction
            def openApp_(self, _sender: Any) -> None:
                cb = controller._callbacks.get("open")
                if cb:
                    cb()

            @objc.IBAction
            def launchActive_(self, _sender: Any) -> None:
                cb = controller._callbacks.get("launch")
                if cb:
                    cb()

            @objc.IBAction
            def quitApp_(self, _sender: Any) -> None:
                cb = controller._callbacks.get("quit")
                if cb:
                    cb()

        self._delegate_cls = StarpatchMenuBarDelegate
        return self._delegate_cls

    def sync(
        self,
        *,
        enabled: bool,
        active_profile_name: str,
        game_running: bool,
        on_open: Callable[[], None],
        on_launch: Callable[[], None],
        on_quit: Callable[[], None],
    ) -> None:
        self._callbacks = {"open": on_open, "launch": on_launch, "quit": on_quit}
        try:
            import AppKit
            from PyObjCTools import AppHelper
        except Exception:
            return

        def _apply() -> None:
            bar = AppKit.NSStatusBar.systemStatusBar()
            if not enabled:
                if self._status_item is not None:
                    bar.removeStatusItem_(self._status_item)
                    self._status_item = None
                return

            if self._status_item is None:
                self._status_item = bar.statusItemWithLength_(AppKit.NSVariableStatusItemLength)
                button = self._status_item.button()
                if button is not None:
                    button.setTitle_("✦")
                    button.setToolTip_("Starpatch")

            if self._delegate is None:
                delegate_cls = self._ensure_delegate_class()
                self._delegate = delegate_cls.alloc().init()

            menu = AppKit.NSMenu.alloc().init()
            menu.setAutoenablesItems_(False)

            open_item = AppKit.NSMenuItem.alloc().initWithTitle_action_keyEquivalent_(
                "Open Starpatch", "openApp:", ""
            )
            open_item.setTarget_(self._delegate)
            menu.addItem_(open_item)

            launch_title = (
                "Stardew Valley Running…" if game_running else f"Play {active_profile_name}"
            )
            launch_item = AppKit.NSMenuItem.alloc().initWithTitle_action_keyEquivalent_(
                launch_title, "launchActive:", ""
            )
            launch_item.setTarget_(self._delegate)
            launch_item.setEnabled_(not game_running)
            menu.addItem_(launch_item)

            menu.addItem_(AppKit.NSMenuItem.separatorItem())

            quit_item = AppKit.NSMenuItem.alloc().initWithTitle_action_keyEquivalent_(
                "Quit Starpatch", "quitApp:", "q"
            )
            quit_item.setTarget_(self._delegate)
            menu.addItem_(quit_item)

            self._status_item.setMenu_(menu)

        AppHelper.callAfter(_apply)


class MacOSPlatformAdapter:
    """macOS paths, Stardew Valley / SMAPI detection, launching, and AppKit chrome."""

    def __init__(
        self,
        *,
        home: Path | None = None,
        applications_dir: Path | None = None,
        use_custom_traffic_lights: bool | None = None,
    ) -> None:
        self._home = home if home is not None else Path.home()
        self._applications_dir = (
            applications_dir if applications_dir is not None else Path("/Applications")
        )
        self._use_custom_traffic_lights_override = use_custom_traffic_lights
        self._menu_bar = _MacOSMenuBarController()

    def uses_custom_traffic_lights(self) -> bool:
        """Use custom traffic lights only when running under a pre-macOS-26 SDK runtime."""
        if self._use_custom_traffic_lights_override is not None:
            return self._use_custom_traffic_lights_override
        if os.environ.get("STARPATCH_NATIVE_TRAFFIC_LIGHTS") == "1":
            return False
        sdk_major = _detect_executable_sdk_major()
        return sdk_major is None or sdk_major < MODERN_MACOS_SDK_MAJOR

    def app_data_dir(self) -> Path:
        return self._home / "Library" / "Application Support" / "Starpatch"

    def library_dir(self) -> Path:
        return self.app_data_dir() / "library"

    def staging_dir(self) -> Path:
        return self.app_data_dir() / "staging"

    def smapi_log_path(self) -> Path:
        return self._home / ".config" / "StardewValley" / "ErrorLogs" / "SMAPI-latest.txt"

    def steam_game_dir(self) -> Path:
        return (
            self._home
            / "Library"
            / "Application Support"
            / "Steam"
            / "steamapps"
            / "common"
            / "Stardew Valley"
            / "Contents"
            / "MacOS"
        )

    def gog_game_dir(self) -> Path:
        return self._applications_dir / "Stardew Valley.app" / "Contents" / "MacOS"

    def default_mods_dir(self, game_dir: Path | None) -> Path | None:
        if game_dir is None:
            return None
        candidate = game_dir / "Mods"
        return candidate if candidate.is_dir() else None

    def configure_native_window(self, window: Any) -> None:
        """Configure the NSWindow safely on the Cocoa main thread."""
        ns_window = getattr(window, "native", None)
        if ns_window is None:
            return
        import AppKit

        use_custom = self.uses_custom_traffic_lights()
        if threading.current_thread() is threading.main_thread():
            _apply_macos_blended_titlebar(ns_window, AppKit, use_custom_traffic_lights=use_custom)
        else:
            from PyObjCTools import AppHelper

            AppHelper.callAfter(
                _apply_macos_blended_titlebar,
                ns_window,
                AppKit,
                use_custom_traffic_lights=use_custom,
            )

    def set_window_appearance(
        self, window: Any, theme: ThemeMode, color_scheme: ColorScheme = "rosepine"
    ) -> None:
        """Sync NSWindow appearance (traffic lights & native dialogs) with user theme."""
        ns_window = getattr(window, "native", None)
        if ns_window is None:
            return
        try:
            import AppKit
            from PyObjCTools import AppHelper
        except Exception:
            return

        palette = _WINDOW_BACKGROUND_RGB.get(color_scheme, _WINDOW_BACKGROUND_RGB["rosepine"])

        def _apply() -> None:
            if theme == "light":
                appearance = AppKit.NSAppearance.appearanceNamed_(AppKit.NSAppearanceNameAqua)
                r, g, b = palette["light"]
                bg = AppKit.NSColor.colorWithSRGBRed_green_blue_alpha_(
                    r / 255.0, g / 255.0, b / 255.0, 1.0
                )
            elif theme == "dark":
                appearance = AppKit.NSAppearance.appearanceNamed_(AppKit.NSAppearanceNameDarkAqua)
                r, g, b = palette["dark"]
                bg = AppKit.NSColor.colorWithSRGBRed_green_blue_alpha_(
                    r / 255.0, g / 255.0, b / 255.0, 1.0
                )
            else:
                appearance = None
                bg = AppKit.NSColor.windowBackgroundColor()
            ns_window.setAppearance_(appearance)
            ns_window.setBackgroundColor_(bg)

        AppHelper.callAfter(_apply)

    def zoom_window(self, window: Any) -> None:
        """Toggle native macOS window zoom (double-click titlebar / Option+click green)."""
        ns_window = getattr(window, "native", None)
        if ns_window is None:
            return
        try:
            from PyObjCTools import AppHelper
        except Exception:
            return
        AppHelper.callAfter(ns_window.zoom_, None)

    def set_menu_bar_state(
        self,
        *,
        enabled: bool,
        active_profile_name: str,
        game_running: bool,
        on_open: Callable[[], None],
        on_launch: Callable[[], None],
        on_quit: Callable[[], None],
    ) -> None:
        self._menu_bar.sync(
            enabled=enabled,
            active_profile_name=active_profile_name,
            game_running=game_running,
            on_open=on_open,
            on_launch=on_launch,
            on_quit=on_quit,
        )

    def extract_archive(self, archive_path: Path, dest_dir: Path) -> None:
        lower = archive_path.name.lower()
        if lower.endswith(".zip"):
            _safe_extract_zip(archive_path, dest_dir)
        elif lower.endswith(".tar.gz") or lower.endswith(".tgz"):
            _safe_extract_tar(archive_path, dest_dir)
        elif lower.endswith(".7z") or lower.endswith(".rar"):
            _extract_with_bsdtar(archive_path, dest_dir)
        else:
            raise ValueError(f"Unsupported archive format: {archive_path.name}")

    def reveal_path(self, path: Path, *, open_file: bool = False) -> None:
        if not path.exists():
            if not open_file:
                path.mkdir(parents=True, exist_ok=True)
            else:
                raise FileNotFoundError(f"File does not exist yet: {path}")
        subprocess.Popen(["open", str(path)])

    def launch_game(
        self,
        executable: Path,
        args: list[str],
        *,
        cwd: Path,
        on_exit: Callable[[int], None],
    ) -> int:
        proc = subprocess.Popen(
            [str(executable), *args],
            cwd=str(cwd),
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )

        def _watch() -> None:
            code = proc.wait()
            on_exit(code)

        watcher = threading.Thread(target=_watch, daemon=True)
        watcher.start()
        return proc.pid

    def install_smapi(
        self,
        game_dir: Path,
        on_progress: Callable[[str, int | None], None],
    ) -> str:
        """Download latest SMAPI GitHub release and run headless macOS installer."""
        on_progress("Checking latest SMAPI release on GitHub…", 5)
        req = urllib.request.Request(
            SMAPI_RELEASES_API,
            headers={
                "User-Agent": f"starpatch/{__version__}",
                "Accept": "application/vnd.github+json",
            },
        )
        with urllib.request.urlopen(req, timeout=30) as resp:
            release = json.loads(resp.read().decode("utf-8"))

        tag = str(release.get("tag_name") or "latest")
        assets = release.get("assets") or []
        installer_asset = next(
            (
                a
                for a in assets
                if str(a.get("name", "")).lower().endswith(".zip")
                and "installer" in str(a.get("name", "")).lower()
            ),
            None,
        )
        if installer_asset is None:
            raise RuntimeError("Could not find a SMAPI installer zip in the latest GitHub release.")

        download_url = str(installer_asset["browser_download_url"])
        total_bytes = int(installer_asset.get("size") or 0)

        with tempfile.TemporaryDirectory(prefix="starpatch-smapi-") as tmp:
            tmp_path = Path(tmp)
            zip_path = tmp_path / "smapi-installer.zip"

            on_progress(f"Downloading SMAPI {tag}…", 15)
            dl_req = urllib.request.Request(
                download_url, headers={"User-Agent": f"starpatch/{__version__}"}
            )
            downloaded = 0
            with urllib.request.urlopen(dl_req, timeout=120) as dl_resp, zip_path.open("wb") as out:
                while True:
                    chunk = dl_resp.read(65536)
                    if not chunk:
                        break
                    out.write(chunk)
                    downloaded += len(chunk)
                    if total_bytes > 0:
                        pct = 15 + int((downloaded / total_bytes) * 55)
                        on_progress(f"Downloading SMAPI {tag}…", min(pct, 70))

            on_progress("Extracting SMAPI installer…", 75)
            extract_dir = tmp_path / "extracted"
            extract_dir.mkdir()
            _safe_extract_zip(zip_path, extract_dir)

            installer_bin = next(extract_dir.rglob("internal/macOS/SMAPI.Installer"), None)
            if installer_bin is None:
                raise RuntimeError("SMAPI macOS installer binary not found inside release archive.")

            mode = installer_bin.stat().st_mode
            os.chmod(installer_bin, mode | stat.S_IXUSR | stat.S_IXGRP | stat.S_IXOTH)

            on_progress("Running SMAPI installer…", 85)
            run = subprocess.run(
                [
                    str(installer_bin),
                    "--install",
                    "--no-prompt",
                    "--game-path",
                    str(game_dir),
                ],
                cwd=str(installer_bin.parent),
                capture_output=True,
                text=True,
                check=False,
            )
            if run.returncode != 0:
                detail = (run.stderr or run.stdout or "").strip()
                raise RuntimeError(f"SMAPI installer exited with code {run.returncode}: {detail}")

        on_progress(f"SMAPI {tag} installed", 100)
        return tag

    def _resolve_macos_dir(self, candidate: Path) -> Path | None:
        """Accept either Contents/MacOS directly or an enclosing .app / game folder."""
        candidates = (
            candidate,
            candidate / "Contents" / "MacOS",
            candidate / "Stardew Valley.app" / "Contents" / "MacOS",
        )
        for path in candidates:
            if path.is_dir() and any((path / name).exists() for name in GAME_BINARIES):
                return path
        return None

    def detect_game_dir(
        self, override: Path | None = None
    ) -> tuple[Path | None, GameInstallSource]:
        if override is not None:
            resolved = self._resolve_macos_dir(override)
            if resolved is not None:
                return resolved, "custom"

        steam = self._resolve_macos_dir(self.steam_game_dir())
        if steam is not None:
            return steam, "steam"

        gog = self._resolve_macos_dir(self.gog_game_dir())
        if gog is not None:
            return gog, "gog"

        return None, "none"

    def detect_status(self, game_dir_override: Path | None = None) -> AppStatus:
        game_dir, source = self.detect_game_dir(override=game_dir_override)

        smapi_path: Path | None = None
        vanilla_executable: Path | None = None

        if game_dir is not None:
            candidate_smapi = game_dir / "StardewModdingAPI"
            if candidate_smapi.exists():
                smapi_path = candidate_smapi

            original_vanilla = game_dir / "StardewValley-original"
            default_bin = game_dir / "StardewValley"
            if smapi_path is not None and original_vanilla.exists():
                vanilla_executable = original_vanilla
            elif default_bin.exists():
                vanilla_executable = default_bin

        return AppStatus(
            app_version=__version__,
            platform="macos",
            app_data_dir=str(self.app_data_dir()),
            library_dir=str(self.library_dir()),
            staging_dir=str(self.staging_dir()),
            game_found=game_dir is not None,
            game_dir=str(game_dir) if game_dir is not None else None,
            game_source=source,
            smapi_installed=smapi_path is not None,
            smapi_path=str(smapi_path) if smapi_path is not None else None,
            vanilla_executable=str(vanilla_executable) if vanilla_executable is not None else None,
            smapi_log_path=str(self.smapi_log_path()),
            use_custom_traffic_lights=self.uses_custom_traffic_lights(),
        )
