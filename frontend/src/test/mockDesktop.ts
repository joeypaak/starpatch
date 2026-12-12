import { vi } from "vitest";

declare global {
  interface Window {
    mockDesktop?: { api: Record<string, (...args: unknown[]) => Promise<unknown>> };
  }
}

vi.mock("@tauri-apps/api/core", () => ({
  invoke: async (command: string, { args }: { args: unknown[] }) => {
    const method = window.mockDesktop?.api[command];
    return method
      ? method(...args)
      : { ok: false, error: { code: "UNKNOWN_COMMAND", message: `Backend command not found: ${command}` } };
  },
}));

vi.mock("@tauri-apps/api/event", () => ({
  listen: async (name: string, callback: (event: { payload: unknown }) => void) => {
    const handler = (event: Event) => callback({ payload: (event as CustomEvent).detail });
    window.addEventListener(name, handler);
    return () => window.removeEventListener(name, handler);
  },
}));
