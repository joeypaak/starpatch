"""OS-specific platform adapters."""

from __future__ import annotations

import sys
from collections.abc import Callable
from pathlib import Path
from typing import Any, Protocol

from starpatch.domain.models import AppStatus, ColorScheme, ThemeMode
from starpatch.platform.macos import MacOSPlatformAdapter


class PlatformAdapter(Protocol):
    """Isolated OS boundary so Windows/Linux and Rust porting stay narrow."""

    def app_data_dir(self) -> Path: ...

    def library_dir(self) -> Path: ...

    def staging_dir(self) -> Path: ...

    def smapi_log_path(self) -> Path: ...

    def detect_status(self, game_dir_override: Path | None = None) -> AppStatus: ...

    def default_mods_dir(self, game_dir: Path | None) -> Path | None: ...

    def configure_native_window(self, window: Any) -> None: ...

    def uses_custom_traffic_lights(self) -> bool: ...

    def set_window_appearance(
        self, window: Any, theme: ThemeMode, color_scheme: ColorScheme = "rosepine"
    ) -> None: ...

    def zoom_window(self, window: Any) -> None: ...

    def set_menu_bar_state(
        self,
        *,
        enabled: bool,
        active_profile_name: str,
        game_running: bool,
        on_open: Callable[[], None],
        on_launch: Callable[[], None],
        on_quit: Callable[[], None],
    ) -> None: ...

    def extract_archive(self, archive_path: Path, dest_dir: Path) -> None: ...

    def reveal_path(self, path: Path, *, open_file: bool = False) -> None: ...

    def launch_game(
        self,
        executable: Path,
        args: list[str],
        *,
        cwd: Path,
        on_exit: Callable[[int], None],
    ) -> int: ...

    def install_smapi(
        self,
        game_dir: Path,
        on_progress: Callable[[str, int | None], None],
    ) -> str: ...


def get_platform_adapter() -> PlatformAdapter:
    """Return the active OS adapter (macOS first in v1)."""
    if sys.platform == "darwin":
        return MacOSPlatformAdapter()
    raise NotImplementedError(f"Platform {sys.platform!r} is not supported yet; macOS comes first.")


__all__ = ["MacOSPlatformAdapter", "PlatformAdapter", "get_platform_adapter"]
