import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { expect, it, vi } from "vitest";
import { getAppState, launchProfile, selectProfile, subscribeBackendEvents } from "./client";

vi.mock("@tauri-apps/api/core", () => ({ isTauri: () => true, invoke: vi.fn() }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn() }));

it("keeps profile selection local and blocks launch in the Rust preview", async () => {
  vi.mocked(invoke).mockResolvedValue({ ok: true, data: { active_profile_id: "farm" } });
  await selectProfile("farm");
  await expect(getAppState()).resolves.toEqual({ active_profile_id: "farm" });
  expect(invoke).toHaveBeenLastCalledWith("get_app_state", { selected: "farm" });
  await expect(launchProfile()).rejects.toMatchObject({ code: "NOT_MIGRATED" });
  expect(invoke).toHaveBeenCalledTimes(2);
});

it("unsubscribes even if the component unmounts before listen resolves", async () => {
  const stop = vi.fn();
  vi.mocked(listen).mockResolvedValue(stop);
  const unsubscribe = subscribeBackendEvents(vi.fn());
  unsubscribe();
  await vi.waitFor(() => expect(stop).toHaveBeenCalledOnce());
});
