"""Dependency checker across enabled mod packs in a profile."""

from __future__ import annotations

from starpatch.domain.models import MissingDependency, ModPack, Profile

SMAPI_BUILTIN_UNIQUE_IDS = frozenset({"smapi.consolecommands", "smapi.savebackup"})


def find_missing_dependencies(
    profile: Profile,
    mods: list[ModPack],
    *,
    include_smapi_builtins: bool = True,
) -> list[MissingDependency]:
    """Return unmet required dependencies for mods enabled in the given profile."""
    if profile.is_builtin:
        return []

    by_id = {m.id: m for m in mods}
    enabled_packs = [by_id[mid] for mid in profile.enabled_mod_ids if mid in by_id]

    provided: set[str] = set()
    if include_smapi_builtins:
        provided.update(SMAPI_BUILTIN_UNIQUE_IDS)
    for pack in enabled_packs:
        for uid in pack.unique_ids:
            provided.add(uid.lower())

    # Index all mods in library by UniqueID so the UI can offer one-click enable.
    available_by_uid: dict[str, ModPack] = {}
    for pack in mods:
        for uid in pack.unique_ids:
            available_by_uid.setdefault(uid.lower(), pack)

    missing: list[MissingDependency] = []
    seen_pairs: set[tuple[str, str]] = set()

    for pack in enabled_packs:
        for sub in pack.sub_mods:
            for dep in sub.dependencies:
                if not dep.is_required:
                    continue
                dep_key = dep.unique_id.lower()
                if dep_key in provided:
                    continue
                pair = (pack.id, dep_key)
                if pair in seen_pairs:
                    continue
                seen_pairs.add(pair)
                available = available_by_uid.get(dep_key)
                missing.append(
                    MissingDependency(
                        mod_id=pack.id,
                        mod_name=pack.name,
                        required_unique_id=dep.unique_id,
                        available_mod_id=available.id if available else None,
                        available_mod_name=available.name if available else None,
                    )
                )

    return missing
