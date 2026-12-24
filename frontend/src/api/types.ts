export type PlatformName = "macos" | "windows" | "linux";
export type GameInstallSource = "steam" | "gog" | "custom" | "none";
export type ThemeMode = "system" | "light" | "dark";
/** "soft" is Soft 3D: raised buttons, lit by the mouse. */
export type Design = "soft" | "flat";
export type Animations = "vivid" | "reduced";
export type ColorScheme = "default" | "rosepine" | "everforest" | "gruvbox" | "nord";
export type LanguageCode = "en" | "ko";
export type RevealPathKind = "game" | "library" | "staging" | "app_data" | "smapi_log";

export interface AppStatus {
  app_version: string;
  platform: PlatformName;
  app_data_dir: string;
  library_dir: string;
  staging_dir: string;
  game_found: boolean;
  game_dir: string | null;
  game_source: GameInstallSource;
  smapi_installed: boolean;
  smapi_path: string | null;
  vanilla_executable: string | null;
  smapi_log_path: string;
}

export interface Settings {
  schema_version: number;
  game_dir_override: string | null;
  include_smapi_builtins: boolean;
  theme: ThemeMode;
  color_scheme: ColorScheme;
  design: Design;
  animations: Animations;
  language: LanguageCode;
  show_in_menu_bar: boolean;
  dismissed_first_run_import: boolean;
}

export interface ModDependency {
  unique_id: string;
  is_required: boolean;
  minimum_version: string | null;
}

export interface SubMod {
  unique_id: string;
  name: string;
  version: string;
  author: string;
  description: string;
  relative_path: string;
  dependencies: ModDependency[];
}

export interface ModPack {
  id: string;
  folder_name: string;
  name: string;
  version: string;
  author: string;
  description: string;
  unique_ids: string[];
  sub_mods: SubMod[];
}

export interface Profile {
  id: string;
  name: string;
  emoji?: string | null;
  is_builtin: boolean;
  enabled_mod_ids: string[];
}

export interface MissingDependency {
  mod_id: string;
  mod_name: string;
  required_unique_id: string;
  available_mod_id: string | null;
  available_mod_name: string | null;
}

export interface GameState {
  running: boolean;
  profile_id: string | null;
  pid: number | null;
}

export interface ImportConflict {
  source_path: string;
  incoming_name: string;
  existing_mod_id: string;
  existing_name: string;
  conflicting_unique_ids: string[];
}

export interface ImportResult {
  imported: ModPack[];
  replaced: ModPack[];
  conflicts: ImportConflict[];
  errors: string[];
}

export interface AppState {
  status: AppStatus;
  settings: Settings;
  profiles: Profile[];
  active_profile_id: string;
  mods: ModPack[];
  missing_dependencies: MissingDependency[];
  game_state: GameState;
  existing_default_mods_count: number;
}

export interface ApiErrorDetail {
  code: string;
  message: string;
}

export interface BackendEvent<TPayload = Record<string, unknown>> {
  type: string;
  payload: TPayload;
}
