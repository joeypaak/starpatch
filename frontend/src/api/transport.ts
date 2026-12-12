import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { ApiResponse, BackendEvent } from "./types";

type BridgeMethods = Record<string, (...args: unknown[]) => Promise<unknown>>;

declare global {
  interface Window {
    pywebview?: {
      api?: BridgeMethods;
    };
  }
}

export class BridgeError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "BridgeError";
    this.code = code;
  }
}

const BRIDGE_READY_TIMEOUT_MS = 1500;

async function waitForBridge(): Promise<BridgeMethods> {
  if (window.pywebview?.api) {
    return window.pywebview.api;
  }

  return new Promise<BridgeMethods>((resolve, reject) => {
    const timer = window.setTimeout(() => {
      window.removeEventListener("pywebviewready", onReady);
      reject(
        new BridgeError(
          "BRIDGE_UNAVAILABLE",
          "Desktop bridge not detected. Launch Starpatch via `make dev` to connect to Python.",
        ),
      );
    }, BRIDGE_READY_TIMEOUT_MS);

    function onReady() {
      window.clearTimeout(timer);
      window.removeEventListener("pywebviewready", onReady);
      if (window.pywebview?.api) {
        resolve(window.pywebview.api);
      } else {
        reject(new BridgeError("BRIDGE_UNAVAILABLE", "pywebview ready fired without api object."));
      }
    }

    window.addEventListener("pywebviewready", onReady);
  });
}

async function callPython(command: string, args: unknown[]) {
  const api = await waitForBridge();
  const fn = api[command];
  if (typeof fn !== "function") {
    throw new BridgeError("UNKNOWN_COMMAND", `Backend command not found: ${command}`);
  }

  return fn(...args);
}

// Preview selections last until the webview reloads. Never write profiles.json.
let selected: string | undefined;

async function callTauri(command: string, args: unknown[]) {
  try {
    switch (command) {
      case "get_app_status":
      case "window_toggle_zoom":
        return await invoke(command);
      case "get_app_state":
        return await invoke(command, { selected: selected ?? null });
      case "select_profile": {
        const result = await invoke<ApiResponse<unknown>>("get_app_state", { selected: args[0] });
        if (result.ok) selected = String(args[0]);
        return result;
      }
      default:
        throw new BridgeError(
          "NOT_MIGRATED",
          `${command} is unavailable in the read-only Rust preview. Use make dev for full functionality.`,
        );
    }
  } catch (error) {
    if (error instanceof BridgeError) throw error;
    throw new BridgeError("IPC_FAILED", String(error));
  }
}

export async function invokeCommand<T>(command: string, ...args: unknown[]): Promise<T> {
  const call = isTauri() ? callTauri : callPython;
  const response = (await call(command, args)) as ApiResponse<T>;
  if (!response || typeof response.ok !== "boolean") {
    throw new BridgeError("INVALID_RESPONSE", `Malformed response from command: ${command}`);
  }
  if (!response.ok) {
    throw new BridgeError(response.error.code, response.error.message);
  }
  return response.data;
}

export function subscribeBackendEvents(
  listener: (event: BackendEvent) => void,
): () => void {
  if (isTauri()) {
    let active = true;
    const ready = listen<BackendEvent>("starpatch:event", ({ payload }) => {
      if (active) listener(payload);
    }).catch((error) => console.error("Backend event subscription failed", error));
    return () => {
      active = false;
      void ready.then((stop) => stop?.());
    };
  }
  const handler = (raw: Event) => {
    const detail = (raw as CustomEvent<BackendEvent>).detail;
    if (detail && typeof detail.type === "string") {
      listener(detail);
    }
  };
  window.addEventListener("starpatch:event", handler);
  return () => window.removeEventListener("starpatch:event", handler);
}
