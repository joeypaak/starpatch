"""Flat command bridge exposed to React via pywebview js_api."""

from __future__ import annotations

import shutil
import threading
from collections.abc import Callable
from pathlib import Path
from typing import Any

from starpatch.bridge.events import EventEmitter
from starpatch.domain.dependencies import find_missing_dependencies
from starpatch.domain.importer import import_mod_sources
from starpatch.domain.manifest import (
    IGNORED_DIR_NAMES,
    SMAPI_BUILTIN_FOLDERS,
    count_importable_default_mods,
    find_manifests_in_dir,
    scan_library,
)
from starpatch.domain.models import (
    VANILLA_PROFILE_ID,
    AppState,
    GameState,
    Settings,
    err_response,
    ok_response,
)
from starpatch.domain.staging import rebuild_staging
from starpatch.domain.store import ProfilesStore, SettingsStore
from starpatch.platform import PlatformAdapter


class ApiBridge:
    """RPC methods exposed on window.pywebview.api (mirrors future Tauri commands)."""

    def __init__(
        self,
        platform: PlatformAdapter,
        events: EventEmitter | None = None,
        about_window_factory: Callable[[], Any] | None = None,
    ) -> None:
        self._platform = platform
        self._events = events if events is not None else EventEmitter()
        self._about_events = EventEmitter()
        self._about_window_factory = about_window_factory
        self._window: Any = None
        self._about_window: Any = None
        self._settings_store = SettingsStore(platform.app_data_dir() / "settings.json")
        self._profiles_store = ProfilesStore(platform.app_data_dir() / "profiles.json")
        self._lock = threading.Lock()
        self._game_state = GameState()
        self._installing_smapi = False

    def _attach_window(self, window: Any) -> None:
        self._window = window
        if hasattr(window, "events") and hasattr(window.events, "closed"):

            def _on_main_closed() -> None:
                self.close_about_window()

            window.events.closed += _on_main_closed
        self._sync_native_chrome()

    def _sync_native_chrome(self) -> None:
        settings = self._settings_store.load()
        if self._window is not None:
            self._platform.set_window_appearance(
                self._window, settings.theme, settings.color_scheme
            )
        if self._about_window is not None:
            self._platform.set_window_appearance(
                self._about_window, settings.theme, settings.color_scheme
            )
            self._about_events.emit(
                "settings_updated",
                {
                    "theme": settings.theme,
                    "color_scheme": settings.color_scheme,
                    "language": settings.language,
                },
            )

        profiles_data = self._profiles_store.load()
        active = next(
            (p for p in profiles_data.profiles if p.id == profiles_data.active_profile_id),
            profiles_data.profiles[0],
        )

        def _on_open() -> None:
            if self._window is not None:
                self._window.show()

        def _on_launch() -> None:
            self.launch_profile()

        def _on_quit() -> None:
            self.window_close()

        self._platform.set_menu_bar_state(
            enabled=settings.show_in_menu_bar,
            active_profile_name=active.name,
            game_running=self._game_state.running,
            on_open=_on_open,
            on_launch=_on_launch,
            on_quit=_on_quit,
        )

    def _build_state(self) -> AppState:
        settings = self._settings_store.load()
        override = Path(settings.game_dir_override) if settings.game_dir_override else None
        status = self._platform.detect_status(game_dir_override=override)
        profiles_data = self._profiles_store.load()
        mods = scan_library(self._platform.library_dir())

        active_profile = next(
            (p for p in profiles_data.profiles if p.id == profiles_data.active_profile_id),
            profiles_data.profiles[0],
        )
        missing_deps = find_missing_dependencies(
            active_profile,
            mods,
            include_smapi_builtins=settings.include_smapi_builtins,
        )

        existing_count = 0
        if not settings.dismissed_first_run_import and not mods:
            game_dir = Path(status.game_dir) if status.game_dir else None
            default_mods = self._platform.default_mods_dir(game_dir)
            existing_count = count_importable_default_mods(default_mods)

        return AppState(
            status=status,
            settings=settings,
            profiles=profiles_data.profiles,
            active_profile_id=profiles_data.active_profile_id,
            mods=mods,
            missing_dependencies=missing_deps,
            game_state=self._game_state,
            existing_default_mods_count=existing_count,
        )

    def get_app_status(self) -> dict[str, Any]:
        """Return detected Stardew Valley and SMAPI status for the current OS."""
        try:
            settings = self._settings_store.load()
            override = Path(settings.game_dir_override) if settings.game_dir_override else None
            status = self._platform.detect_status(game_dir_override=override)
            return ok_response(status)
        except Exception as exc:
            return err_response("STATUS_DETECTION_FAILED", str(exc))

    def get_app_state(self) -> dict[str, Any]:
        """Return complete synchronized application state."""
        try:
            return ok_response(self._build_state())
        except Exception as exc:
            return err_response("STATE_LOAD_FAILED", str(exc))

    def select_profile(self, profile_id: str) -> dict[str, Any]:
        try:
            self._profiles_store.select(profile_id)
            self._sync_native_chrome()
            return ok_response(self._build_state())
        except ValueError as exc:
            return err_response("PROFILE_ERROR", str(exc))
        except Exception as exc:
            return err_response("INTERNAL_ERROR", str(exc))

    def create_profile(self, name: str, emoji: str | None = None) -> dict[str, Any]:
        try:
            self._profiles_store.create(name, emoji=emoji)
            self._sync_native_chrome()
            return ok_response(self._build_state())
        except ValueError as exc:
            return err_response("PROFILE_ERROR", str(exc))
        except Exception as exc:
            return err_response("INTERNAL_ERROR", str(exc))

    def rename_profile(self, profile_id: str, name: str) -> dict[str, Any]:
        try:
            self._profiles_store.rename(profile_id, name)
            self._sync_native_chrome()
            return ok_response(self._build_state())
        except ValueError as exc:
            return err_response("PROFILE_ERROR", str(exc))
        except Exception as exc:
            return err_response("INTERNAL_ERROR", str(exc))

    def set_profile_emoji(self, profile_id: str, emoji: str | None) -> dict[str, Any]:
        try:
            self._profiles_store.set_emoji(profile_id, emoji)
            self._sync_native_chrome()
            return ok_response(self._build_state())
        except ValueError as exc:
            return err_response("PROFILE_ERROR", str(exc))
        except Exception as exc:
            return err_response("INTERNAL_ERROR", str(exc))

    def reorder_profiles(self, profile_ids: list[str]) -> dict[str, Any]:
        try:
            self._profiles_store.reorder(profile_ids)
            return ok_response(self._build_state())
        except ValueError as exc:
            return err_response("PROFILE_ERROR", str(exc))
        except Exception as exc:
            return err_response("INTERNAL_ERROR", str(exc))

    def duplicate_profile(self, profile_id: str) -> dict[str, Any]:
        try:
            self._profiles_store.duplicate(profile_id)
            self._sync_native_chrome()
            return ok_response(self._build_state())
        except ValueError as exc:
            return err_response("PROFILE_ERROR", str(exc))
        except Exception as exc:
            return err_response("INTERNAL_ERROR", str(exc))

    def delete_profile(self, profile_id: str) -> dict[str, Any]:
        try:
            self._profiles_store.delete(profile_id)
            self._sync_native_chrome()
            return ok_response(self._build_state())
        except ValueError as exc:
            return err_response("PROFILE_ERROR", str(exc))
        except Exception as exc:
            return err_response("INTERNAL_ERROR", str(exc))

    def toggle_mod(self, profile_id: str, mod_id: str, enabled: bool) -> dict[str, Any]:
        try:
            self._profiles_store.set_mod_enabled(profile_id, mod_id, bool(enabled))
            return ok_response(self._build_state())
        except ValueError as exc:
            return err_response("PROFILE_ERROR", str(exc))
        except Exception as exc:
            return err_response("INTERNAL_ERROR", str(exc))

    def enable_missing_dependencies(
        self, profile_id: str, mod_id: str | None = None
    ) -> dict[str, Any]:
        try:
            state = self._build_state()
            target_profile = next((p for p in state.profiles if p.id == profile_id), None)
            if target_profile is None or target_profile.is_builtin:
                return err_response("PROFILE_ERROR", "Cannot modify dependencies on this profile.")

            missing = find_missing_dependencies(
                target_profile,
                state.mods,
                include_smapi_builtins=state.settings.include_smapi_builtins,
            )
            to_enable = {
                dep.available_mod_id
                for dep in missing
                if dep.available_mod_id is not None and (mod_id is None or dep.mod_id == mod_id)
            }
            for available_id in sorted(to_enable):
                self._profiles_store.set_mod_enabled(profile_id, available_id, True)
            return ok_response(self._build_state())
        except Exception as exc:
            return err_response("DEPENDENCY_ERROR", str(exc))

    def import_mod_paths(self, paths: list[str], replace_existing: bool = False) -> dict[str, Any]:
        try:
            source_paths = [Path(p) for p in paths if p]
            result = import_mod_sources(
                source_paths,
                library_dir=self._platform.library_dir(),
                extract_archive=self._platform.extract_archive,
                replace_existing=bool(replace_existing),
                on_pack_replaced=self._profiles_store.replace_mod_id,
            )
            return ok_response(
                {
                    "result": result.model_dump(mode="json"),
                    "state": self._build_state().model_dump(mode="json"),
                }
            )
        except Exception as exc:
            return err_response("IMPORT_FAILED", str(exc))

    def pick_and_import_mod(self, mode: str = "archive") -> dict[str, Any]:
        try:
            if self._window is None:
                return err_response("DIALOG_UNAVAILABLE", "Desktop window is not attached.")
            import webview

            if mode == "folder":
                selected = self._window.create_file_dialog(webview.FileDialog.FOLDER)
            else:
                selected = self._window.create_file_dialog(
                    webview.FileDialog.OPEN,
                    allow_multiple=True,
                    file_types=(
                        "Mod Archives (*.zip;*.7z;*.rar;*.tar.gz;*.tgz)",
                        "All files (*.*)",
                    ),
                )
            if not selected:
                return ok_response({"cancelled": True, "result": None, "state": None})

            result = import_mod_sources(
                [Path(p) for p in selected],
                library_dir=self._platform.library_dir(),
                extract_archive=self._platform.extract_archive,
                replace_existing=False,
                on_pack_replaced=self._profiles_store.replace_mod_id,
            )
            return ok_response(
                {
                    "cancelled": False,
                    "result": result.model_dump(mode="json"),
                    "state": self._build_state().model_dump(mode="json"),
                }
            )
        except Exception as exc:
            return err_response("IMPORT_FAILED", str(exc))

    def import_existing_default_mods(self) -> dict[str, Any]:
        try:
            state = self._build_state()
            game_dir = Path(state.status.game_dir) if state.status.game_dir else None
            default_mods = self._platform.default_mods_dir(game_dir)
            if default_mods is None:
                return err_response("MODS_DIR_NOT_FOUND", "Default Stardew Mods folder not found.")

            sources = [
                entry
                for entry in sorted(default_mods.iterdir(), key=lambda p: p.name.lower())
                if entry.is_dir()
                and not entry.name.startswith(".")
                and entry.name not in IGNORED_DIR_NAMES
                and entry.name not in SMAPI_BUILTIN_FOLDERS
                and find_manifests_in_dir(entry)
            ]
            result = import_mod_sources(
                sources,
                library_dir=self._platform.library_dir(),
                extract_archive=self._platform.extract_archive,
                replace_existing=False,
                on_pack_replaced=self._profiles_store.replace_mod_id,
            )
            self._settings_store.update(dismissed_first_run_import=True)
            return ok_response(
                {
                    "result": result.model_dump(mode="json"),
                    "state": self._build_state().model_dump(mode="json"),
                }
            )
        except Exception as exc:
            return err_response("IMPORT_FAILED", str(exc))

    def dismiss_first_run_import(self) -> dict[str, Any]:
        try:
            self._settings_store.update(dismissed_first_run_import=True)
            return ok_response(self._build_state())
        except Exception as exc:
            return err_response("SETTINGS_ERROR", str(exc))

    def remove_mod(self, mod_id: str) -> dict[str, Any]:
        try:
            target = (self._platform.library_dir() / mod_id).resolve()
            library_root = self._platform.library_dir().resolve()
            if library_root not in target.parents:
                return err_response("INVALID_MOD_ID", f"Invalid mod identifier: {mod_id}")
            if target.exists():
                shutil.rmtree(target)
            self._profiles_store.remove_mod_references(mod_id)
            return ok_response(self._build_state())
        except Exception as exc:
            return err_response("REMOVE_MOD_FAILED", str(exc))

    def launch_profile(self, profile_id: str | None = None) -> dict[str, Any]:
        with self._lock:
            if self._game_state.running:
                return err_response("GAME_ALREADY_RUNNING", "Stardew Valley is already running.")

            try:
                state = self._build_state()
                target_id = profile_id or state.active_profile_id
                profile = next((p for p in state.profiles if p.id == target_id), None)
                if profile is None:
                    return err_response("PROFILE_ERROR", f"Profile not found: {target_id}")

                if not state.status.game_found or state.status.game_dir is None:
                    return err_response(
                        "GAME_NOT_FOUND",
                        "Stardew Valley installation not found. Set the game folder in System.",
                    )

                game_dir = Path(state.status.game_dir)

                if profile.id == VANILLA_PROFILE_ID or profile.is_builtin:
                    if not state.status.vanilla_executable:
                        return err_response(
                            "VANILLA_NOT_FOUND", "Vanilla Stardew Valley executable not found."
                        )
                    executable = Path(state.status.vanilla_executable)
                    args: list[str] = []
                else:
                    if not state.status.smapi_installed or not state.status.smapi_path:
                        return err_response(
                            "SMAPI_NOT_INSTALLED",
                            "SMAPI is required to launch modded profiles. Install it in System.",
                        )
                    staging_dir = rebuild_staging(
                        profile=profile,
                        library_dir=self._platform.library_dir(),
                        staging_dir=self._platform.staging_dir(),
                        default_mods_dir=self._platform.default_mods_dir(game_dir),
                        include_smapi_builtins=state.settings.include_smapi_builtins,
                    )
                    executable = Path(state.status.smapi_path)
                    args = ["--mods-path", str(staging_dir)]

                def _on_exit(exit_code: int) -> None:
                    with self._lock:
                        self._game_state = GameState(running=False, profile_id=None, pid=None)
                    self._sync_native_chrome()
                    self._events.emit(
                        "game_exited",
                        {"profile_id": profile.id, "exit_code": exit_code},
                    )

                pid = self._platform.launch_game(executable, args, cwd=game_dir, on_exit=_on_exit)
                self._game_state = GameState(running=True, profile_id=profile.id, pid=pid)
                self._sync_native_chrome()
                return ok_response(self._build_state())
            except Exception as exc:
                return err_response("LAUNCH_FAILED", str(exc))

    def pick_game_dir(self) -> dict[str, Any]:
        try:
            if self._window is None:
                return err_response("DIALOG_UNAVAILABLE", "Desktop window is not attached.")
            import webview

            selected = self._window.create_file_dialog(webview.FileDialog.FOLDER)
            if not selected:
                return ok_response({"cancelled": True, "state": None})

            chosen = Path(selected[0])
            status = self._platform.detect_status(game_dir_override=chosen)
            if not status.game_found or status.game_source != "custom":
                return err_response(
                    "INVALID_GAME_DIR",
                    "Selected folder does not contain Stardew Valley "
                    "(pick Stardew Valley.app or Contents/MacOS).",
                )

            self._settings_store.update(game_dir_override=str(chosen))
            return ok_response(
                {"cancelled": False, "state": self._build_state().model_dump(mode="json")}
            )
        except Exception as exc:
            return err_response("GAME_DIR_ERROR", str(exc))

    def reset_game_dir(self) -> dict[str, Any]:
        try:
            self._settings_store.update(game_dir_override=None)
            return ok_response(self._build_state())
        except Exception as exc:
            return err_response("SETTINGS_ERROR", str(exc))

    def install_smapi(self) -> dict[str, Any]:
        with self._lock:
            if self._installing_smapi:
                return err_response(
                    "SMAPI_INSTALL_IN_PROGRESS", "SMAPI installation is already running."
                )
            self._installing_smapi = True

        try:
            state = self._build_state()
            if not state.status.game_found or not state.status.game_dir:
                return err_response(
                    "GAME_NOT_FOUND", "Locate Stardew Valley before installing SMAPI."
                )

            def _emit_progress(message: str, percent: int | None) -> None:
                self._events.emit(
                    "smapi_install_progress",
                    {"message": message, "percent": percent},
                )

            version = self._platform.install_smapi(Path(state.status.game_dir), _emit_progress)
            return ok_response(
                {
                    "version": version,
                    "state": self._build_state().model_dump(mode="json"),
                }
            )
        except Exception as exc:
            return err_response("SMAPI_INSTALL_FAILED", str(exc))
        finally:
            with self._lock:
                self._installing_smapi = False

    def reveal_path(self, kind: str) -> dict[str, Any]:
        try:
            state = self._build_state()
            mapping: dict[str, tuple[Path | None, bool]] = {
                "game": (Path(state.status.game_dir) if state.status.game_dir else None, False),
                "library": (self._platform.library_dir(), False),
                "staging": (self._platform.staging_dir(), False),
                "app_data": (self._platform.app_data_dir(), False),
                "smapi_log": (self._platform.smapi_log_path(), True),
            }
            if kind not in mapping:
                return err_response("UNKNOWN_PATH_KIND", f"Unknown path kind: {kind}")
            target, open_file = mapping[kind]
            if target is None:
                return err_response("PATH_UNAVAILABLE", f"Path is not available for {kind}.")
            self._platform.reveal_path(target, open_file=open_file)
            return ok_response({"opened": str(target)})
        except Exception as exc:
            return err_response("REVEAL_FAILED", str(exc))

    def update_settings(self, patch: dict[str, Any]) -> dict[str, Any]:
        try:
            allowed_keys = {
                "include_smapi_builtins",
                "theme",
                "color_scheme",
                "language",
                "show_in_menu_bar",
                "game_dir_override",
                "dismissed_first_run_import",
            }
            filtered = {k: v for k, v in patch.items() if k in allowed_keys}
            # Validate via Pydantic Settings before saving.
            current = self._settings_store.load()
            validated = Settings.model_validate({**current.model_dump(), **filtered})
            self._settings_store.save(validated)
            self._sync_native_chrome()
            return ok_response(self._build_state())
        except Exception as exc:
            return err_response("SETTINGS_ERROR", str(exc))

    def open_about_window(self) -> dict[str, Any]:
        try:
            with self._lock:
                existing = self._about_window
            if existing is not None:
                existing.show()
                return ok_response({"opened": True, "reused": True})

            if self._about_window_factory is None:
                return err_response("WINDOW_UNAVAILABLE", "About window cannot be created here.")

            about_win = self._about_window_factory()
            if about_win is None:
                return err_response("WINDOW_ERROR", "Failed to create About window.")

            with self._lock:
                self._about_window = about_win
            self._about_events.attach(about_win)

            def _on_closed() -> None:
                with self._lock:
                    if self._about_window is about_win:
                        self._about_window = None

            if hasattr(about_win, "events") and hasattr(about_win.events, "closed"):
                about_win.events.closed += _on_closed

            # Wait for child NSWindow creation (created hidden) before applying chrome & showing.
            if hasattr(about_win, "events") and hasattr(about_win.events, "shown"):
                about_win.events.shown.wait(timeout=5.0)
            self._platform.configure_native_window(about_win)
            settings = self._settings_store.load()
            self._platform.set_window_appearance(about_win, settings.theme, settings.color_scheme)
            about_win.show()
            return ok_response({"opened": True, "reused": False})
        except Exception as exc:
            return err_response("WINDOW_ERROR", str(exc))

    def close_about_window(self) -> dict[str, Any]:
        try:
            with self._lock:
                about_win = self._about_window
                self._about_window = None
            if about_win is not None:
                about_win.destroy()
            return ok_response({"closed": True})
        except Exception as exc:
            return err_response("WINDOW_ERROR", str(exc))

    def window_close(self) -> dict[str, Any]:
        try:
            with self._lock:
                about_win = self._about_window
                self._about_window = None
            if about_win is not None:
                about_win.destroy()
            if self._window is not None:
                self._window.destroy()
            return ok_response({"closed": True})
        except Exception as exc:
            return err_response("WINDOW_ERROR", str(exc))

    def window_minimize(self) -> dict[str, Any]:
        try:
            if self._window is not None:
                self._window.minimize()
            return ok_response({"minimized": True})
        except Exception as exc:
            return err_response("WINDOW_ERROR", str(exc))

    def window_toggle_zoom(self, zoom_only: bool = False) -> dict[str, Any]:
        try:
            if self._window is not None:
                if zoom_only:
                    self._platform.zoom_window(self._window)
                else:
                    self._window.toggle_fullscreen()
            return ok_response({"toggled": True})
        except Exception as exc:
            return err_response("WINDOW_ERROR", str(exc))
