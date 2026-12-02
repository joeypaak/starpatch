"""Native file drops forward full paths, not browser-only file names."""

from __future__ import annotations

from types import SimpleNamespace
from typing import Self
from unittest.mock import Mock

import pytest
from webview.dom import DOMEventHandler

from starpatch.main import _bind_file_drop


class _DropEvent:
    def __init__(self) -> None:
        self.handlers: list[DOMEventHandler] = []

    def __iadd__(self, handler: DOMEventHandler) -> Self:
        self.handlers.append(handler)
        return self


def test_native_drop_forwards_archive_and_folder_full_paths() -> None:
    drop = _DropEvent()
    window = SimpleNamespace(
        dom=SimpleNamespace(document=SimpleNamespace(events=SimpleNamespace(drop=drop)))
    )
    events = Mock()
    _bind_file_drop(window, events)

    assert len(drop.handlers) == 1
    assert drop.handlers[0].prevent_default is True
    drop.handlers[0].callback(
        {
            "dataTransfer": {
                "files": [
                    {"name": "mod.zip", "pywebviewFullPath": "/Downloads/mod.zip"},
                    {"name": "Mod Folder", "pywebviewFullPath": "/Downloads/Mod Folder"},
                    {"name": "browser-only.zip"},
                ]
            }
        }
    )
    events.emit.assert_called_once_with(
        "files_dropped", {"paths": ["/Downloads/mod.zip", "/Downloads/Mod Folder"]}
    )


@pytest.mark.parametrize("event", [{}, {"dataTransfer": {"files": []}}])
def test_non_file_drop_does_not_emit_import_event(event: dict) -> None:
    drop = _DropEvent()
    window = SimpleNamespace(
        dom=SimpleNamespace(document=SimpleNamespace(events=SimpleNamespace(drop=drop)))
    )
    events = Mock()
    _bind_file_drop(window, events)

    drop.handlers[0].callback(event)

    events.emit.assert_not_called()
