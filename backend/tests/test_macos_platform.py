"""Unit tests for macOS Stardew Valley detection and native titlebar setup."""

from __future__ import annotations

from pathlib import Path
from types import SimpleNamespace

from starpatch.platform.macos import MacOSPlatformAdapter, _apply_macos_blended_titlebar


def test_detect_status_when_game_missing(tmp_path: Path) -> None:
    adapter = MacOSPlatformAdapter(home=tmp_path, applications_dir=tmp_path / "Applications")
    status = adapter.detect_status()

    assert status.platform == "macos"
    assert status.game_found is False
    assert status.game_dir is None
    assert status.game_source == "none"
    assert status.smapi_installed is False
    assert status.smapi_path is None
    assert status.vanilla_executable is None
    assert status.app_data_dir == str(tmp_path / "Library" / "Application Support" / "Starpatch")


def test_detect_status_steam_vanilla_only(tmp_path: Path) -> None:
    adapter = MacOSPlatformAdapter(home=tmp_path, applications_dir=tmp_path / "Applications")
    steam_dir = adapter.steam_game_dir()
    steam_dir.mkdir(parents=True)
    (steam_dir / "StardewValley").touch()

    status = adapter.detect_status()

    assert status.game_found is True
    assert status.game_dir == str(steam_dir)
    assert status.game_source == "steam"
    assert status.smapi_installed is False
    assert status.smapi_path is None
    assert status.vanilla_executable == str(steam_dir / "StardewValley")


def test_detect_status_steam_with_smapi_uses_original_for_vanilla(tmp_path: Path) -> None:
    adapter = MacOSPlatformAdapter(home=tmp_path, applications_dir=tmp_path / "Applications")
    steam_dir = adapter.steam_game_dir()
    steam_dir.mkdir(parents=True)
    (steam_dir / "StardewValley").touch()
    (steam_dir / "StardewValley-original").touch()
    (steam_dir / "StardewModdingAPI").touch()

    status = adapter.detect_status()

    assert status.game_found is True
    assert status.game_source == "steam"
    assert status.smapi_installed is True
    assert status.smapi_path == str(steam_dir / "StardewModdingAPI")
    assert status.vanilla_executable == str(steam_dir / "StardewValley-original")


def test_detect_status_gog_fallback_and_custom_override(tmp_path: Path) -> None:
    apps_dir = tmp_path / "Applications"
    adapter = MacOSPlatformAdapter(home=tmp_path, applications_dir=apps_dir)
    gog_dir = adapter.gog_game_dir()
    gog_dir.mkdir(parents=True)
    (gog_dir / "StardewValley").touch()

    gog_status = adapter.detect_status()
    assert gog_status.game_source == "gog"
    assert gog_status.game_dir == str(gog_dir)

    custom_bundle = tmp_path / "Custom" / "Stardew Valley.app"
    custom_macos = custom_bundle / "Contents" / "MacOS"
    custom_macos.mkdir(parents=True)
    (custom_macos / "StardewValley").touch()

    custom_status = adapter.detect_status(game_dir_override=custom_bundle)
    assert custom_status.game_source == "custom"
    assert custom_status.game_dir == str(custom_macos)


def test_apply_macos_blended_titlebar_supports_custom_and_native_modes() -> None:
    class _FakeTitlebarContainer:
        def __init__(self) -> None:
            self.background_color: object = None

        def respondsToSelector_(self, selector: str) -> bool:
            return selector == "setBackgroundColor:"

        def setBackgroundColor_(self, color: object) -> None:
            self.background_color = color

    class _FakeWindowButton:
        def __init__(self) -> None:
            self.hidden = False

        def setHidden_(self, hidden: bool) -> None:
            self.hidden = hidden

    class _FakeToolbar:
        def __init__(self) -> None:
            self.identifier: str | None = None
            self.baseline_separator: bool | None = None

        def initWithIdentifier_(self, identifier: str) -> _FakeToolbar:
            self.identifier = identifier
            return self

        def respondsToSelector_(self, selector: str) -> bool:
            return selector == "setShowsBaselineSeparator:"

        def setShowsBaselineSeparator_(self, shows: bool) -> None:
            self.baseline_separator = shows

    class _FakeNSWindow:
        def __init__(self) -> None:
            self._style_mask = 0b1111
            self.titlebar_transparent = False
            self.title_visibility: int | None = None
            self.movable_by_bg = True
            self.background_color: object = None
            self.separator_style: int | None = None
            self.toolbar: _FakeToolbar | None = None
            self.toolbar_style: int | None = None
            self.buttons = {0: _FakeWindowButton(), 1: _FakeWindowButton(), 2: _FakeWindowButton()}
            self.titlebar_container = _FakeTitlebarContainer()

        def styleMask(self) -> int:
            return self._style_mask

        def setStyleMask_(self, mask: int) -> None:
            self._style_mask = mask

        def setTitlebarAppearsTransparent_(self, transparent: bool) -> None:
            self.titlebar_transparent = transparent

        def setTitleVisibility_(self, visibility: int) -> None:
            self.title_visibility = visibility

        def setMovableByWindowBackground_(self, movable: bool) -> None:
            self.movable_by_bg = movable

        def setBackgroundColor_(self, color: object) -> None:
            self.background_color = color

        def respondsToSelector_(self, selector: str) -> bool:
            return selector in {
                "setTitlebarSeparatorStyle:",
                "standardWindowButton:",
                "setToolbar:",
                "setToolbarStyle:",
            }

        def standardWindowButton_(self, btn_type: int) -> _FakeWindowButton:
            return self.buttons[btn_type]

        def setToolbar_(self, toolbar: _FakeToolbar) -> None:
            self.toolbar = toolbar

        def setToolbarStyle_(self, style: int) -> None:
            self.toolbar_style = style

        def setTitlebarSeparatorStyle_(self, style: int) -> None:
            self.separator_style = style

        def contentView(self) -> object:
            container = self.titlebar_container
            subviews = SimpleNamespace(lastObject=lambda: container)
            superview = SimpleNamespace(subviews=lambda: subviews)
            return SimpleNamespace(superview=lambda: superview)

    fake_appkit = SimpleNamespace(
        NSWindowStyleMaskFullSizeContentView=1 << 15,
        NSWindowTitleHidden=1,
        NSTitlebarSeparatorStyleNone=1,
        NSWindowToolbarStyleUnified=3,
        NSWindowCloseButton=0,
        NSWindowMiniaturizeButton=1,
        NSWindowZoomButton=2,
        NSToolbar=SimpleNamespace(alloc=lambda: _FakeToolbar()),
        NSColor=SimpleNamespace(
            clearColor=lambda: "CLEAR",
            windowBackgroundColor=lambda: "WINDOW_BG",
        ),
    )

    # Custom traffic-lights mode (legacy SDK Python dev)
    custom_win = _FakeNSWindow()
    _apply_macos_blended_titlebar(custom_win, fake_appkit, use_custom_traffic_lights=True)
    assert custom_win._style_mask & (1 << 15)
    assert custom_win.titlebar_transparent is True
    assert custom_win.toolbar is None
    assert all(b.hidden for b in custom_win.buttons.values())
    assert custom_win.titlebar_container.background_color == "CLEAR"

    # Native AppKit mode (compiled against macOS 26+ SDK / Tauri)
    native_win = _FakeNSWindow()
    _apply_macos_blended_titlebar(native_win, fake_appkit, use_custom_traffic_lights=False)
    assert native_win._style_mask & (1 << 15)
    assert native_win.titlebar_transparent is True
    assert native_win.toolbar is not None
    assert native_win.toolbar.baseline_separator is False
    assert native_win.toolbar_style == 3
    assert all(not b.hidden for b in native_win.buttons.values())
    assert native_win.titlebar_container.background_color == "CLEAR"
