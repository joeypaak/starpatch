"""Symlink staging builder invoked strictly when launching a modded profile."""

from __future__ import annotations

import os
import shutil
from pathlib import Path

from starpatch.domain.manifest import SMAPI_BUILTIN_FOLDERS
from starpatch.domain.models import Profile


def _clear_staging_dir(staging_dir: Path) -> None:
    staging_dir.mkdir(parents=True, exist_ok=True)
    for entry in staging_dir.iterdir():
        if entry.is_symlink() or entry.is_file():
            entry.unlink()
        elif entry.is_dir():
            shutil.rmtree(entry)


def rebuild_staging(
    *,
    profile: Profile,
    library_dir: Path,
    staging_dir: Path,
    default_mods_dir: Path | None,
    include_smapi_builtins: bool,
) -> Path:
    """Rebuild staging/ with symlinks to enabled library packs and optional SMAPI built-ins."""
    _clear_staging_dir(staging_dir)

    if include_smapi_builtins and default_mods_dir is not None and default_mods_dir.is_dir():
        for builtin_name in sorted(SMAPI_BUILTIN_FOLDERS):
            source = default_mods_dir / builtin_name
            target = staging_dir / builtin_name
            if source.is_dir() and not target.exists():
                os.symlink(source, target, target_is_directory=True)

    for mod_id in profile.enabled_mod_ids:
        source = library_dir / mod_id
        if not source.is_dir():
            continue
        target = staging_dir / source.name
        if target.exists() or target.is_symlink():
            continue
        os.symlink(source, target, target_is_directory=True)

    return staging_dir
