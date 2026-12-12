import "@/test/mockDesktop";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BridgeError, getAppStatus, subscribeBackendEvents, type AppStatus } from "./client";

const sampleStatus: AppStatus = {
  app_version: "0.1.0",
  platform: "macos",
  app_data_dir: "/Users/test/Library/Application Support/Starpatch",
  library_dir: "/Users/test/Library/Application Support/Starpatch/library",
  staging_dir: "/Users/test/Library/Application Support/Starpatch/staging",
  game_found: true,
  game_dir: "/Users/test/Steam/Stardew Valley/Contents/MacOS",
  game_source: "steam",
  smapi_installed: true,
  smapi_path: "/Users/test/Steam/Stardew Valley/Contents/MacOS/StardewModdingAPI",
  vanilla_executable: "/Users/test/Steam/Stardew Valley/Contents/MacOS/StardewValley-original",
  smapi_log_path: "/Users/test/.config/StardewValley/ErrorLogs/SMAPI-latest.txt",
  use_custom_traffic_lights: true,
};

afterEach(() => {
  delete window.mockDesktop;
});

describe("api client", () => {
  it("unwraps ok responses from Tauri bridge", async () => {
    window.mockDesktop = {
      api: {
        get_app_status: vi.fn().mockResolvedValue({ ok: true, data: sampleStatus }),
      },
    };

    await expect(getAppStatus()).resolves.toEqual(sampleStatus);
  });

  it("throws BridgeError on backend error envelopes", async () => {
    window.mockDesktop = {
      api: {
        get_app_status: vi.fn().mockResolvedValue({
          ok: false,
          error: { code: "STATUS_DETECTION_FAILED", message: "boom" },
        }),
      },
    };

    await expect(getAppStatus()).rejects.toThrow(BridgeError);
  });

  it("receives starpatch:event notifications", () => {
    const handler = vi.fn();
    const unsubscribe = subscribeBackendEvents(handler);

    window.dispatchEvent(
      new CustomEvent("starpatch:event", {
        detail: { type: "game_exited", payload: { exit_code: 0 } },
      }),
    );

    expect(handler).toHaveBeenCalledWith({
      type: "game_exited",
      payload: { exit_code: 0 },
    });
    unsubscribe();
  });
});
