"""Unit tests for the pywebview ApiBridge command envelope and core actions."""

from __future__ import annotations

from collections.abc import Callable
from pathlib import Path

from starpatch.bridge import ApiBridge, EventEmitter
from starpatch.domain.models import AppStatus, ColorScheme, ThemeMode
from starpatch.platform.macos import MacOSPlatformAdapter


class _FailingPlatform:
    def __init__(self, tmp_path: Path) -> None:
        self._root = tmp_path

    def app_data_dir(self) -> Path:
        return self._root / "data"

    def library_dir(self) -> Path:
        return self._root / "data" / "library"

    def staging_dir(self) -> Path:
        return self._root / "data" / "staging"

    def smapi_log_path(self) -> Path:
        return self._root / "log.txt"

    def detect_status(self, game_dir_override: Path | None = None) -> AppStatus:
        raise RuntimeError("disk offline")

    def default_mods_dir(self, game_dir: Path | None) -> Path | None:
        return None

    def configure_native_window(self, window: object) -> None:
        return None

    def uses_custom_traffic_lights(self) -> bool:
        return False

    def set_window_appearance(
        self, window: object, theme: ThemeMode, color_scheme: ColorScheme = "rosepine"
    ) -> None:
        return None

    def zoom_window(self, window: object) -> None:
        return None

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
        return None

    def extract_archive(self, archive_path: Path, dest_dir: Path) -> None:
        return None

    def reveal_path(self, path: Path, *, open_file: bool = False) -> None:
        return None

    def launch_game(
        self,
        executable: Path,
        args: list[str],
        *,
        cwd: Path,
        on_exit: Callable[[int], None],
    ) -> int:
        return 1234

    def install_smapi(self, game_dir: Path, on_progress: Callable[[str, int | None], None]) -> str:
        return "4.0.0"


class _FakeWindow:
    def __init__(self) -> None:
        self.scripts: list[str] = []

    def evaluate_js(self, script: str) -> None:
        self.scripts.append(script)


def test_get_app_status_returns_ok_envelope(tmp_path: Path) -> None:
    adapter = MacOSPlatformAdapter(home=tmp_path, applications_dir=tmp_path / "Applications")
    bridge = ApiBridge(platform=adapter)

    result = bridge.get_app_status()

    assert result["ok"] is True
    assert result["data"]["platform"] == "macos"
    assert result["data"]["game_found"] is False


def test_get_app_state_and_settings_update(tmp_path: Path) -> None:
    adapter = MacOSPlatformAdapter(home=tmp_path, applications_dir=tmp_path / "Applications")
    bridge = ApiBridge(platform=adapter)

    initial = bridge.get_app_state()
    assert initial["ok"] is True
    assert initial["data"]["settings"]["theme"] == "system"
    assert initial["data"]["settings"]["color_scheme"] == "rosepine"
    assert initial["data"]["profiles"][0]["id"] == "vanilla"

    updated = bridge.update_settings({"theme": "dark", "color_scheme": "gruvbox", "language": "ko"})
    assert updated["ok"] is True
    assert updated["data"]["settings"]["theme"] == "dark"
    assert updated["data"]["settings"]["color_scheme"] == "gruvbox"
    assert updated["data"]["settings"]["language"] == "ko"

    created = bridge.create_profile("Expanded", "🌾")
    assert created["ok"] is True
    expanded = next(p for p in created["data"]["profiles"] if p["name"] == "Expanded")
    assert expanded["emoji"] == "🌾"

    emoji_updated = bridge.set_profile_emoji("vanilla", "⭐")
    assert emoji_updated["ok"] is True
    vanilla = next(p for p in emoji_updated["data"]["profiles"] if p["id"] == "vanilla")
    assert vanilla["emoji"] == "⭐"


def test_get_app_status_returns_error_envelope_on_failure(tmp_path: Path) -> None:
    bridge = ApiBridge(platform=_FailingPlatform(tmp_path))

    result = bridge.get_app_status()

    assert result == {
        "ok": False,
        "error": {"code": "STATUS_DETECTION_FAILED", "message": "disk offline"},
    }


def test_reorder_profiles_persists_order_and_returns_current_state(tmp_path: Path) -> None:
    adapter = MacOSPlatformAdapter(home=tmp_path, applications_dir=tmp_path / "Applications")
    bridge = ApiBridge(platform=adapter)
    before = bridge.get_app_state()["data"]
    order = [p["id"] for p in reversed(before["profiles"])]

    reordered = bridge.reorder_profiles(order)

    assert reordered["ok"] is True
    assert [p["id"] for p in reordered["data"]["profiles"]] == order
    assert reordered["data"]["active_profile_id"] == before["active_profile_id"]
    restarted = ApiBridge(platform=adapter).get_app_state()
    assert [p["id"] for p in restarted["data"]["profiles"]] == order
    invalid = bridge.reorder_profiles([order[0], order[0]])
    assert invalid["ok"] is False
    assert invalid["error"]["code"] == "PROFILE_ERROR"
    assert [p["id"] for p in bridge.get_app_state()["data"]["profiles"]] == order


def test_event_emitter_dispatches_custom_event() -> None:
    emitter = EventEmitter()
    window = _FakeWindow()
    emitter.attach(window)

    emitter.emit("smapi_install_progress", {"percent": 42})

    assert len(window.scripts) == 1
    assert "starpatch:event" in window.scripts[0]
    assert '"percent": 42' in window.scripts[0]


def test_open_and_reuse_about_window(tmp_path: Path) -> None:
    class _FakeAboutWindow:
        def __init__(self) -> None:
            self.shown_count = 0
            self.destroyed = False

        def show(self) -> None:
            self.shown_count += 1

        def destroy(self) -> None:
            self.destroyed = True

        def evaluate_js(self, script: str) -> None:
            return None

    created: list[_FakeAboutWindow] = []

    def _factory() -> _FakeAboutWindow:
        win = _FakeAboutWindow()
        created.append(win)
        return win

    adapter = MacOSPlatformAdapter(home=tmp_path, applications_dir=tmp_path / "Applications")
    bridge = ApiBridge(platform=adapter, about_window_factory=_factory)

    first = bridge.open_about_window()
    assert first == {"ok": True, "data": {"opened": True, "reused": False}}
    assert len(created) == 1
    assert created[0].shown_count == 1

    second = bridge.open_about_window()
    assert second == {"ok": True, "data": {"opened": True, "reused": True}}
    assert len(created) == 1
    assert created[0].shown_count == 2

    closed = bridge.close_about_window()
    assert closed == {"ok": True, "data": {"closed": True}}
    assert created[0].destroyed is True
