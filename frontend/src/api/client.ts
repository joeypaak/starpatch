import { invokeCommand, subscribeBackendEvents } from "./transport";
import type {
  AppState,
  AppStatus,
  ImportResult,
  RevealPathKind,
  Settings,
} from "./types";

export { BridgeError } from "./transport";
export type {
  AppState,
  AppStatus,
  BackendEvent,
  ColorScheme,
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

export function getAppStatus(): Promise<AppStatus> {
  return invokeCommand<AppStatus>("get_app_status");
}

export function getAppState(): Promise<AppState> {
  return invokeCommand<AppState>("get_app_state");
}

export function selectProfile(profileId: string): Promise<AppState> {
  return invokeCommand<AppState>("select_profile", profileId);
}

export function createProfile(name: string, emoji?: string | null): Promise<AppState> {
  return invokeCommand<AppState>("create_profile", name, emoji ?? null);
}

export function renameProfile(profileId: string, name: string): Promise<AppState> {
  return invokeCommand<AppState>("rename_profile", profileId, name);
}

export function setProfileEmoji(profileId: string, emoji: string | null): Promise<AppState> {
  return invokeCommand<AppState>("set_profile_emoji", profileId, emoji);
}

export function reorderProfiles(profileIds: string[]): Promise<AppState> {
  return invokeCommand<AppState>("reorder_profiles", profileIds);
}

export function duplicateProfile(profileId: string): Promise<AppState> {
  return invokeCommand<AppState>("duplicate_profile", profileId);
}

export function deleteProfile(profileId: string): Promise<AppState> {
  return invokeCommand<AppState>("delete_profile", profileId);
}

export function toggleMod(profileId: string, modId: string, enabled: boolean): Promise<AppState> {
  return invokeCommand<AppState>("toggle_mod", profileId, modId, enabled);
}

export function enableMissingDependencies(
  profileId: string,
  modId?: string,
): Promise<AppState> {
  return invokeCommand<AppState>("enable_missing_dependencies", profileId, modId ?? null);
}

export function pickAndImportMod(
  mode: "archive" | "folder",
): Promise<{ cancelled: boolean; result: ImportResult | null; state: AppState | null }> {
  return invokeCommand("pick_and_import_mod", mode);
}

export function importModPaths(
  paths: string[],
  replaceExisting = false,
): Promise<{ result: ImportResult; state: AppState }> {
  return invokeCommand("import_mod_paths", paths, replaceExisting);
}

export function importExistingDefaultMods(): Promise<{ result: ImportResult; state: AppState }> {
  return invokeCommand("import_existing_default_mods");
}

export function dismissFirstRunImport(): Promise<AppState> {
  return invokeCommand<AppState>("dismiss_first_run_import");
}

export function removeMod(modId: string): Promise<AppState> {
  return invokeCommand<AppState>("remove_mod", modId);
}

export function launchProfile(profileId?: string): Promise<AppState> {
  return invokeCommand<AppState>("launch_profile", profileId ?? null);
}

export function pickGameDir(): Promise<{ cancelled: boolean; state: AppState | null }> {
  return invokeCommand("pick_game_dir");
}

export function resetGameDir(): Promise<AppState> {
  return invokeCommand<AppState>("reset_game_dir");
}

export function installSmapi(): Promise<{ version: string; state: AppState }> {
  return invokeCommand("install_smapi");
}

export function revealPath(kind: RevealPathKind): Promise<{ opened: string }> {
  return invokeCommand("reveal_path", kind);
}

export function updateSettings(patch: Partial<Settings>): Promise<AppState> {
  return invokeCommand<AppState>("update_settings", patch);
}

export function windowClose(): Promise<{ closed: boolean }> {
  return invokeCommand("window_close");
}

export function windowMinimize(): Promise<{ minimized: boolean }> {
  return invokeCommand("window_minimize");
}

export function windowToggleZoom(zoomOnly = false): Promise<{ toggled: boolean }> {
  return invokeCommand("window_toggle_zoom", zoomOnly);
}

export function getTitlebarHeight(): Promise<number> {
  return invokeCommand("titlebar_height");
}

export function getAboutState(): Promise<Pick<AppState, "settings" | "status">> {
  return invokeCommand("get_about_state");
}

export function showAboutWindow(): Promise<{ shown: boolean }> {
  return invokeCommand("show_about_window");
}

export function openAboutWindow(): Promise<{ opened: boolean; reused: boolean }> {
  return invokeCommand("open_about_window");
}

export function closeAboutWindow(): Promise<{ closed: boolean }> {
  return invokeCommand("close_about_window");
}

export { subscribeBackendEvents };
