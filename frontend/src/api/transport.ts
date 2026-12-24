// The bridge between the React UI and Go. Together with client.ts, this is the
// only place that knows about Wails.
import { Events } from "@wailsio/runtime";
import type { ApiErrorDetail, BackendEvent } from "./types";

export class BridgeError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "BridgeError";
    this.code = code;
  }
}

/**
 * Waits for a call to Go. If Go returned an app.Error, Wails puts its code and
 * message in the "cause" of the JavaScript error. Other errors come from Wails
 * itself, for example when the method doesn't exist.
 *
 * The generated types have `string` where ours have "light" | "dark" and so on,
 * so the caller says which of our types the answer is.
 */
export async function call<T>(result: Promise<unknown>): Promise<T> {
  try {
    return (await result) as T;
  } catch (error) {
    const cause = error instanceof Error ? (error.cause as Partial<ApiErrorDetail> | null) : null;
    if (typeof cause?.code === "string" && typeof cause.message === "string") {
      throw new BridgeError(cause.code, cause.message);
    }
    throw new BridgeError("IPC_FAILED", error instanceof Error ? error.message : String(error));
  }
}

/** Calls listener for every event from Go, until the returned function is called. */
export function subscribeBackendEvents(listener: (event: BackendEvent) => void): () => void {
  return Events.On("starpatch:event", (event: { data: BackendEvent }) => listener(event.data));
}
