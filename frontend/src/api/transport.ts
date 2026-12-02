import type { ApiResponse, BackendEvent } from "./types";

/**
 * Sole IPC transport adapter for the frontend.
 * When migrating to Tauri + Rust, swap this module to `@tauri-apps/api/core` invoke()
 * and `@tauri-apps/api/event` listen() without touching React components or stores.
 */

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

export async function invokeCommand<T>(command: string, ...args: unknown[]): Promise<T> {
  const api = await waitForBridge();
  const fn = api[command];
  if (typeof fn !== "function") {
    throw new BridgeError("UNKNOWN_COMMAND", `Backend command not found: ${command}`);
  }

  const response = (await fn(...args)) as ApiResponse<T>;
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
  const handler = (raw: Event) => {
    const detail = (raw as CustomEvent<BackendEvent>).detail;
    if (detail && typeof detail.type === "string") {
      listener(detail);
    }
  };
  window.addEventListener("starpatch:event", handler);
  return () => window.removeEventListener("starpatch:event", handler);
}
