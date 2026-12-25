// What the UI can ask of Go: one function for each method of app.Service and
// desktop.Windows. Wails generates frontend/bindings from them (`wails3 task
// common:generate:bindings`).
import { Window } from "@wailsio/runtime";
import * as Service from "../../bindings/github.com/joeypaak/starpatch/internal/app/service";
import * as Windows from "../../bindings/github.com/joeypaak/starpatch/internal/desktop/windows";
import { call } from "./transport";
import type { AppState, ImportResult, RevealPathKind, Settings } from "./types";

export { BridgeError, subscribeBackendEvents } from "./transport";
export type {
  Animations,
  AppState,
  AppStatus,
  BackendEvent,
  ColorScheme,
  Design,
  GameInstallSource,
  GameState,
  ImportConflict,
  ImportResult,
  LanguageCode,
  MissingDependency,
  ModPack,
  PlatformName,
  Profile,
  RevealPathKind,
  Settings,
  SubMod,
  ThemeMode,
} from "./types";

export function getAppState(): Promise<AppState> {
  return call(Service.GetAppState());
}

export function selectProfile(profileId: string): Promise<AppState> {
  return call(Service.SelectProfile(profileId));
}

export function createProfile(name: string, emoji?: string | null): Promise<AppState> {
  return call(Service.CreateProfile(name, emoji ?? ""));
}

export function renameProfile(profileId: string, name: string): Promise<AppState> {
  return call(Service.RenameProfile(profileId, name));
}

export function setProfileEmoji(profileId: string, emoji: string | null): Promise<AppState> {
  return call(Service.SetProfileEmoji(profileId, emoji ?? ""));
}

export function reorderProfiles(profileIds: string[]): Promise<AppState> {
  return call(Service.ReorderProfiles(profileIds));
}

export function duplicateProfile(profileId: string): Promise<AppState> {
  return call(Service.DuplicateProfile(profileId));
}

export function deleteProfile(profileId: string): Promise<AppState> {
  return call(Service.DeleteProfile(profileId));
}

export function toggleMod(profileId: string, modId: string, enabled: boolean): Promise<AppState> {
  return call(Service.ToggleMod(profileId, modId, enabled));
}

export function enableMissingDependencies(profileId: string, modId?: string): Promise<AppState> {
  return call(Service.EnableMissingDependencies(profileId, modId ?? ""));
}

export function pickAndImportMod(
  mode: "archive" | "folder",
): Promise<{ cancelled: boolean; result: ImportResult | null; state: AppState | null }> {
  return call(Service.PickAndImportMod(mode));
}

export function importModPaths(
  paths: string[],
  replaceExisting = false,
): Promise<{ result: ImportResult; state: AppState }> {
  return call(Service.ImportModPaths(paths, replaceExisting));
}

export function importExistingDefaultMods(): Promise<{ result: ImportResult; state: AppState }> {
  return call(Service.ImportExistingDefaultMods());
}

export function dismissFirstRunImport(): Promise<AppState> {
  return call(Service.DismissFirstRunImport());
}

export function removeMod(modId: string): Promise<AppState> {
  return call(Service.RemoveMod(modId));
}

export function launchProfile(profileId?: string): Promise<AppState> {
  return call(Service.LaunchProfile(profileId ?? ""));
}

export function pickGameDir(): Promise<{ cancelled: boolean; state: AppState | null }> {
  return call(Service.PickGameDir());
}

export function resetGameDir(): Promise<AppState> {
  return call(Service.ResetGameDir());
}

export function installSmapi(): Promise<{ version: string; state: AppState }> {
  return call(Service.InstallSMAPI());
}

export function revealPath(kind: RevealPathKind): Promise<void> {
  return call(Service.RevealPath(kind));
}

export function updateSettings(
  patch: Partial<
    Omit<Settings, "schema_version" | "game_dir_override" | "dismissed_first_run_import">
  >,
): Promise<AppState> {
  return call(Service.UpdateSettings(patch));
}

export function getAboutState(): Promise<Pick<AppState, "settings" | "status">> {
  return call(Service.GetAboutState());
}

export function getTitlebarHeight(): Promise<number> {
  return call(Windows.TitlebarHeight());
}

/** Only does something on Windows. `background` is a color as CSS computes it: "rgb(34, 33, 31)". */
export function colorTitlebar(dark: boolean, background: string): Promise<void> {
  const [red = 0, green = 0, blue = 0] = (background.match(/\d+/g) ?? []).map(Number);
  return call(Windows.ColorTitlebar(dark, red, green, blue));
}

export function openAboutWindow(): Promise<void> {
  return call(Windows.OpenAbout());
}

// `Window` is the window that this page is in.

export async function showAboutWindow(): Promise<void> {
  await call(Window.Show());
  await call(Window.Focus());
}

export function closeAboutWindow(): Promise<void> {
  return call(Window.Close());
}
