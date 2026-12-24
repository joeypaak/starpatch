// Import this first in a test that renders the app. It replaces Go: calls go to
// window.mockDesktop instead, by the name of the Go method.
import { vi } from "vitest";

type Methods = Record<string, (...args: never[]) => Promise<unknown>>;

declare global {
  interface Window {
    mockDesktop?: {
      /** Methods of app.Service and desktop.Windows. */
      api: Methods;
      /** Methods of the window itself, from Wails' runtime. */
      window?: Methods;
    };
  }
}

/** An error as Wails passes it on when Go returns an app.Error. */
export function backendError(code: string, message: string): Error {
  return Object.assign(new Error(message), { name: "RuntimeError", cause: { code, message } });
}

const { fakeMethods } = vi.hoisted(() => ({
  /** Has the methods of the real module, so that a typo in a name fails. */
  fakeMethods: (real: object) =>
    Object.fromEntries(
      Object.keys(real).map((name) => [
        name,
        async (...args: unknown[]) => {
          const method = window.mockDesktop?.api[name] as ((...a: unknown[]) => unknown) | undefined;
          if (!method) throw new Error(`Backend method not found: ${name}`);
          return method(...args);
        },
      ]),
    ),
}));

vi.mock(
  "../../bindings/github.com/joeypaak/starpatch/internal/app/service",
  async (importOriginal) => fakeMethods(await importOriginal<object>()),
);
vi.mock(
  "../../bindings/github.com/joeypaak/starpatch/internal/desktop/windows",
  async (importOriginal) => fakeMethods(await importOriginal<object>()),
);

// The real one starts listening to the page as soon as it is imported, with
// functions that the tests' pretend browser doesn't have.
vi.mock("@wailsio/runtime", () => ({
  Call: {},
  CancellablePromise: Promise,
  Create: {},
  Events: {
    On: (name: string, callback: (event: { data: unknown }) => void) => {
      const handler = (event: Event) => callback({ data: (event as CustomEvent).detail });
      window.addEventListener(name, handler);
      return () => window.removeEventListener(name, handler);
    },
  },
  Window: new Proxy({}, {
    get: (_, name: string) => async (...args: never[]) => window.mockDesktop?.window?.[name]?.(...args),
  }),
}));
