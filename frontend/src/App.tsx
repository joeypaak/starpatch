import { useEffect, useState } from "react";
import {
  CpuIcon,
  LayersIcon,
  PlayIcon,
  SlidersHorizontalIcon,
} from "lucide-react";
import { toast } from "sonner";
import {
  openAboutWindow,
  subscribeBackendEvents,
  windowClose,
  windowMinimize,
  windowToggleZoom,
  type ColorScheme,
  type ThemeMode,
} from "@/api/client";
import { PlayDrawer } from "@/components/PlayDrawer";
import { ProfileSelect } from "@/components/ProfileSelect";
import { TrafficLights } from "@/components/TrafficLights";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { Toaster } from "@/components/ui/sonner";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useFileDrag } from "@/hooks/useFileDrag";
import { useSyncTheme } from "@/hooks/useSyncTheme";
import { getMessages } from "@/i18n";
import { AboutWindow } from "@/pages/AboutWindow";
import { MainPage } from "@/pages/MainPage";
import { ModsProfilesPage } from "@/pages/ModsProfilesPage";
import { SettingsPage } from "@/pages/SettingsPage";
import { SystemPage } from "@/pages/SystemPage";
import { useAppStore, type NavTab } from "@/store/appStore";

const NAV_TABS: readonly NavTab[] = ["mods", "system", "settings"];

function isAboutWindowMode(): boolean {
  if (typeof window === "undefined") return false;
  return new URLSearchParams(window.location.search).get("window") === "about";
}

export function App() {
  if (isAboutWindowMode()) {
    return <AboutWindow />;
  }
  return <MainAppShell />;
}

function MainAppShell() {
  const store = useAppStore();
  const [nativeDrag, setNativeDrag] = useState(false);
  const isDraggingFiles = useFileDrag() || nativeDrag;
  const {
    state,
    activeTab,
    playDrawerOpen,
    loading,
    launching,
    installingSmapi,
    smapiProgress,
    pendingConflicts,
    error,
  } = store;

  const theme: ThemeMode = state?.settings.theme ?? "system";
  const colorScheme: ColorScheme = state?.settings.color_scheme ?? "rosepine";
  const t = getMessages(state?.settings.language ?? "en");

  useSyncTheme(theme, colorScheme);

  useEffect(() => {
    void store.loadState();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    return subscribeBackendEvents((event) => {
      if (event.type === "launch_requested") {
        void handleLaunch();
      } else if (event.type === "files_entered" || event.type === "files_left") {
        setNativeDrag(event.type === "files_entered");
      } else if (event.type === "smapi_install_progress") {
        const message = String(event.payload.message ?? "");
        const percent =
          typeof event.payload.percent === "number" ? event.payload.percent : null;
        useAppStore.getState().setSmapiProgress({ message, percent });
      } else if (event.type === "game_exited") {
        const exitCode = Number(event.payload.exit_code ?? 0);
        void useAppStore.getState().loadState();
        if (exitCode !== 0) {
          toast.error(`Stardew Valley exited with code ${exitCode}`, {
            action: {
              label: "Open log",
              onClick: () => void useAppStore.getState().revealPath("smapi_log"),
            },
          });
        }
      } else if (event.type === "files_dropped") {
        setNativeDrag(false);
        const paths = Array.isArray(event.payload.paths)
          ? [
              ...new Set(
                event.payload.paths.filter(
                  (p): p is string => typeof p === "string" && p.trim().length > 0,
                ),
              ),
            ]
          : [];
        if (paths.length > 0) {
          useAppStore.getState().setPlayDrawerOpen(false);
          useAppStore.getState().setActiveTab("mods");
          void useAppStore
            .getState()
            .importPaths(paths, false)
            .then((res) => {
              if (!res) {
                const current = useAppStore.getState();
                toast.error(
                  current.error?.message ??
                    getMessages(current.state?.settings.language ?? "en").modImportFailed,
                );
                return;
              }
              if (res.imported.length > 0) {
                toast.success(`Imported ${res.imported.length} mod(s)`);
              }
              for (const errMsg of res.errors) toast.error(errMsg);
            });
        }
      }
    });
  }, []);

  const activeProfile =
    state?.profiles.find((p) => p.id === state.active_profile_id) ?? state?.profiles[0] ?? null;

  const isRunning = Boolean(state?.game_state.running);
  const useCustomTrafficLights = Boolean(state?.status.use_custom_traffic_lights);
  const topPlayDisabled =
    !state ||
    !activeProfile ||
    isRunning ||
    launching ||
    !state.status.game_found ||
    (!activeProfile.is_builtin && !state.status.smapi_installed);

  const handleLaunch = async () => {
    store.setPlayDrawerOpen(true);
    const res = await store.launch();
    if (!res.ok && res.error) {
      toast.error(res.error);
      if (res.code === "SMAPI_NOT_INSTALLED" || res.code === "GAME_NOT_FOUND") {
        store.setPlayDrawerOpen(false);
        store.setActiveTab("system");
      }
    }
  };

  const handleInstallSmapi = async () => {
    const res = await store.installSmapi();
    if (res.ok) {
      toast.success(`SMAPI ${res.version ?? ""} installed`);
    } else if (res.error) {
      toast.error(res.error);
    }
  };

  const handlePickGameDir = async () => {
    const res = await store.pickGameDir();
    if (!res.ok && res.error) {
      toast.error(res.error);
    } else if (res.ok && !res.cancelled) {
      toast.success("Game folder updated");
    }
  };

  const handleRevealPath = async (kind: Parameters<typeof store.revealPath>[0]) => {
    const res = await store.revealPath(kind);
    if (!res.ok && res.error) {
      toast.error(res.error);
    }
  };

  const handleOpenAbout = async () => {
    try {
      await openAboutWindow();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not open About window");
    }
  };

  return (
    <Tabs
      value={activeTab}
      onValueChange={(next) => store.setActiveTab(next as NavTab)}
      className="flex h-full flex-col gap-0 overflow-hidden bg-background text-foreground"
    >
      {/* Blended macOS Titlebar + Persistent Profile Picker & Play Bar */}
      <header className="shrink-0 bg-background">
        {useCustomTrafficLights ? (
          /* Frameless window mode: custom traffic lights + sibling drag strip */
          <div className="flex h-11 items-center pl-5">
            <TrafficLights
              onClose={() => void windowClose()}
              onMinimize={() => void windowMinimize()}
              onZoom={(zoomOnly) => void windowToggleZoom(zoomOnly)}
            />
            <div
              onDoubleClick={() => void windowToggleZoom(true)}
              data-tauri-drag-region="" className="flex h-full flex-1 items-center justify-center pr-[78px]"
            >
              <h1 className="pointer-events-none text-[13.5px] font-semibold tracking-[-0.01em] text-muted-foreground">
                starpatch <span className="text-starlight">✦</span>
              </h1>
            </div>
          </div>
        ) : (
          /* Native AppKit / Tauri Overlay mode: reserve 52px × 84px safe zone for OS traffic lights */
          <div className="flex h-[52px] items-center px-5" data-tauri-drag-region="">
            <div className="w-[84px] shrink-0" aria-hidden="true" />
            <h1 className="pointer-events-none flex-1 text-center text-sm font-semibold tracking-[-0.01em] text-muted-foreground">
              starpatch <span className="text-starlight">✦</span>
            </h1>
            <div className="w-[84px] shrink-0" aria-hidden="true" />
          </div>
        )}

        <div className="flex items-center justify-between gap-3 px-5 pt-2 pb-4">
          {state && activeProfile ? (
            <ProfileSelect
              profiles={state.profiles}
              activeProfileId={state.active_profile_id}
              onSelect={(id) => void store.selectProfile(id)}
              t={t}
              size="sm"
              className="w-[220px] shrink-0"
              ariaLabel="Top profile picker"
            />
          ) : (
            <div className="h-9 w-[220px] shrink-0 rounded-lg bg-muted/60" />
          )}

          <Button
            size="default"
            disabled={topPlayDisabled}
            onClick={() => void handleLaunch()}
            className="px-4 font-semibold"
          >
            <PlayIcon className="size-3.5 fill-current" />
            {isRunning ? t.running : t.play}
          </Button>
        </div>

        <Separator />
      </header>

      {/* Main Content Viewport */}
      <main className="min-h-0 flex-1 overflow-hidden">
        {error && !state && (
          <div className="p-4">
            <section
              role="alert"
              className="rounded-xl border border-starlight/40 bg-starlight/10 px-4 py-3 text-sm text-[#8a570c] select-text dark:text-[#f6c866]"
            >
              <p className="font-semibold">{error.code}</p>
              <p className="mt-0.5 opacity-90">{error.message}</p>
            </section>
          </div>
        )}

        {!state && !error && loading && (
          <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
            {t.checking}
          </div>
        )}

        {state && activeProfile && (
          <>
            <TabsContent value="mods" className="h-full overflow-hidden">
              <ModsProfilesPage
                state={state}
                activeProfile={activeProfile}
                pendingConflicts={pendingConflicts}
                isDraggingFiles={isDraggingFiles}
                t={t}
                onSelectProfile={(id) => void store.selectProfile(id)}
                onCreateProfile={(name, emoji) => store.createProfile(name, emoji)}
                onRenameProfile={(id, name) => store.renameProfile(id, name)}
                onSetProfileEmoji={(id, emoji) => store.setProfileEmoji(id, emoji)}
                onReorderProfiles={(ids) => store.reorderProfiles(ids)}
                onDuplicateProfile={(id) => store.duplicateProfile(id)}
                onDeleteProfile={(id) => store.deleteProfile(id)}
                onToggleMod={(pid, mid, enabled) => void store.toggleMod(pid, mid, enabled)}
                onEnableMissingDeps={(pid, mid) => void store.enableMissingDeps(pid, mid)}
                onPickImport={(mode) => store.pickImport(mode)}
                onResolveConflictReplace={(paths) => store.importPaths(paths, true)}
                onDismissConflicts={() => store.clearPendingConflicts()}
                onImportDefaultMods={() => store.importDefaultMods()}
                onDismissFirstRunImport={() => void store.dismissFirstRunImport()}
                onRemoveMod={(mid) => store.removeMod(mid)}
              />
            </TabsContent>

            <TabsContent value="system" className="h-full overflow-hidden">
              <SystemPage
                state={state}
                loading={loading}
                installingSmapi={installingSmapi}
                smapiProgress={smapiProgress}
                t={t}
                onRefresh={() => {
                  void store.loadState().then((next) => {
                    if (next) toast.success("Environment refreshed");
                  });
                }}
                onPickGameDir={() => void handlePickGameDir()}
                onResetGameDir={() => void store.resetGameDir()}
                onInstallSmapi={() => void handleInstallSmapi()}
                onRevealPath={(kind) => void handleRevealPath(kind)}
                onToggleSmapiBuiltins={(enabled) =>
                  void store.updateSettings({ include_smapi_builtins: enabled })
                }
              />
            </TabsContent>

            <TabsContent value="settings" className="h-full overflow-hidden">
              <SettingsPage
                settings={state.settings}
                appVersion={state.status.app_version}
                t={t}
                onUpdateSettings={(patch) => void store.updateSettings(patch)}
                onOpenAbout={() => void handleOpenAbout()}
              />
            </TabsContent>
          </>
        )}
      </main>

      {/* Bottom Tab Navigator */}
      <nav className="shrink-0 bg-card/80 backdrop-blur-sm">
        <Separator />
        <div className="relative px-3">
          <TabsList
            variant="line"
            className="grid h-20 w-full grid-cols-3 gap-0 rounded-none bg-transparent pt-2 pb-3 group-data-horizontal/tabs:h-20"
          >
            <TabsTrigger
              value="mods"
              className="mx-1 flex h-full flex-col items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-medium leading-none after:hidden hover:bg-muted/50 data-active:text-foreground data-active:[&_svg]:text-primary"
            >
              <LayersIcon className="size-[22px]" />
              <span>{t.navMods}</span>
            </TabsTrigger>
            <TabsTrigger
              value="system"
              className="mx-1 flex h-full flex-col items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-medium leading-none after:hidden hover:bg-muted/50 data-active:text-foreground data-active:[&_svg]:text-primary"
            >
              <CpuIcon className="size-[22px]" />
              <span>{t.navSystem}</span>
            </TabsTrigger>
            <TabsTrigger
              value="settings"
              className="mx-1 flex h-full flex-col items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-medium leading-none after:hidden hover:bg-muted/50 data-active:text-foreground data-active:[&_svg]:text-primary"
            >
              <SlidersHorizontalIcon className="size-[22px]" />
              <span>{t.navSettings}</span>
            </TabsTrigger>
          </TabsList>

          {/* Pure CSS percentage-aligned indicator: zero resize lag, centered short bar */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-3 bottom-1.5 h-[3px]"
          >
            <div
              data-slot="nav-indicator"
              style={{
                transform: `translateX(${Math.max(0, NAV_TABS.indexOf(activeTab)) * 100}%)`,
              }}
              className="flex h-full w-1/3 justify-center will-change-transform transition-transform duration-[380ms] ease-[cubic-bezier(0.16,1,0.3,1)]"
            >
              <span className="h-full w-9 rounded-full bg-primary" />
            </div>
          </div>
        </div>
      </nav>

      {state && activeProfile && (
        <PlayDrawer
          open={playDrawerOpen}
          onOpenChange={(nextOpen) => store.setPlayDrawerOpen(nextOpen)}
          isRunning={isRunning}
          t={t}
        >
          <MainPage
            state={state}
            activeProfile={activeProfile}
            launching={launching}
            installingSmapi={installingSmapi}
            t={t}
            onLaunch={() => void handleLaunch()}
            onNavigate={(tab) => {
              store.setActiveTab(tab);
              store.setPlayDrawerOpen(false);
            }}
            onInstallSmapi={() => void handleInstallSmapi()}
          />
        </PlayDrawer>
      )}

      <Toaster position="bottom-center" theme={theme} richColors />
    </Tabs>
  );
}
