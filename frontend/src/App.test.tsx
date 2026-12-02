import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { VirtuosoMockContext } from "react-virtuoso";
import { toast } from "sonner";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AppState } from "@/api/client";
import { App } from "@/App";
import { getMessages } from "@/i18n";
import { useAppStore } from "@/store/appStore";

function makeState(overrides?: Partial<AppState>): AppState {
  return {
    status: {
      app_version: "0.1.0",
      platform: "macos",
      app_data_dir: "/tmp/Starpatch",
      library_dir: "/tmp/Starpatch/library",
      staging_dir: "/tmp/Starpatch/staging",
      game_found: true,
      game_dir: "/tmp/Stardew/Contents/MacOS",
      game_source: "steam",
      smapi_installed: true,
      smapi_path: "/tmp/Stardew/Contents/MacOS/StardewModdingAPI",
      vanilla_executable: "/tmp/Stardew/Contents/MacOS/StardewValley-original",
      smapi_log_path: "/tmp/SMAPI-latest.txt",
      use_custom_traffic_lights: true,
    },
    settings: {
      schema_version: 1,
      game_dir_override: null,
      include_smapi_builtins: true,
      theme: "system",
      language: "en",
      show_in_menu_bar: false,
      dismissed_first_run_import: true,
    },
    profiles: [
      { id: "vanilla", name: "Vanilla", is_builtin: true, enabled_mod_ids: [] },
      { id: "modded", name: "Modded", is_builtin: false, enabled_mod_ids: ["ContentPatcher"] },
    ],
    active_profile_id: "modded",
    mods: [
      {
        id: "ContentPatcher",
        folder_name: "ContentPatcher",
        name: "Content Patcher",
        version: "2.4.0",
        author: "Pathoschild",
        description: "Loads content packs.",
        unique_ids: ["Pathoschild.ContentPatcher"],
        sub_mods: [
          {
            unique_id: "Pathoschild.ContentPatcher",
            name: "Content Patcher",
            version: "2.4.0",
            author: "Pathoschild",
            description: "Loads content packs.",
            relative_path: ".",
            dependencies: [],
          },
        ],
      },
    ],
    missing_dependencies: [],
    game_state: { running: false, profile_id: null, pid: null },
    existing_default_mods_count: 0,
    ...overrides,
  };
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.history.replaceState({}, "", "/");
  delete window.pywebview;
  document.documentElement.classList.remove("dark");
  useAppStore.setState({
    state: null,
    activeTab: "main",
    loading: false,
    launching: false,
    installingSmapi: false,
    smapiProgress: null,
    pendingConflicts: [],
    error: null,
  });
});

describe("App", () => {
  it("renders main launcher, switches across all four tabs, and updates settings", async () => {
    const baseState = makeState();
    const updateSettingsMock = vi.fn().mockImplementation(async (patch) => ({
      ok: true,
      data: makeState({
        settings: { ...baseState.settings, ...patch },
      }),
    }));
    const minimizeMock = vi.fn().mockResolvedValue({ ok: true, data: { minimized: true } });
    const openAboutMock = vi
      .fn()
      .mockResolvedValue({ ok: true, data: { opened: true, reused: false } });
    const duplicateProfileMock = vi.fn().mockResolvedValue({ ok: true, data: baseState });
    const selectProfileMock = vi.fn().mockImplementation(async (profileId: string) => ({
      ok: true,
      data: makeState({ active_profile_id: profileId }),
    }));

    window.pywebview = {
      api: {
        get_app_state: vi.fn().mockResolvedValue({ ok: true, data: baseState }),
        update_settings: updateSettingsMock,
        window_minimize: minimizeMock,
        open_about_window: openAboutMock,
        duplicate_profile: duplicateProfileMock,
        select_profile: selectProfileMock,
      },
    };

    render(
      <VirtuosoMockContext.Provider value={{ viewportHeight: 500, itemHeight: 68 }}>
        <App />
      </VirtuosoMockContext.Provider>,
    );

    // Custom traffic lights wired through API bridge
    fireEvent.click(await screen.findByRole("button", { name: /minimize window/i }));
    await waitFor(() => {
      expect(minimizeMock).toHaveBeenCalled();
    });

    // Main page: big play button + profile switcher + full-height bottom tab bar
    const mainPlayButton = await screen.findByRole("button", { name: /launch stardew valley/i });
    expect(mainPlayButton).toBeEnabled();
    expect(mainPlayButton).toHaveClass("size-48", "rounded-full", "border-border", "bg-muted/40");
    expect(mainPlayButton.textContent).toBe("");
    expect(mainPlayButton.querySelector("svg")).toHaveClass("size-10");
    expect(mainPlayButton.querySelector("svg")).not.toHaveClass("ml-1");
    expect(mainPlayButton.parentElement).toHaveClass("items-center", "justify-center");
    expect(screen.getByLabelText("Top profile picker")).toBeInTheDocument();
    expect(screen.getByLabelText("Main profile switcher")).toBeInTheDocument();
    const navTabList = screen.getByRole("tablist");
    expect(navTabList).toHaveClass("group-data-horizontal/tabs:h-20");
    expect(navTabList).not.toHaveClass("group-data-horizontal/tabs:h-8");
    const navIndicator = document.querySelector('[data-slot="nav-indicator"]');
    expect(navIndicator).toBeInTheDocument();
    expect(navIndicator).toHaveStyle({ transform: "translateX(0%)" });

    // Switch to Mods tab, open profile menu by clicking profile pill, and toggle animated mod info disclosure
    fireEvent.click(screen.getByRole("tab", { name: /^mods$/i }));
    expect(await screen.findByPlaceholderText(/search mods/i)).toBeInTheDocument();
    expect(navIndicator).toHaveStyle({ transform: "translateX(100%)" });

    // First click on an unselected profile selects it without opening the actions menu
    fireEvent.click(screen.getByRole("button", { name: /^vanilla\b/i }));
    await waitFor(() => {
      expect(selectProfileMock).toHaveBeenCalledWith("vanilla");
    });
    expect(screen.queryByRole("menuitem", { name: /rename profile/i })).not.toBeInTheDocument();

    // First click on Modded selects it back without opening the menu; second click toggles menu open/closed
    fireEvent.click(screen.getByRole("button", { name: /^modded\b/i }));
    await waitFor(() => {
      expect(selectProfileMock).toHaveBeenCalledWith("modded");
    });
    expect(screen.queryByRole("menuitem", { name: /rename profile/i })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /^modded\b/i }));
    expect(await screen.findByRole("menuitem", { name: /rename profile/i })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: /delete profile/i })).toBeInTheDocument();

    // Clicking the selected profile again toggles the menu closed
    fireEvent.click(screen.getByRole("button", { name: /^modded\b/i }));
    await waitFor(() => {
      expect(screen.queryByRole("menuitem", { name: /rename profile/i })).not.toBeInTheDocument();
    });

    // Re-open and invoke Duplicate
    fireEvent.click(screen.getByRole("button", { name: /^modded\b/i }));
    fireEvent.click(await screen.findByRole("menuitem", { name: /duplicate/i }));
    await waitFor(() => {
      expect(duplicateProfileMock).toHaveBeenCalledWith("modded");
    });

    const modTrigger = await screen.findByRole("button", { name: /content patcher/i });
    expect(modTrigger).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(modTrigger);
    expect(await screen.findByText("Loads content packs.")).toBeInTheDocument();
    expect(modTrigger).toHaveAttribute("aria-expanded", "true");
    expect(document.querySelector('[data-slot="collapsible-content"]')).toBeInTheDocument();
    fireEvent.click(modTrigger);
    await waitFor(() => {
      expect(modTrigger).toHaveAttribute("aria-expanded", "false");
      expect(screen.queryByText("Loads content packs.")).not.toBeInTheDocument();
    });

    // Switch to System tab
    fireEvent.click(screen.getByRole("tab", { name: /^system$/i }));
    expect(await screen.findByText(/detected \(steam\)/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /detected paths/i }));
    expect(await screen.findByText("/tmp/Stardew/Contents/MacOS/StardewModdingAPI")).toBeInTheDocument();

    // Switch to Settings tab and toggle macOS menu bar
    fireEvent.click(screen.getByRole("tab", { name: /^settings$/i }));
    const menuBarSwitch = await screen.findByRole("switch", { name: /show in menu bar/i });
    fireEvent.click(menuBarSwitch);
    await waitFor(() => {
      expect(updateSettingsMock).toHaveBeenCalledWith({ show_in_menu_bar: true });
    });

    // Switch theme to dark and verify shadcn .dark class applies
    fireEvent.click(screen.getByRole("button", { name: /^dark$/i }));
    await waitFor(() => {
      expect(updateSettingsMock).toHaveBeenCalledWith({ theme: "dark" });
      expect(document.documentElement.classList.contains("dark")).toBe(true);
    });

    // Click About button inside Settings to open the About window
    fireEvent.click(screen.getByRole("button", { name: /^about$/i }));
    await waitFor(() => {
      expect(openAboutMock).toHaveBeenCalled();
    });
  });

  it.each(["en", "ko"] as const)(
    "shows three localized running-text rings after launching and clears them on game exit (%s)",
    async (language) => {
      const baseState = makeState({
        settings: { ...makeState().settings, language },
      });
      const runningState = makeState({
        ...baseState,
        game_state: { running: true, profile_id: "modded", pid: 123 },
      });
      const launchMock = vi.fn().mockResolvedValue({ ok: true, data: runningState });
      const t = getMessages(language);
      window.pywebview = {
        api: {
          get_app_state: vi.fn().mockResolvedValue({ ok: true, data: baseState }),
          launch_profile: launchMock,
        },
      };

      const { container } = render(<App />);
      const playButton = await screen.findByRole("button", { name: t.launchGame });
      expect(playButton).toHaveClass("size-48");
      expect(playButton.textContent).toBe("");
      expect(container.querySelector('[data-slot="running-text"]')).not.toBeInTheDocument();
      fireEvent.click(playButton);

      await waitFor(() => expect(playButton).toHaveAccessibleName(t.running));
      expect(playButton).toBeDisabled();
      expect(playButton).toHaveClass("size-16", "rounded-full", "border-border", "bg-muted/40");
      expect(playButton).toHaveClass("disabled:opacity-50");
      expect(playButton).not.toHaveClass("size-48");
      expect(playButton.textContent).toBe("");
      expect(playButton.querySelector("svg")).toHaveClass("size-5");
      const runningText = container.querySelector('[data-slot="running-text"]');
      expect(runningText).toHaveAttribute("aria-hidden", "true");
      expect(runningText?.children).toHaveLength(3);
      expect(playButton.parentElement).toHaveClass("size-48", "items-center", "justify-center");
      expect(playButton.parentElement).toContainElement(runningText as HTMLElement);
      expect(playButton).not.toContainElement(runningText as HTMLElement);
      for (const repeats of [2, 4, 6]) {
        expect(
          within(runningText as HTMLElement).getByText(`${t.running} • `.repeat(repeats).trim()),
        ).toBeInTheDocument();
      }
      expect(screen.getByLabelText("Main profile switcher")).toBeEnabled();
      fireEvent.click(playButton);
      expect(launchMock).toHaveBeenCalledTimes(1);

      act(() => {
        window.dispatchEvent(
          new CustomEvent("starpatch:event", {
            detail: { type: "game_exited", payload: { exit_code: 0 } },
          }),
        );
      });
      await waitFor(() => expect(playButton).toBeEnabled());
      expect(playButton).toHaveAccessibleName(t.launchGame);
      expect(playButton).toHaveClass("size-48");
      expect(playButton.querySelector("svg")).toHaveClass("size-10");
      expect(container.querySelector('[data-slot="running-text"]')).not.toBeInTheDocument();
    },
  );

  it.each(["launching", "game missing", "SMAPI missing"])(
    "does not show running-text rings when disabled because of %s",
    async (reason) => {
      const baseState = makeState();
      const disabledState = makeState({
        status: {
          ...baseState.status,
          game_found: reason !== "game missing",
          smapi_installed: reason !== "SMAPI missing",
        },
      });
      useAppStore.setState({ launching: reason === "launching" });
      const launchMock = vi.fn();
      window.pywebview = {
        api: {
          get_app_state: vi.fn().mockResolvedValue({ ok: true, data: disabledState }),
          launch_profile: launchMock,
        },
      };

      const { container } = render(<App />);
      const playButton = await screen.findByRole("button", { name: /launch stardew valley/i });
      expect(playButton).toBeDisabled();
      expect(playButton).toHaveClass("size-48", "rounded-full", "disabled:opacity-50");
      expect(container.querySelector('[data-slot="running-text"]')).not.toBeInTheDocument();
      fireEvent.click(playButton);
      expect(launchMock).not.toHaveBeenCalled();
    },
  );

  it.each([false, true])(
    "imports dropped archives and folders once and refreshes the Mods library (empty: %s)",
    async (empty) => {
      const sampleMod = makeState().mods[0];
      const baseState = makeState({ mods: empty ? [] : [sampleMod] });
      const newMod = {
        ...sampleMod,
        id: "SeasonalBuildings",
        name: "Seasonal Buildings",
        folder_name: "SeasonalBuildings",
        unique_ids: ["Test.SeasonalBuildings"],
      };
      const importMock = vi.fn().mockResolvedValue({
        ok: true,
        data: {
          result: { imported: [newMod], replaced: [], conflicts: [], errors: [] },
          state: makeState({ mods: [...baseState.mods, newMod] }),
        },
      });
      window.pywebview = {
        api: {
          get_app_state: vi.fn().mockResolvedValue({ ok: true, data: baseState }),
          import_mod_paths: importMock,
        },
      };

      render(
        <VirtuosoMockContext.Provider value={{ viewportHeight: 500, itemHeight: 68 }}>
          <App />
        </VirtuosoMockContext.Provider>,
      );
      await screen.findByRole("button", { name: /launch stardew valley/i });
      fireEvent.click(screen.getByRole("tab", { name: /^mods$/i }));
      const dropArea = screen.getByRole("region", { name: "Mod import drop area" });
      const dataTransfer = {
        types: ["Files"],
        files: [new File(["mod"], "Seasonal Buildings.zip")],
        dropEffect: "none",
      };
      fireEvent.dragEnter(dropArea, { dataTransfer });
      expect(screen.getByText("Drop to import mods")).toBeInTheDocument();
      expect(fireEvent.dragOver(dropArea, { dataTransfer })).toBe(false);
      expect(dataTransfer.dropEffect).toBe("copy");
      fireEvent.drop(dropArea, { dataTransfer });
      expect(screen.queryByText("Drop to import mods")).not.toBeInTheDocument();
      // A browser File has no usable full path. Only the native event starts import.
      expect(importMock).not.toHaveBeenCalled();

      const paths = ["/Downloads/Seasonal Buildings.zip", "/Downloads/[CP] Seasonal Fences"];
      act(() => {
        window.dispatchEvent(new CustomEvent("starpatch:event", {
          detail: { type: "files_dropped", payload: { paths: [...paths, paths[0], "", null] } },
        }));
      });
      await waitFor(() => expect(importMock).toHaveBeenCalledWith(paths, false));
      expect(importMock).toHaveBeenCalledOnce();
      expect(await within(dropArea).findByRole("button", {
        name: /seasonal buildings/i,
      })).toBeInTheDocument();
    },
  );

  it("saves profile order through the bridge and shares it across the strip and pickers", async () => {
    let savedState = makeState();
    const getStateMock = vi.fn().mockImplementation(async () => ({
      ok: true,
      data: savedState,
    }));
    const reorderMock = vi.fn().mockImplementation(async (ids: string[]) => {
      savedState = {
        ...savedState,
        profiles: ids.map((id) => savedState.profiles.find((profile) => profile.id === id)!),
      };
      return { ok: true, data: savedState };
    });
    window.pywebview = {
      api: {
        get_app_state: getStateMock,
        reorder_profiles: reorderMock,
      },
    };
    const { unmount } = render(<App />);
    await screen.findByRole("button", { name: /launch stardew valley/i });
    fireEvent.click(screen.getByRole("tab", { name: /^mods$/i }));

    await act(async () => {
      expect(await useAppStore.getState().reorderProfiles(["modded", "vanilla"]))
        .toEqual({ ok: true });
    });

    expect(reorderMock).toHaveBeenCalledWith(["modded", "vanilla"]);
    const list = screen.getByRole("list", { name: "Profile order" });
    expect(within(list).getAllByRole("listitem").map((item) => item.dataset.profileId))
      .toEqual(["modded", "vanilla"]);
    expect(useAppStore.getState().state?.active_profile_id).toBe("modded");
    fireEvent.click(screen.getByLabelText("Top profile picker"));
    const options = await screen.findAllByRole("option");
    expect(options.map((option) => option.querySelector("span[title]")?.textContent))
      .toEqual(["Modded", "Vanilla"]);

    unmount();
    render(<App />);
    await waitFor(() => expect(getStateMock).toHaveBeenCalledTimes(2));
    const reloaded = screen.getByRole("list", { name: "Profile order" });
    expect(within(reloaded).getAllByRole("listitem").map((item) => item.dataset.profileId))
      .toEqual(["modded", "vanilla"]);
  });

  it("preserves missing-command diagnostics from an older desktop backend", async () => {
    const baseState = makeState();
    window.pywebview = {
      api: {
        get_app_state: vi.fn().mockResolvedValue({ ok: true, data: baseState }),
      },
    };
    render(<App />);
    await screen.findByRole("button", { name: /launch stardew valley/i });

    await act(async () => {
      expect(await useAppStore.getState().reorderProfiles(["modded", "vanilla"])).toEqual({
        ok: false,
        code: "UNKNOWN_COMMAND",
        error: "Backend command not found: reorder_profiles",
      });
    });

    expect(useAppStore.getState().state?.profiles).toEqual(baseState.profiles);
    expect(useAppStore.getState().state?.active_profile_id).toBe(baseState.active_profile_id);
  });

  it("opens Mods for native drops and preserves the replacement confirmation flow", async () => {
    const baseState = makeState();
    const path = "/Downloads/Content Patcher.zip";
    const updatedMod = { ...baseState.mods[0], version: "3.0.0" };
    const importMock = vi.fn()
      .mockResolvedValueOnce({
        ok: true,
        data: {
          result: {
            imported: [],
            replaced: [],
            errors: [],
            conflicts: [{
              source_path: path,
              incoming_name: "Content Patcher",
              existing_mod_id: "ContentPatcher",
              existing_name: "Content Patcher",
              conflicting_unique_ids: ["Pathoschild.ContentPatcher"],
            }],
          },
          state: baseState,
        },
      })
      .mockResolvedValueOnce({
        ok: true,
        data: {
          result: { imported: [], replaced: [updatedMod], conflicts: [], errors: [] },
          state: makeState({ mods: [updatedMod] }),
        },
      });
    window.pywebview = {
      api: {
        get_app_state: vi.fn().mockResolvedValue({ ok: true, data: baseState }),
        import_mod_paths: importMock,
      },
    };
    render(
      <VirtuosoMockContext.Provider value={{ viewportHeight: 500, itemHeight: 68 }}>
        <App />
      </VirtuosoMockContext.Provider>,
    );
    await screen.findByRole("button", { name: /launch stardew valley/i });
    act(() => {
      window.dispatchEvent(new CustomEvent("starpatch:event", {
        detail: { type: "files_dropped", payload: { paths: [path] } },
      }));
    });

    expect(await screen.findByRole("alertdialog")).toHaveTextContent("Mod already in library");
    expect(useAppStore.getState().activeTab).toBe("mods");
    expect(importMock).toHaveBeenCalledWith([path], false);
    fireEvent.click(screen.getByRole("button", { name: "Replace" }));
    await waitFor(() => expect(importMock).toHaveBeenCalledWith([path], true));
    expect(await screen.findByText("v3.0.0")).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /^mods$/i })).toHaveAttribute("aria-selected", "true");
    expect(useAppStore.getState().pendingConflicts).toEqual([]);
    expect(useAppStore.getState().state?.profiles[1].enabled_mod_ids).toContain("ContentPatcher");
  });

  it("surfaces command and per-file import errors without retaining stale bridge errors", async () => {
    const baseState = makeState();
    const toastError = vi.spyOn(toast, "error");
    const importMock = vi.fn()
      .mockResolvedValueOnce({
        ok: false,
        error: { code: "IMPORT_FAILED", message: "Could not read the dropped archive" },
      })
      .mockResolvedValueOnce({
        ok: true,
        data: {
          result: {
            imported: [],
            replaced: [],
            conflicts: [],
            errors: ["No manifest.json found in the dropped folder"],
          },
          state: baseState,
        },
      });
    window.pywebview = {
      api: {
        get_app_state: vi.fn().mockResolvedValue({ ok: true, data: baseState }),
        import_mod_paths: importMock,
      },
    };
    render(<App />);
    await screen.findByRole("button", { name: /launch stardew valley/i });
    const drop = () => act(() => {
      window.dispatchEvent(new CustomEvent("starpatch:event", {
        detail: { type: "files_dropped", payload: { paths: ["/Downloads/mod.zip"] } },
      }));
    });
    drop();
    await waitFor(() => expect(toastError).toHaveBeenCalledWith(
      "Could not read the dropped archive",
    ));
    drop();
    await waitFor(() => expect(toastError).toHaveBeenCalledWith(
      "No manifest.json found in the dropped folder",
    ));
    expect(useAppStore.getState().error).toBeNull();
    expect(importMock).toHaveBeenCalledTimes(2);
  });

  it("ignores native drop events with no usable paths", async () => {
    const importMock = vi.fn();
    window.pywebview = {
      api: {
        get_app_state: vi.fn().mockResolvedValue({ ok: true, data: makeState() }),
        import_mod_paths: importMock,
      },
    };
    render(<App />);
    await screen.findByRole("button", { name: /launch stardew valley/i });
    act(() => {
      window.dispatchEvent(new CustomEvent("starpatch:event", {
        detail: { type: "files_dropped", payload: { paths: ["", " ", 12, null] } },
      }));
    });
    expect(importMock).not.toHaveBeenCalled();
    expect(screen.getByRole("tab", { name: /^play$/i })).toHaveAttribute("aria-selected", "true");
  });

  it("renders the dedicated About window when launched with ?window=about", async () => {
    window.history.replaceState({}, "", "/?window=about");
    const closeAboutMock = vi.fn().mockResolvedValue({ ok: true, data: { closed: true } });
    window.pywebview = {
      api: {
        get_app_state: vi.fn().mockResolvedValue({ ok: true, data: makeState() }),
        close_about_window: closeAboutMock,
      },
    };

    render(
      <VirtuosoMockContext.Provider value={{ viewportHeight: 500, itemHeight: 68 }}>
        <App />
      </VirtuosoMockContext.Provider>,
    );

    expect(await screen.findByText("v0.1.0")).toBeInTheDocument();
    expect(screen.getByText("pywebview · React · Python")).toBeInTheDocument();
    expect(screen.getByText(/detected \(steam\)/i)).toBeInTheDocument();
    expect(screen.getByText(/^installed$/i)).toBeInTheDocument();
    expect(screen.queryByRole("tablist")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /minimize window/i })).not.toBeInTheDocument();

    // Live theme/language sync event from Settings in main window
    act(() => {
      window.dispatchEvent(
        new CustomEvent("starpatch:event", {
          detail: { type: "settings_updated", payload: { theme: "dark", language: "ko" } },
        }),
      );
    });
    await waitFor(() => {
      expect(document.documentElement.classList.contains("dark")).toBe(true);
      expect(screen.getByText("Starpatch 정보")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /close window/i }));
    await waitFor(() => {
      expect(closeAboutMock).toHaveBeenCalled();
    });
  });

  it("omits custom traffic lights when host uses native AppKit window controls", async () => {
    const nativeState = makeState({
      status: {
        ...makeState().status,
        use_custom_traffic_lights: false,
      },
    });
    window.pywebview = {
      api: {
        get_app_state: vi.fn().mockResolvedValue({ ok: true, data: nativeState }),
      },
    };

    render(
      <VirtuosoMockContext.Provider value={{ viewportHeight: 500, itemHeight: 68 }}>
        <App />
      </VirtuosoMockContext.Provider>,
    );

    expect(await screen.findByRole("button", { name: /launch stardew valley/i })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /close window/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /minimize window/i })).not.toBeInTheDocument();
  });

  it("truncates long profile names inside the select trigger and dropdown menu", async () => {
    const longName =
      "Stardew Valley Expanded + Ridgeside Village + East Scarp Ultra Co-op Farm";
    const longState = makeState({
      profiles: [
        { id: "vanilla", name: "Vanilla", is_builtin: true, enabled_mod_ids: [] },
        { id: "long", name: longName, is_builtin: false, enabled_mod_ids: ["ContentPatcher"] },
      ],
      active_profile_id: "long",
    });

    window.pywebview = {
      api: {
        get_app_state: vi.fn().mockResolvedValue({ ok: true, data: longState }),
      },
    };

    render(
      <VirtuosoMockContext.Provider value={{ viewportHeight: 500, itemHeight: 68 }}>
        <App />
      </VirtuosoMockContext.Provider>,
    );

    const topPicker = await screen.findByLabelText("Top profile picker");
    expect(topPicker).toHaveClass("w-[220px]", "shrink-0");
    expect(topPicker).not.toHaveClass("w-fit");
    const triggerLabel = topPicker.querySelector("span.truncate");
    expect(triggerLabel).toHaveTextContent(longName);
    expect(triggerLabel).toHaveClass("min-w-0", "truncate");

    fireEvent.click(topPicker);
    const option = await screen.findByRole("option", { name: new RegExp(longName.slice(0, 20)) });
    const itemLabel = option.querySelector("span.truncate");
    expect(itemLabel).toHaveTextContent(longName);
    expect(itemLabel).toHaveClass("min-w-0", "flex-1", "truncate");
    expect(itemLabel?.parentElement).toHaveClass("min-w-0", "flex-1", "overflow-hidden");
    expect(itemLabel?.parentElement).not.toHaveClass("shrink-0");
  });

  it("renders an alert when the backend bridge returns an error", async () => {
    window.pywebview = {
      api: {
        get_app_state: vi.fn().mockResolvedValue({
          ok: false,
          error: { code: "STATE_LOAD_FAILED", message: "Permission denied" },
        }),
      },
    };

    render(
      <VirtuosoMockContext.Provider value={{ viewportHeight: 500, itemHeight: 68 }}>
        <App />
      </VirtuosoMockContext.Provider>,
    );

    expect(await screen.findByRole("alert")).toHaveTextContent("STATE_LOAD_FAILED");
    expect(screen.getByRole("alert")).toHaveTextContent("Permission denied");
  });
});
