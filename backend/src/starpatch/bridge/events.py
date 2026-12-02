"""Backend-to-frontend event bus matching Tauri's emit/listen pattern."""

from __future__ import annotations

import json
from typing import Any, Protocol


class JsEvaluator(Protocol):
    """Minimal subset of pywebview.Window needed for pushing events."""

    def evaluate_js(self, script: str) -> Any: ...


class EventEmitter:
    """Pushes typed CustomEvents into the webview window."""

    def __init__(self) -> None:
        self._window: JsEvaluator | None = None

    def attach(self, window: JsEvaluator) -> None:
        self._window = window

    def emit(self, event_type: str, payload: dict[str, Any]) -> None:
        if self._window is None:
            return
        detail_json = json.dumps({"type": event_type, "payload": payload})
        script = (
            'window.dispatchEvent(new CustomEvent("starpatch:event", '
            f"{{ detail: {detail_json} }}));"
        )
        self._window.evaluate_js(script)
