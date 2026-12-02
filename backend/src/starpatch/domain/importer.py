"""Offline local mod archive & folder importer (copy semantics + UniqueID conflict detection)."""

from __future__ import annotations

import shutil
import tempfile
from collections.abc import Callable
from pathlib import Path

from starpatch.domain.manifest import (
    IGNORED_DIR_NAMES,
    find_manifests_in_dir,
    scan_library,
    scan_pack_dir,
)
from starpatch.domain.models import ImportConflict, ImportResult

SUPPORTED_ARCHIVE_SUFFIXES = (".zip", ".7z", ".rar", ".tar.gz", ".tgz")

ArchiveExtractor = Callable[[Path, Path], None]


def is_supported_archive(path: Path) -> bool:
    lower = path.name.lower()
    return any(lower.endswith(ext) for ext in SUPPORTED_ARCHIVE_SUFFIXES)


def _strip_archive_suffix(name: str) -> str:
    lower = name.lower()
    for ext in SUPPORTED_ARCHIVE_SUFFIXES:
        if lower.endswith(ext):
            return name[: -len(ext)]
    return Path(name).stem


def _unwrap_single_container(root: Path) -> Path:
    """If an archive extracted into a single folder wrapper, descend until manifests appear."""
    current = root
    while True:
        entries = [
            e
            for e in current.iterdir()
            if not e.name.startswith(".") and e.name not in IGNORED_DIR_NAMES
        ]
        if len(entries) == 1 and entries[0].is_dir():
            has_direct_manifest = any(
                f.is_file() and f.name.lower() == "manifest.json" for f in current.iterdir()
            )
            if not has_direct_manifest:
                current = entries[0]
                continue
        return current


def _unique_folder_name(library_dir: Path, base_name: str) -> str:
    clean = base_name.strip().replace("/", "-").replace("\\", "-") or "ModPack"
    candidate = clean
    idx = 2
    while (library_dir / candidate).exists():
        candidate = f"{clean} ({idx})"
        idx += 1
    return candidate


def import_mod_sources(
    sources: list[Path],
    *,
    library_dir: Path,
    extract_archive: ArchiveExtractor,
    replace_existing: bool = False,
    on_pack_replaced: Callable[[str, str], None] | None = None,
) -> ImportResult:
    """Import archives/folders into library/, leaving originals untouched."""
    library_dir.mkdir(parents=True, exist_ok=True)
    result = ImportResult()

    for source in sources:
        if not source.exists():
            result.errors.append(f"Path not found: {source}")
            continue

        with tempfile.TemporaryDirectory(prefix="starpatch-import-") as tmp:
            tmp_root = Path(tmp)
            try:
                if source.is_dir():
                    staging_pack = tmp_root / source.name
                    shutil.copytree(source, staging_pack)
                    candidate_dir = _unwrap_single_container(staging_pack)
                    preferred_name = candidate_dir.name
                elif is_supported_archive(source):
                    extract_dir = tmp_root / "extracted"
                    extract_dir.mkdir()
                    extract_archive(source, extract_dir)
                    candidate_dir = _unwrap_single_container(extract_dir)
                    preferred_name = (
                        _strip_archive_suffix(source.name)
                        if candidate_dir == extract_dir
                        else candidate_dir.name
                    )
                else:
                    result.errors.append(
                        f"Unsupported file format: {source.name} "
                        "(supported: .zip, .7z, .rar, .tar.gz, .tgz, or folder)"
                    )
                    continue
            except Exception as exc:
                result.errors.append(f"Failed to read {source.name}: {exc}")
                continue

            if not find_manifests_in_dir(candidate_dir):
                result.errors.append(f"No SMAPI manifest.json found inside {source.name}.")
                continue

            incoming_pack = scan_pack_dir(candidate_dir)
            if incoming_pack is None:
                result.errors.append(f"Could not parse manifest.json inside {source.name}.")
                continue

            incoming_uids = {uid.lower(): uid for uid in incoming_pack.unique_ids}
            existing_packs = scan_library(library_dir)
            matched_existing = None
            conflicting_uids: list[str] = []

            for existing in existing_packs:
                overlap = [
                    incoming_uids[uid.lower()]
                    for uid in existing.unique_ids
                    if uid.lower() in incoming_uids
                ]
                if overlap:
                    matched_existing = existing
                    conflicting_uids = overlap
                    break

            if matched_existing is not None and not replace_existing:
                result.conflicts.append(
                    ImportConflict(
                        source_path=str(source),
                        incoming_name=incoming_pack.name,
                        existing_mod_id=matched_existing.id,
                        existing_name=matched_existing.name,
                        conflicting_unique_ids=conflicting_uids,
                    )
                )
                continue

            if matched_existing is not None:
                old_dir = library_dir / matched_existing.folder_name
                if old_dir.exists():
                    shutil.rmtree(old_dir)
                dest_name = _unique_folder_name(library_dir, preferred_name)
                dest_dir = library_dir / dest_name
                shutil.copytree(candidate_dir, dest_dir)
                installed = scan_pack_dir(dest_dir)
                if installed is not None:
                    if on_pack_replaced is not None:
                        on_pack_replaced(matched_existing.id, installed.id)
                    result.replaced.append(installed)
            else:
                dest_name = _unique_folder_name(library_dir, preferred_name)
                dest_dir = library_dir / dest_name
                shutil.copytree(candidate_dir, dest_dir)
                installed = scan_pack_dir(dest_dir)
                if installed is not None:
                    result.imported.append(installed)

    return result
