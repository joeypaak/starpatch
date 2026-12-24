import { backendError } from "@/test/mockDesktop";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  BridgeError,
  colorTitlebar,
  getAppState,
  launchProfile,
  selectProfile,
  setProfileEmoji,
  subscribeBackendEvents,
} from "./client";

afterEach(() => {
  delete window.mockDesktop;
});

describe("api client", () => {
  it("returns what Go returns", async () => {
    window.mockDesktop = { api: { GetAppState: async () => ({ mods: [] }) } };
    await expect(getAppState()).resolves.toEqual({ mods: [] });
  });

  it("passes arguments, with empty text instead of nothing", async () => {
    const SelectProfile = vi.fn();
    const LaunchProfile = vi.fn();
    const SetProfileEmoji = vi.fn();
    window.mockDesktop = { api: { SelectProfile, LaunchProfile, SetProfileEmoji } };
    await selectProfile("farm");
    await launchProfile();
    await setProfileEmoji("farm", null);
    expect(SelectProfile).toHaveBeenCalledWith("farm");
    expect(LaunchProfile).toHaveBeenCalledWith("");
    expect(SetProfileEmoji).toHaveBeenCalledWith("farm", "");
  });

  it("splits the color of the title bar into numbers", async () => {
    const ColorTitlebar = vi.fn();
    window.mockDesktop = { api: { ColorTitlebar } };
    await colorTitlebar(true, "rgb(34, 33, 31)");
    expect(ColorTitlebar).toHaveBeenCalledWith(true, 34, 33, 31);
  });

  it("turns an error from Go into a BridgeError with its code", async () => {
    window.mockDesktop = {
      api: { GetAppState: vi.fn().mockRejectedValue(backendError("STATE_LOAD_FAILED", "boom")) },
    };
    const error = await getAppState().catch((e: unknown) => e);
    expect(error).toBeInstanceOf(BridgeError);
    expect(error).toMatchObject({ code: "STATE_LOAD_FAILED", message: "boom" });
  });

  it("gives other errors a code too", async () => {
    window.mockDesktop = { api: {} };
    await expect(getAppState()).rejects.toMatchObject({
      name: "BridgeError",
      code: "IPC_FAILED",
      message: "Backend method not found: GetAppState",
    });
  });

  it("receives starpatch:event notifications until it unsubscribes", () => {
    const handler = vi.fn();
    const unsubscribe = subscribeBackendEvents(handler);
    const event = { type: "game_exited", payload: { exit_code: 0 } };
    const send = () => window.dispatchEvent(new CustomEvent("starpatch:event", { detail: event }));

    send();
    expect(handler).toHaveBeenCalledExactlyOnceWith(event);
    unsubscribe();
    send();
    expect(handler).toHaveBeenCalledOnce();
  });
});
