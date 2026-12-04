"""Atomic versioned JSON persistence for settings and profiles."""

from __future__ import annotations

import json
import os
import re
import tempfile
from pathlib import Path
from typing import Any

from starpatch.domain.models import (
    DEFAULT_MODDED_PROFILE_ID,
    SCHEMA_VERSION,
    VANILLA_PROFILE_ID,
    Profile,
    ProfilesData,
    Settings,
)


def atomic_write_json(path: Path, payload: dict[str, Any]) -> None:
    """Write JSON to a sibling temporary file and atomically replace target."""
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp_name = tempfile.mkstemp(prefix=f".{path.name}.", suffix=".tmp", dir=path.parent)
    tmp_path = Path(tmp_name)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as handle:
            json.dump(payload, handle, indent=2, ensure_ascii=False)
            handle.write("\n")
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(tmp_path, path)
    except Exception:
        tmp_path.unlink(missing_ok=True)
        raise


def _slugify_profile_id(name: str, existing_ids: set[str]) -> str:
    base = re.sub(r"[^a-z0-9]+", "-", name.strip().lower()).strip("-") or "profile"
    if base in (VANILLA_PROFILE_ID,):
        base = f"{base}-custom"
    candidate = base
    suffix = 2
    while candidate in existing_ids:
        candidate = f"{base}-{suffix}"
        suffix += 1
    return candidate


def _normalize_emoji(emoji: str | None) -> str | None:
    if emoji is None:
        return None
    clean = emoji.strip()
    if not clean:
        return None
    return clean[:16]


def _builtin_vanilla(emoji: str | None = None) -> Profile:
    return Profile(
        id=VANILLA_PROFILE_ID,
        name="Vanilla",
        emoji=_normalize_emoji(emoji),
        is_builtin=True,
        enabled_mod_ids=[],
    )


class SettingsStore:
    """Loads and saves versioned settings.json."""

    def __init__(self, path: Path) -> None:
        self._path = path

    @property
    def path(self) -> Path:
        return self._path

    def load(self) -> Settings:
        if not self._path.exists():
            return Settings()
        raw = json.loads(self._path.read_text(encoding="utf-8"))
        return Settings.model_validate(raw)

    def save(self, settings: Settings) -> Settings:
        normalized = settings.model_copy(update={"schema_version": SCHEMA_VERSION})
        atomic_write_json(self._path, normalized.model_dump(mode="json"))
        return normalized

    def update(self, **changes: Any) -> Settings:
        current = self.load()
        updated = current.model_copy(update=changes)
        return self.save(updated)


class ProfilesStore:
    """Loads and mutates versioned profiles.json while protecting built-in Vanilla."""

    def __init__(self, path: Path) -> None:
        self._path = path

    @property
    def path(self) -> Path:
        return self._path

    def _normalize(self, data: ProfilesData) -> ProfilesData:
        vanilla_emoji = _normalize_emoji(data.vanilla_emoji)
        user_profiles = [
            p.model_copy(update={"is_builtin": False, "emoji": _normalize_emoji(p.emoji)})
            for p in data.profiles
            if p.id != VANILLA_PROFILE_ID
        ]
        if not user_profiles and not self._path.exists():
            user_profiles = [
                Profile(
                    id=DEFAULT_MODDED_PROFILE_ID,
                    name="Modded",
                    is_builtin=False,
                    enabled_mod_ids=[],
                )
            ]

        all_profiles = [_builtin_vanilla(vanilla_emoji), *user_profiles]
        order = {profile_id: index for index, profile_id in enumerate(data.profile_order)}
        all_profiles.sort(key=lambda profile: order.get(profile.id, len(order)))
        valid_ids = {p.id for p in all_profiles}
        active_id = data.active_profile_id
        if active_id not in valid_ids:
            active_id = user_profiles[0].id if user_profiles else VANILLA_PROFILE_ID

        return ProfilesData(
            schema_version=SCHEMA_VERSION,
            active_profile_id=active_id,
            profiles=all_profiles,
            profile_order=[p.id for p in all_profiles],
            vanilla_emoji=vanilla_emoji,
        )

    def load(self) -> ProfilesData:
        if not self._path.exists():
            initial = self._normalize(ProfilesData())
            return initial
        raw = json.loads(self._path.read_text(encoding="utf-8"))
        return self._normalize(ProfilesData.model_validate(raw))

    def save(self, data: ProfilesData) -> ProfilesData:
        normalized = self._normalize(
            data.model_copy(update={"profile_order": [p.id for p in data.profiles]})
        )
        # Only persist user profiles alongside active_profile_id; Vanilla is always synthesized.
        persisted = ProfilesData(
            schema_version=SCHEMA_VERSION,
            active_profile_id=normalized.active_profile_id,
            profiles=[p for p in normalized.profiles if not p.is_builtin],
            profile_order=normalized.profile_order,
            vanilla_emoji=normalized.vanilla_emoji,
        )
        atomic_write_json(self._path, persisted.model_dump(mode="json"))
        return normalized

    def select(self, profile_id: str) -> ProfilesData:
        data = self.load()
        if not any(p.id == profile_id for p in data.profiles):
            raise ValueError(f"Profile not found: {profile_id}")
        return self.save(data.model_copy(update={"active_profile_id": profile_id}))

    def create(
        self,
        name: str,
        enabled_mod_ids: list[str] | None = None,
        emoji: str | None = None,
    ) -> tuple[ProfilesData, Profile]:
        clean_name = name.strip()
        if not clean_name:
            raise ValueError("Profile name cannot be empty.")
        data = self.load()
        existing_ids = {p.id for p in data.profiles}
        new_profile = Profile(
            id=_slugify_profile_id(clean_name, existing_ids),
            name=clean_name,
            emoji=_normalize_emoji(emoji),
            is_builtin=False,
            enabled_mod_ids=list(dict.fromkeys(enabled_mod_ids or [])),
        )
        updated = data.model_copy(
            update={
                "active_profile_id": new_profile.id,
                "profiles": [*data.profiles, new_profile],
            }
        )
        return self.save(updated), new_profile

    def set_emoji(self, profile_id: str, emoji: str | None) -> ProfilesData:
        """Set or clear a profile's optional emoji (including built-in Vanilla)."""
        normalized = _normalize_emoji(emoji)
        data = self.load()
        if profile_id == VANILLA_PROFILE_ID:
            return self.save(data.model_copy(update={"vanilla_emoji": normalized}))
        found = False
        profiles: list[Profile] = []
        for profile in data.profiles:
            if profile.id == profile_id:
                found = True
                profiles.append(profile.model_copy(update={"emoji": normalized}))
            else:
                profiles.append(profile)
        if not found:
            raise ValueError(f"Profile not found: {profile_id}")
        return self.save(data.model_copy(update={"profiles": profiles}))

    def reorder(self, profile_ids: list[str]) -> ProfilesData:
        """Persist a complete ordering without changing profiles or the active selection."""
        data = self.load()
        profiles_by_id = {profile.id: profile for profile in data.profiles}
        if len(profile_ids) != len(profiles_by_id) or set(profile_ids) != set(profiles_by_id):
            raise ValueError("Profile order must include every profile exactly once.")
        profiles = [profiles_by_id[profile_id] for profile_id in profile_ids]
        return self.save(data.model_copy(update={"profiles": profiles}))

    def rename(self, profile_id: str, new_name: str) -> ProfilesData:
        if profile_id == VANILLA_PROFILE_ID:
            raise ValueError("Built-in Vanilla profile cannot be renamed.")
        clean_name = new_name.strip()
        if not clean_name:
            raise ValueError("Profile name cannot be empty.")
        data = self.load()
        found = False
        profiles: list[Profile] = []
        for profile in data.profiles:
            if profile.id == profile_id:
                found = True
                profiles.append(profile.model_copy(update={"name": clean_name}))
            else:
                profiles.append(profile)
        if not found:
            raise ValueError(f"Profile not found: {profile_id}")
        return self.save(data.model_copy(update={"profiles": profiles}))

    def duplicate(self, profile_id: str) -> tuple[ProfilesData, Profile]:
        data = self.load()
        source = next((p for p in data.profiles if p.id == profile_id), None)
        if source is None:
            raise ValueError(f"Profile not found: {profile_id}")
        copy_name = f"{source.name} Copy"
        return self.create(
            copy_name,
            enabled_mod_ids=list(source.enabled_mod_ids),
            emoji=source.emoji,
        )

    def delete(self, profile_id: str) -> ProfilesData:
        if profile_id == VANILLA_PROFILE_ID:
            raise ValueError("Built-in Vanilla profile cannot be deleted.")
        data = self.load()
        remaining = [p for p in data.profiles if p.id != profile_id]
        if len(remaining) == len(data.profiles):
            raise ValueError(f"Profile not found: {profile_id}")
        active_id = data.active_profile_id
        if active_id == profile_id:
            non_builtin = [p for p in remaining if not p.is_builtin]
            active_id = non_builtin[0].id if non_builtin else VANILLA_PROFILE_ID
        return self.save(
            data.model_copy(update={"active_profile_id": active_id, "profiles": remaining})
        )

    def set_mod_enabled(self, profile_id: str, mod_id: str, enabled: bool) -> ProfilesData:
        if profile_id == VANILLA_PROFILE_ID:
            raise ValueError("Cannot toggle mods on the built-in Vanilla profile.")
        data = self.load()
        found = False
        profiles: list[Profile] = []
        for profile in data.profiles:
            if profile.id == profile_id:
                found = True
                enabled_set = list(profile.enabled_mod_ids)
                if enabled and mod_id not in enabled_set:
                    enabled_set.append(mod_id)
                elif not enabled and mod_id in enabled_set:
                    enabled_set = [m for m in enabled_set if m != mod_id]
                profiles.append(profile.model_copy(update={"enabled_mod_ids": enabled_set}))
            else:
                profiles.append(profile)
        if not found:
            raise ValueError(f"Profile not found: {profile_id}")
        return self.save(data.model_copy(update={"profiles": profiles}))

    def replace_mod_id(self, old_mod_id: str, new_mod_id: str) -> ProfilesData:
        """Preserve profile membership when an updated mod pack changes folder name."""
        data = self.load()
        changed = False
        profiles: list[Profile] = []
        for profile in data.profiles:
            if not profile.is_builtin and old_mod_id in profile.enabled_mod_ids:
                changed = True
                updated_ids = list(
                    dict.fromkeys(
                        new_mod_id if mid == old_mod_id else mid for mid in profile.enabled_mod_ids
                    )
                )
                profiles.append(profile.model_copy(update={"enabled_mod_ids": updated_ids}))
            else:
                profiles.append(profile)
        if not changed:
            return data
        return self.save(data.model_copy(update={"profiles": profiles}))

    def remove_mod_references(self, mod_id: str) -> ProfilesData:
        data = self.load()
        profiles = [
            profile.model_copy(
                update={"enabled_mod_ids": [m for m in profile.enabled_mod_ids if m != mod_id]}
            )
            if not profile.is_builtin
            else profile
            for profile in data.profiles
        ]
        return self.save(data.model_copy(update={"profiles": profiles}))
