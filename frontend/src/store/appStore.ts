import { create } from "zustand";
import {
  BridgeError,
  createProfile,
  deleteProfile,
  dismissFirstRunImport,
  duplicateProfile,
  enableMissingDependencies,
  getAppState,
  importExistingDefaultMods,
  importModPaths,
  installSmapi,
  launchProfile,
  pickAndImportMod,
  pickGameDir,
  removeMod,
  renameProfile,
  reorderProfiles,
  resetGameDir,
  revealPath,
  selectProfile,
  setProfileEmoji,
  toggleMod,
  updateSettings,
  type AppState,
  type ImportConflict,
  type ImportResult,
  type RevealPathKind,
  type Settings,
} from "../api/client";

export type NavTab = "mods" | "system" | "settings";

export interface SmapiProgress {
  message: string;
  percent: number | null;
}

interface AppStoreState {
  state: AppState | null;
  activeTab: NavTab;
  playDrawerOpen: boolean;
  loading: boolean;
  launching: boolean;
  installingSmapi: boolean;
  smapiProgress: SmapiProgress | null;
  pendingConflicts: ImportConflict[];
  error: { code: string; message: string } | null;

  setActiveTab: (tab: NavTab) => void;
  setPlayDrawerOpen: (open: boolean) => void;
  setSmapiProgress: (progress: SmapiProgress | null) => void;
  clearPendingConflicts: () => void;
  loadState: () => Promise<AppState | null>;
  selectProfile: (profileId: string) => Promise<boolean>;
  createProfile: (name: string, emoji?: string | null) => Promise<boolean>;
  renameProfile: (profileId: string, name: string) => Promise<boolean>;
  setProfileEmoji: (profileId: string, emoji: string | null) => Promise<boolean>;
  reorderProfiles: (profileIds: string[]) => Promise<{ ok: boolean; code?: string; error?: string }>;
  duplicateProfile: (profileId: string) => Promise<boolean>;
  deleteProfile: (profileId: string) => Promise<boolean>;
  toggleMod: (profileId: string, modId: string, enabled: boolean) => Promise<boolean>;
  enableMissingDeps: (profileId: string, modId?: string) => Promise<boolean>;
  pickImport: (mode: "archive" | "folder") => Promise<ImportResult | null>;
  importPaths: (paths: string[], replaceExisting?: boolean) => Promise<ImportResult | null>;
  importDefaultMods: () => Promise<ImportResult | null>;
  dismissFirstRunImport: () => Promise<void>;
  removeMod: (modId: string) => Promise<boolean>;
  launch: (profileId?: string) => Promise<{ ok: boolean; error?: string; code?: string }>;
  pickGameDir: () => Promise<{ ok: boolean; cancelled?: boolean; error?: string }>;
  resetGameDir: () => Promise<boolean>;
  installSmapi: () => Promise<{ ok: boolean; version?: string; error?: string }>;
  revealPath: (kind: RevealPathKind) => Promise<{ ok: boolean; error?: string }>;
  updateSettings: (patch: Partial<Settings>) => Promise<boolean>;
}

function toError(err: unknown): { code: string; message: string } {
  if (err instanceof BridgeError) {
    return { code: err.code, message: err.message };
  }
  return {
    code: "UNKNOWN_ERROR",
    message: err instanceof Error ? err.message : String(err),
  };
}

export const useAppStore = create<AppStoreState>((set, get) => ({
  state: null,
  activeTab: "mods",
  playDrawerOpen: false,
  loading: false,
  launching: false,
  installingSmapi: false,
  smapiProgress: null,
  pendingConflicts: [],
  error: null,

  setActiveTab: (tab) => set({ activeTab: tab }),
  setPlayDrawerOpen: (open) => set({ playDrawerOpen: open }),
  setSmapiProgress: (progress) => set({ smapiProgress: progress }),
  clearPendingConflicts: () => set({ pendingConflicts: [] }),

  loadState: async () => {
    set({ loading: true, error: null });
    try {
      const next = await getAppState();
      set({ state: next, loading: false, error: null });
      return next;
    } catch (err) {
      set({ loading: false, error: toError(err) });
      return null;
    }
  },

  selectProfile: async (profileId) => {
    try {
      const next = await selectProfile(profileId);
      set({ state: next, error: null });
      return true;
    } catch (err) {
      set({ error: toError(err) });
      return false;
    }
  },

  createProfile: async (name, emoji) => {
    try {
      const next = await createProfile(name, emoji);
      set({ state: next, error: null });
      return true;
    } catch {
      return false;
    }
  },

  renameProfile: async (profileId, name) => {
    try {
      const next = await renameProfile(profileId, name);
      set({ state: next, error: null });
      return true;
    } catch {
      return false;
    }
  },

  setProfileEmoji: async (profileId, emoji) => {
    try {
      const next = await setProfileEmoji(profileId, emoji);
      set({ state: next, error: null });
      return true;
    } catch {
      return false;
    }
  },

  duplicateProfile: async (profileId) => {
    try {
      const next = await duplicateProfile(profileId);
      set({ state: next, error: null });
      return true;
    } catch {
      return false;
    }
  },

  reorderProfiles: async (profileIds) => {
    try {
      const next = await reorderProfiles(profileIds);
      set({ state: next, error: null });
      return { ok: true };
    } catch (err) {
      const info = toError(err);
      set({ error: info });
      return { ok: false, code: info.code, error: info.message };
    }
  },

  deleteProfile: async (profileId) => {
    try {
      const next = await deleteProfile(profileId);
      set({ state: next, error: null });
      return true;
    } catch {
      return false;
    }
  },

  toggleMod: async (profileId, modId, enabled) => {
    try {
      const next = await toggleMod(profileId, modId, enabled);
      set({ state: next, error: null });
      return true;
    } catch {
      return false;
    }
  },

  enableMissingDeps: async (profileId, modId) => {
    try {
      const next = await enableMissingDependencies(profileId, modId);
      set({ state: next, error: null });
      return true;
    } catch {
      return false;
    }
  },

  pickImport: async (mode) => {
    try {
      const response = await pickAndImportMod(mode);
      if (response.cancelled || !response.result || !response.state) {
        return null;
      }
      set({
        state: response.state,
        pendingConflicts: response.result.conflicts,
      });
      return response.result;
    } catch {
      return null;
    }
  },

  importPaths: async (paths, replaceExisting = false) => {
    try {
      const response = await importModPaths(paths, replaceExisting);
      set({
        state: response.state,
        pendingConflicts: replaceExisting ? [] : response.result.conflicts,
        error: null,
      });
      return response.result;
    } catch (err) {
      set({ error: toError(err) });
      return null;
    }
  },

  importDefaultMods: async () => {
    try {
      const response = await importExistingDefaultMods();
      set({
        state: response.state,
        pendingConflicts: response.result.conflicts,
      });
      return response.result;
    } catch {
      return null;
    }
  },

  dismissFirstRunImport: async () => {
    try {
      const next = await dismissFirstRunImport();
      set({ state: next });
    } catch {
      // Non-critical dismissal failure
    }
  },

  removeMod: async (modId) => {
    try {
      const next = await removeMod(modId);
      set({ state: next });
      return true;
    } catch {
      return false;
    }
  },

  launch: async (profileId) => {
    if (get().launching) {
      return { ok: false, error: "Already launching" };
    }
    set({ launching: true });
    try {
      const next = await launchProfile(profileId);
      set({ state: next, launching: false });
      return { ok: true };
    } catch (err) {
      const info = toError(err);
      set({ launching: false });
      return { ok: false, code: info.code, error: info.message };
    }
  },

  pickGameDir: async () => {
    try {
      const res = await pickGameDir();
      if (res.cancelled) return { ok: true, cancelled: true };
      if (res.state) set({ state: res.state });
      return { ok: true, cancelled: false };
    } catch (err) {
      return { ok: false, error: toError(err).message };
    }
  },

  resetGameDir: async () => {
    try {
      const next = await resetGameDir();
      set({ state: next });
      return true;
    } catch {
      return false;
    }
  },

  installSmapi: async () => {
    set({ installingSmapi: true, smapiProgress: { message: "Starting SMAPI install…", percent: 0 } });
    try {
      const res = await installSmapi();
      set({ state: res.state, installingSmapi: false, smapiProgress: null });
      return { ok: true, version: res.version };
    } catch (err) {
      set({ installingSmapi: false, smapiProgress: null });
      return { ok: false, error: toError(err).message };
    }
  },

  revealPath: async (kind) => {
    try {
      await revealPath(kind);
      return { ok: true };
    } catch (err) {
      return { ok: false, error: toError(err).message };
    }
  },

  updateSettings: async (patch) => {
    try {
      const next = await updateSettings(patch);
      set({ state: next });
      return true;
    } catch {
      return false;
    }
  },
}));
