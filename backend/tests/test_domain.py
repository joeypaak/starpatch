"""Unit tests for pure domain logic: stores, JSON5 manifests, dependencies, import, staging."""

from __future__ import annotations

import json
import zipfile
from pathlib import Path

import pytest

from starpatch.domain.dependencies import find_missing_dependencies
from starpatch.domain.importer import import_mod_sources
from starpatch.domain.manifest import (
    parse_manifest,
    scan_library,
    strip_json_comments_and_trailing_commas,
)
from starpatch.domain.models import DEFAULT_MODDED_PROFILE_ID, VANILLA_PROFILE_ID
from starpatch.domain.staging import rebuild_staging
from starpatch.domain.store import ProfilesStore, SettingsStore


def _write_manifest(folder: Path, data: dict[str, object]) -> None:
    folder.mkdir(parents=True, exist_ok=True)
    (folder / "manifest.json").write_text(json.dumps(data), encoding="utf-8")


def test_strip_json5_comments_and_trailing_commas_preserves_urls() -> None:
    raw = """\ufeff{
      // line comment
      "Name": "Cool Mod",
      "UpdateKeys": ["https://example.com//keep"], /* block comment */
      "Dependencies": [
        { "UniqueID": "Pathoschild.ContentPatcher", },
      ],
    }"""
    parsed = json.loads(strip_json_comments_and_trailing_commas(raw))
    assert parsed["Name"] == "Cool Mod"
    assert parsed["UpdateKeys"] == ["https://example.com//keep"]
    assert parsed["Dependencies"][0]["UniqueID"] == "Pathoschild.ContentPatcher"


def test_scan_library_handles_multi_mod_pack_and_content_pack_dependency(tmp_path: Path) -> None:
    pack = tmp_path / "Stardew Valley Expanded"
    _write_manifest(
        pack / "[CP] SVE",
        {
            "Name": "SVE Content",
            "Author": "FlashShifter",
            "Version": "1.15.0",
            "UniqueID": "FlashShifter.StardewValleyExpandedCP",
            "ContentPackFor": {"UniqueID": "Pathoschild.ContentPatcher"},
        },
    )
    _write_manifest(
        pack / "StardewValleyExpanded",
        {
            "Name": "SVE Code",
            "Author": "FlashShifter",
            "Version": "1.15.0",
            "UniqueID": "FlashShifter.StardewValleyExpandedCode",
            "Dependencies": [{"UniqueID": "spacechase0.SpaceCore", "IsRequired": True}],
        },
    )

    packs = scan_library(tmp_path)
    assert len(packs) == 1
    assert packs[0].name == "Stardew Valley Expanded"
    assert len(packs[0].sub_mods) == 2
    assert set(packs[0].unique_ids) == {
        "FlashShifter.StardewValleyExpandedCP",
        "FlashShifter.StardewValleyExpandedCode",
    }

    parsed_cp = parse_manifest(pack / "[CP] SVE" / "manifest.json", pack_root=pack)
    assert any(d.unique_id == "Pathoschild.ContentPatcher" for d in parsed_cp.dependencies)


def test_profiles_store_protects_vanilla_and_supports_crud(tmp_path: Path) -> None:
    store = ProfilesStore(tmp_path / "profiles.json")
    initial = store.load()
    assert initial.profiles[0].id == VANILLA_PROFILE_ID
    assert initial.profiles[0].is_builtin is True
    assert initial.active_profile_id == DEFAULT_MODDED_PROFILE_ID

    with pytest.raises(ValueError):
        store.rename(VANILLA_PROFILE_ID, "Renamed")
    with pytest.raises(ValueError):
        store.delete(VANILLA_PROFILE_ID)
    with pytest.raises(ValueError):
        store.set_mod_enabled(VANILLA_PROFILE_ID, "SomeMod", True)

    updated, created = store.create("Co-op Farm", emoji="🌾")
    assert updated.active_profile_id == created.id
    assert created.emoji == "🌾"
    store.set_mod_enabled(created.id, "ContentPatcher", True)

    dup_data, dup_profile = store.duplicate(created.id)
    assert dup_profile.enabled_mod_ids == ["ContentPatcher"]
    assert dup_profile.emoji == "🌾"
    assert dup_data.active_profile_id == dup_profile.id

    # Set and clear emoji on both user profiles and built-in Vanilla
    after_vanilla_emoji = store.set_emoji(VANILLA_PROFILE_ID, "⭐")
    vanilla_profile = next(p for p in after_vanilla_emoji.profiles if p.id == VANILLA_PROFILE_ID)
    assert vanilla_profile.emoji == "⭐"
    assert store.load().vanilla_emoji == "⭐"

    after_clear = store.set_emoji(created.id, "   ")
    cleared_profile = next(p for p in after_clear.profiles if p.id == created.id)
    assert cleared_profile.emoji is None

    after_delete = store.delete(dup_profile.id)
    assert all(p.id != dup_profile.id for p in after_delete.profiles)


def test_settings_store_persists_theme_language_and_menu_bar(tmp_path: Path) -> None:
    store = SettingsStore(tmp_path / "settings.json")
    initial = store.load()
    assert initial.theme == "system"
    assert initial.color_scheme == "rosepine"

    saved = store.update(
        theme="dark", color_scheme="everforest", language="ko", show_in_menu_bar=True
    )
    assert saved.theme == "dark"
    assert saved.color_scheme == "everforest"
    assert saved.language == "ko"
    assert saved.show_in_menu_bar is True
    assert store.load() == saved

    # Legacy settings.json without color_scheme defaults to rosepine.
    legacy_path = tmp_path / "legacy-settings.json"
    legacy_path.write_text(
        json.dumps({"schema_version": 1, "theme": "light", "language": "en"}),
        encoding="utf-8",
    )
    legacy_loaded = SettingsStore(legacy_path).load()
    assert legacy_loaded.color_scheme == "rosepine"
    assert legacy_loaded.theme == "light"


def test_profile_order_persists_including_vanilla_without_changing_selection(
    tmp_path: Path,
) -> None:
    path = tmp_path / "profiles.json"
    store = ProfilesStore(path)
    _, created = store.create("Co-op Farm", ["ContentPatcher"])
    before = store.load()
    ids = [created.id, DEFAULT_MODDED_PROFILE_ID, VANILLA_PROFILE_ID]

    reordered = store.reorder(ids)

    assert [p.id for p in reordered.profiles] == ids
    assert reordered.active_profile_id == before.active_profile_id
    assert {p.id: p for p in reordered.profiles} == {p.id: p for p in before.profiles}
    assert ProfilesStore(path).load() == reordered
    persisted = json.loads(path.read_text())
    assert persisted["profile_order"] == ids
    assert all(p["id"] != VANILLA_PROFILE_ID for p in persisted["profiles"])

    store.select(VANILLA_PROFILE_ID)
    store.rename(created.id, "Renamed Farm")
    store.set_mod_enabled(created.id, "SpaceCore", True)
    assert [p.id for p in store.load().profiles] == ids
    _, duplicate = store.duplicate(created.id)
    assert [p.id for p in store.load().profiles] == [*ids, duplicate.id]
    store.select(created.id)
    store.delete(created.id)
    assert [p.id for p in store.load().profiles] == [*ids[1:], duplicate.id]
    assert store.load().active_profile_id == DEFAULT_MODDED_PROFILE_ID
    with pytest.raises(ValueError):
        store.rename(VANILLA_PROFILE_ID, "Still protected")


@pytest.mark.parametrize(
    "ids",
    [
        [],
        [VANILLA_PROFILE_ID],
        [VANILLA_PROFILE_ID, VANILLA_PROFILE_ID],
        [VANILLA_PROFILE_ID, "unknown"],
        [VANILLA_PROFILE_ID, DEFAULT_MODDED_PROFILE_ID, "unknown"],
    ],
)
def test_profile_reorder_rejects_invalid_orders_without_writing(
    tmp_path: Path, ids: list[str]
) -> None:
    store = ProfilesStore(tmp_path / "profiles.json")
    initial = store.save(store.load())
    contents = store.path.read_bytes()

    with pytest.raises(ValueError, match="exactly once"):
        store.reorder(ids)

    assert store.path.read_bytes() == contents
    assert store.load() == initial


def test_profile_order_loads_legacy_files_and_upgrades_on_save(tmp_path: Path) -> None:
    path = tmp_path / "profiles.json"
    path.write_text(
        json.dumps(
            {
                "schema_version": 1,
                "active_profile_id": "farm",
                "profiles": [
                    {"id": "modded", "name": "Modded", "enabled_mod_ids": []},
                    {"id": "farm", "name": "Farm", "enabled_mod_ids": ["ContentPatcher"]},
                ],
            }
        )
    )
    store = ProfilesStore(path)
    assert [p.id for p in store.load().profiles] == ["vanilla", "modded", "farm"]

    store.reorder(["farm", "vanilla", "modded"])

    assert [p.id for p in ProfilesStore(path).load().profiles] == ["farm", "vanilla", "modded"]
    assert store.load().active_profile_id == "farm"


def test_missing_dependencies_and_staging_symlinks(tmp_path: Path) -> None:
    library = tmp_path / "library"
    _write_manifest(
        library / "ContentPatcher",
        {"Name": "Content Patcher", "UniqueID": "Pathoschild.ContentPatcher", "Version": "2.0.0"},
    )
    _write_manifest(
        library / "SeasonalOutfits",
        {
            "Name": "Seasonal Outfits",
            "UniqueID": "Poltergeister.SeasonalOutfits",
            "Version": "1.0.0",
            "ContentPackFor": {"UniqueID": "Pathoschild.ContentPatcher"},
        },
    )

    store = ProfilesStore(tmp_path / "profiles.json")
    data = store.set_mod_enabled(DEFAULT_MODDED_PROFILE_ID, "SeasonalOutfits", True)
    modded = next(p for p in data.profiles if p.id == DEFAULT_MODDED_PROFILE_ID)
    mods = scan_library(library)

    missing = find_missing_dependencies(modded, mods)
    assert len(missing) == 1
    assert missing[0].required_unique_id == "Pathoschild.ContentPatcher"
    assert missing[0].available_mod_id == "ContentPatcher"

    default_mods = tmp_path / "GameMods"
    (default_mods / "ConsoleCommands").mkdir(parents=True)
    (default_mods / "SaveBackup").mkdir(parents=True)

    staging = rebuild_staging(
        profile=modded,
        library_dir=library,
        staging_dir=tmp_path / "staging",
        default_mods_dir=default_mods,
        include_smapi_builtins=True,
    )
    assert (staging / "SeasonalOutfits").is_symlink()
    assert (staging / "ConsoleCommands").is_symlink()
    assert (staging / "SaveBackup").is_symlink()
    assert not (staging / "ContentPatcher").exists()


def test_importer_copies_zip_detects_conflict_and_replaces(tmp_path: Path) -> None:
    library = tmp_path / "library"
    zip_v1 = tmp_path / "CoolMod-1.0.zip"
    with zipfile.ZipFile(zip_v1, "w") as zf:
        zf.writestr(
            "CoolMod/manifest.json",
            json.dumps({"Name": "Cool Mod", "UniqueID": "Author.CoolMod", "Version": "1.0.0"}),
        )

    def _extract(archive: Path, dest: Path) -> None:
        with zipfile.ZipFile(archive) as zf:
            zf.extractall(dest)

    first = import_mod_sources([zip_v1], library_dir=library, extract_archive=_extract)
    assert len(first.imported) == 1
    assert first.imported[0].version == "1.0.0"
    assert zip_v1.exists()  # original untouched

    zip_v2 = tmp_path / "CoolMod-2.0.zip"
    with zipfile.ZipFile(zip_v2, "w") as zf:
        zf.writestr(
            "CoolMod/manifest.json",
            json.dumps({"Name": "Cool Mod", "UniqueID": "Author.CoolMod", "Version": "2.0.0"}),
        )

    conflict = import_mod_sources([zip_v2], library_dir=library, extract_archive=_extract)
    assert len(conflict.conflicts) == 1
    assert conflict.conflicts[0].existing_mod_id == "CoolMod"

    replaced_calls: list[tuple[str, str]] = []
    replaced = import_mod_sources(
        [zip_v2],
        library_dir=library,
        extract_archive=_extract,
        replace_existing=True,
        on_pack_replaced=lambda old, new: replaced_calls.append((old, new)),
    )
    assert len(replaced.replaced) == 1
    assert replaced.replaced[0].version == "2.0.0"
    assert replaced_calls == [("CoolMod", "CoolMod")]
