"""SMAPI JSON5-tolerant manifest.json parser and library scanner."""

from __future__ import annotations

import json
import os
import re
from pathlib import Path
from typing import Any

from starpatch.domain.models import ModDependency, ModPack, SubMod

IGNORED_DIR_NAMES = frozenset({"__MACOSX"})
SMAPI_BUILTIN_FOLDERS = frozenset({"ConsoleCommands", "SaveBackup"})


def strip_json_comments_and_trailing_commas(text: str) -> str:
    """Clean SMAPI relaxed JSON5 (BOM, comments, trailing commas) outside strings."""
    if text.startswith("\ufeff"):
        text = text[1:]

    out: list[str] = []
    i = 0
    n = len(text)
    in_string = False
    escaped = False

    while i < n:
        ch = text[i]
        if in_string:
            out.append(ch)
            if escaped:
                escaped = False
            elif ch == "\\":
                escaped = True
            elif ch == '"':
                in_string = False
            i += 1
            continue

        if ch == '"':
            in_string = True
            out.append(ch)
            i += 1
        elif ch == "/" and i + 1 < n and text[i + 1] == "/":
            i += 2
            while i < n and text[i] not in ("\n", "\r"):
                i += 1
        elif ch == "/" and i + 1 < n and text[i + 1] == "*":
            i += 2
            while i + 1 < n and not (text[i] == "*" and text[i + 1] == "/"):
                i += 1
            i += 2
        else:
            out.append(ch)
            i += 1

    cleaned = "".join(out)
    # Remove trailing commas before closing } or ] outside strings.
    result: list[str] = []
    in_string = False
    escaped = False
    j = 0
    m = len(cleaned)
    while j < m:
        ch = cleaned[j]
        if in_string:
            result.append(ch)
            if escaped:
                escaped = False
            elif ch == "\\":
                escaped = True
            elif ch == '"':
                in_string = False
            j += 1
            continue
        if ch == '"':
            in_string = True
            result.append(ch)
            j += 1
            continue
        if ch == ",":
            k = j + 1
            while k < m and cleaned[k] in " \t\r\n":
                k += 1
            if k < m and cleaned[k] in "}]":
                j += 1
                continue
        result.append(ch)
        j += 1
    return "".join(result)


def _ci_get(mapping: dict[str, Any], key: str, default: Any = None) -> Any:
    target = key.lower()
    for k, v in mapping.items():
        if k.lower() == target:
            return v
    return default


def _format_version(raw: Any) -> str:
    if isinstance(raw, str):
        return raw.strip()
    if isinstance(raw, dict):
        major = _ci_get(raw, "MajorVersion", 0)
        minor = _ci_get(raw, "MinorVersion", 0)
        patch = _ci_get(raw, "PatchVersion", 0)
        build = _ci_get(raw, "Build")
        base = f"{major}.{minor}.{patch}"
        return f"{base}-{build}" if build else base
    return ""


def parse_manifest(manifest_path: Path, *, pack_root: Path) -> SubMod:
    """Parse a single SMAPI manifest.json file into a SubMod DTO."""
    raw_text = manifest_path.read_text(encoding="utf-8-sig", errors="replace")
    parsed = json.loads(strip_json_comments_and_trailing_commas(raw_text))
    if not isinstance(parsed, dict):
        raise ValueError(f"Expected JSON object in {manifest_path}")

    unique_id = str(_ci_get(parsed, "UniqueID", "") or "").strip()
    name = str(_ci_get(parsed, "Name", "") or manifest_path.parent.name).strip()
    if not unique_id:
        unique_id = re.sub(r"\s+", ".", name)

    deps: list[ModDependency] = []
    raw_deps = _ci_get(parsed, "Dependencies")
    if isinstance(raw_deps, list):
        for entry in raw_deps:
            if not isinstance(entry, dict):
                continue
            dep_id = str(_ci_get(entry, "UniqueID", "") or "").strip()
            if not dep_id:
                continue
            is_required_raw = _ci_get(entry, "IsRequired", True)
            is_required = True if is_required_raw is None else bool(is_required_raw)
            min_ver = _ci_get(entry, "MinimumVersion")
            deps.append(
                ModDependency(
                    unique_id=dep_id,
                    is_required=is_required,
                    minimum_version=str(min_ver) if min_ver else None,
                )
            )

    content_pack_for = _ci_get(parsed, "ContentPackFor")
    if isinstance(content_pack_for, dict):
        cp_id = str(_ci_get(content_pack_for, "UniqueID", "") or "").strip()
        if cp_id and not any(d.unique_id.lower() == cp_id.lower() for d in deps):
            min_ver = _ci_get(content_pack_for, "MinimumVersion")
            deps.append(
                ModDependency(
                    unique_id=cp_id,
                    is_required=True,
                    minimum_version=str(min_ver) if min_ver else None,
                )
            )

    rel = manifest_path.parent.relative_to(pack_root)
    return SubMod(
        unique_id=unique_id,
        name=name,
        version=_format_version(_ci_get(parsed, "Version", "")),
        author=str(_ci_get(parsed, "Author", "") or "").strip(),
        description=str(_ci_get(parsed, "Description", "") or "").strip(),
        relative_path="." if str(rel) == "." else rel.as_posix(),
        dependencies=deps,
    )


def find_manifests_in_dir(root: Path) -> list[Path]:
    """Find all manifest.json files under root, ignoring dot-prefixed folders and __MACOSX."""
    manifests: list[Path] = []
    for current, dirs, files in os.walk(root):
        dirs[:] = sorted(d for d in dirs if not d.startswith(".") and d not in IGNORED_DIR_NAMES)
        for fname in files:
            if fname.lower() == "manifest.json":
                manifests.append(Path(current) / fname)
                break
    return manifests


def scan_pack_dir(pack_dir: Path) -> ModPack | None:
    """Inspect a top-level mod pack folder into a single toggleable ModPack."""
    manifest_paths = find_manifests_in_dir(pack_dir)
    sub_mods: list[SubMod] = []
    for path in manifest_paths:
        try:
            sub_mods.append(parse_manifest(path, pack_root=pack_dir))
        except Exception:
            continue

    if not sub_mods:
        return None

    # Prefer a manifest directly at the pack root if present, otherwise shortest path.
    primary = min(
        sub_mods,
        key=lambda m: (0 if m.relative_path == "." else len(m.relative_path), m.name.lower()),
    )
    display_name = primary.name if len(sub_mods) == 1 else pack_dir.name
    unique_ids = list(dict.fromkeys(m.unique_id for m in sub_mods))

    return ModPack(
        id=pack_dir.name,
        folder_name=pack_dir.name,
        name=display_name,
        version=primary.version,
        author=primary.author,
        description=primary.description,
        unique_ids=unique_ids,
        sub_mods=sub_mods,
    )


def scan_library(library_dir: Path) -> list[ModPack]:
    """Scan all top-level mod packs inside library/ sorted by display name."""
    if not library_dir.is_dir():
        return []
    packs: list[ModPack] = []
    for entry in sorted(library_dir.iterdir(), key=lambda p: p.name.lower()):
        if not entry.is_dir() or entry.name.startswith(".") or entry.name in IGNORED_DIR_NAMES:
            continue
        pack = scan_pack_dir(entry)
        if pack is not None:
            packs.append(pack)
    packs.sort(key=lambda p: p.name.lower())
    return packs


def count_importable_default_mods(default_mods_dir: Path | None) -> int:
    """Count non-builtin top-level mod packs currently in Stardew's default Mods/ folder."""
    if default_mods_dir is None or not default_mods_dir.is_dir():
        return 0
    count = 0
    for entry in default_mods_dir.iterdir():
        if (
            not entry.is_dir()
            or entry.name.startswith(".")
            or entry.name in IGNORED_DIR_NAMES
            or entry.name in SMAPI_BUILTIN_FOLDERS
        ):
            continue
        if find_manifests_in_dir(entry):
            count += 1
    return count
