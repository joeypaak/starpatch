"""Pydantic DTOs shared across backend persistence and frontend IPC contracts."""

from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

PlatformName = Literal["macos", "windows", "linux"]
GameInstallSource = Literal["steam", "gog", "custom", "none"]
ThemeMode = Literal["system", "light", "dark"]
ColorScheme = Literal["rosepine", "everforest", "gruvbox"]
LanguageCode = Literal["en", "ko"]

VANILLA_PROFILE_ID = "vanilla"
DEFAULT_MODDED_PROFILE_ID = "modded"
SCHEMA_VERSION = 1


class AppStatus(BaseModel):
    """Startup environment detection snapshot for the UI."""

    model_config = ConfigDict(extra="forbid")

    app_version: str
    platform: PlatformName
    app_data_dir: str
    library_dir: str = ""
    staging_dir: str = ""
    game_found: bool
    game_dir: str | None = None
    game_source: GameInstallSource = "none"
    smapi_installed: bool = False
    smapi_path: str | None = None
    vanilla_executable: str | None = None
    smapi_log_path: str
    use_custom_traffic_lights: bool = False


class Settings(BaseModel):
    """Persisted user preferences stored in settings.json."""

    model_config = ConfigDict(extra="forbid")

    schema_version: int = SCHEMA_VERSION
    game_dir_override: str | None = None
    include_smapi_builtins: bool = True
    theme: ThemeMode = "system"
    color_scheme: ColorScheme = "rosepine"
    language: LanguageCode = "en"
    show_in_menu_bar: bool = False
    dismissed_first_run_import: bool = False


class ModDependency(BaseModel):
    """Dependency entry declared inside a SMAPI manifest.json."""

    model_config = ConfigDict(extra="forbid")

    unique_id: str
    is_required: bool = True
    minimum_version: str | None = None


class SubMod(BaseModel):
    """Individual SMAPI mod discovered inside a top-level pack folder."""

    model_config = ConfigDict(extra="forbid")

    unique_id: str
    name: str
    version: str = ""
    author: str = ""
    description: str = ""
    relative_path: str = "."
    dependencies: list[ModDependency] = Field(default_factory=list)


class ModPack(BaseModel):
    """Top-level toggleable entry inside library/ (single mod or multi-mod pack)."""

    model_config = ConfigDict(extra="forbid")

    id: str
    folder_name: str
    name: str
    version: str = ""
    author: str = ""
    description: str = ""
    unique_ids: list[str] = Field(default_factory=list)
    sub_mods: list[SubMod] = Field(default_factory=list)


class Profile(BaseModel):
    """A launch profile specifying enabled top-level mod pack IDs."""

    model_config = ConfigDict(extra="forbid")

    id: str
    name: str
    emoji: str | None = None
    is_builtin: bool = False
    enabled_mod_ids: list[str] = Field(default_factory=list)


class ProfilesData(BaseModel):
    """Persisted profile registry stored in profiles.json."""

    model_config = ConfigDict(extra="forbid")

    schema_version: int = SCHEMA_VERSION
    active_profile_id: str = DEFAULT_MODDED_PROFILE_ID
    profiles: list[Profile] = Field(default_factory=list)
    profile_order: list[str] = Field(default_factory=list)
    vanilla_emoji: str | None = None


class MissingDependency(BaseModel):
    """Unmet required dependency for an enabled mod in the active profile."""

    model_config = ConfigDict(extra="forbid")

    mod_id: str
    mod_name: str
    required_unique_id: str
    available_mod_id: str | None = None
    available_mod_name: str | None = None


class GameState(BaseModel):
    """Live process tracking state for Stardew Valley."""

    model_config = ConfigDict(extra="forbid")

    running: bool = False
    profile_id: str | None = None
    pid: int | None = None


class ImportConflict(BaseModel):
    """Returned when importing a mod whose UniqueID already exists in library/."""

    model_config = ConfigDict(extra="forbid")

    source_path: str
    incoming_name: str
    existing_mod_id: str
    existing_name: str
    conflicting_unique_ids: list[str]


class ImportResult(BaseModel):
    """Outcome of importing one or more local mod archives/folders."""

    model_config = ConfigDict(extra="forbid")

    imported: list[ModPack] = Field(default_factory=list)
    replaced: list[ModPack] = Field(default_factory=list)
    conflicts: list[ImportConflict] = Field(default_factory=list)
    errors: list[str] = Field(default_factory=list)


class AppState(BaseModel):
    """Full synchronized application snapshot returned to the frontend store."""

    model_config = ConfigDict(extra="forbid")

    status: AppStatus
    settings: Settings
    profiles: list[Profile]
    active_profile_id: str
    mods: list[ModPack]
    missing_dependencies: list[MissingDependency]
    game_state: GameState
    existing_default_mods_count: int = 0


class ApiErrorDetail(BaseModel):
    """Stable error payload returned over the bridge."""

    model_config = ConfigDict(extra="forbid")

    code: str
    message: str


def ok_response(data: BaseModel | dict[str, Any]) -> dict[str, Any]:
    """Wrap a successful command payload in the uniform bridge envelope."""
    payload = data.model_dump(mode="json") if isinstance(data, BaseModel) else data
    return {"ok": True, "data": payload}


def err_response(code: str, message: str) -> dict[str, Any]:
    """Wrap an error in the uniform bridge envelope."""
    detail = ApiErrorDetail(code=code, message=message)
    return {"ok": False, "error": detail.model_dump(mode="json")}
