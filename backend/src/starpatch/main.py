"""Application entrypoint launching the compact pywebview desktop shell."""

from __future__ import annotations

import os
from pathlib import Path
from typing import Any

import webview
from webview.dom import DOMEventHandler

from starpatch.bridge import ApiBridge, EventEmitter
from starpatch.platform import get_platform_adapter


def _resolve_frontend_url() -> str:
    dev_url = os.environ.get("STARPATCH_DEV_URL")
    if dev_url:
        return dev_url

    repo_root = Path(__file__).resolve().parents[3]
    dist_index = repo_root / "frontend" / "dist" / "index.html"
    if not dist_index.exists():
        raise FileNotFoundError(
            f"Frontend build not found at {dist_index}. Run `make build` or start with `make dev`."
        )
    return dist_index.as_uri()


def _bind_file_drop(window: Any, events: EventEmitter) -> None:
    """Capture OS Finder drops via pywebview DOM events and forward full paths to React."""

    def _on_drop(event: dict[str, Any]) -> None:
        files = event.get("dataTransfer", {}).get("files", [])
        paths = [
            str(item["pywebviewFullPath"])
            for item in files
            if isinstance(item, dict) and item.get("pywebviewFullPath")
        ]
        if paths:
            events.emit("files_dropped", {"paths": paths})

    window.dom.document.events.drop += DOMEventHandler(_on_drop, prevent_default=True)


def _about_url(base_url: str) -> str:
    separator = "&" if "?" in base_url else "?"
    return f"{base_url}{separator}window=about"


def main() -> None:
    platform = get_platform_adapter()
    events = EventEmitter()
    url = _resolve_frontend_url()
    debug = bool(os.environ.get("STARPATCH_DEV_URL"))
    use_custom_chrome = platform.uses_custom_traffic_lights()

    bridge: ApiBridge

    def _create_about_window() -> Any:
        return webview.create_window(
            title="About Starpatch",
            url=_about_url(url),
            js_api=bridge,
            width=360,
            height=440,
            resizable=False,
            hidden=True,
            frameless=use_custom_chrome,
            easy_drag=False,
            shadow=True,
            text_select=False,
        )

    bridge = ApiBridge(
        platform=platform,
        events=events,
        about_window_factory=_create_about_window,
    )

    window = webview.create_window(
        title="Starpatch",
        url=url,
        js_api=bridge,
        width=620,
        height=740,
        min_size=(500, 600),
        frameless=use_custom_chrome,
        easy_drag=False,
        shadow=True,
        text_select=False,
    )
    if window is not None:
        events.attach(window)

        def _on_before_show(window: Any) -> None:
            platform.configure_native_window(window)
            bridge._attach_window(window)

        def _on_loaded(window: Any) -> None:
            _bind_file_drop(window, events)

        window.events.before_show += _on_before_show
        window.events.loaded += _on_loaded

    webview.start(debug=debug)


if __name__ == "__main__":
    main()
