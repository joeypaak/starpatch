import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { ApiResponse, BackendEvent } from "./types";

export class BridgeError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "BridgeError";
    this.code = code;
  }
}

export async function invokeCommand<T>(command: string, ...args: unknown[]): Promise<T> {
  let response: ApiResponse<T>;
  try {
    response = await invoke<ApiResponse<T>>(command, { args });
  } catch (error) {
    throw new BridgeError("IPC_FAILED", String(error));
  }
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
  let active = true;
  const ready = listen<BackendEvent>("starpatch:event", ({ payload }) => {
    if (active) listener(payload);
  }).catch((error) => console.error("Backend event subscription failed", error));
  return () => {
    active = false;
    void ready.then((stop) => stop?.());
  };
}
