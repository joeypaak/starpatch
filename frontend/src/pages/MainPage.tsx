import {
  AlertTriangleIcon,
  DownloadIcon,
  FolderSearchIcon,
  PlayIcon,
  SparklesIcon,
} from "lucide-react";
import type { AppState, Profile } from "@/api/client";
import { ProfileSelect } from "@/components/ProfileSelect";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { Messages } from "@/i18n";
import type { NavTab } from "@/store/appStore";

export function MainPage({
  state,
  activeProfile,
  launching,
  installingSmapi,
  t,
  onSelectProfile,
  onLaunch,
  onNavigate,
  onInstallSmapi,
}: {
  state: AppState;
  activeProfile: Profile;
  launching: boolean;
  installingSmapi: boolean;
  t: Messages;
  onSelectProfile: (profileId: string) => void;
  onLaunch: () => void;
  onNavigate: (tab: NavTab) => void;
  onInstallSmapi: () => void;
}) {
  const isVanilla = activeProfile.is_builtin;
  const isRunning = state.game_state.running;
  const missingCount = state.missing_dependencies.length;
  const needsGame = !state.status.game_found;
  const needsSmapi = !isVanilla && state.status.game_found && !state.status.smapi_installed;
  const playDisabled = isRunning || launching || needsGame || needsSmapi;

  const subtitle = isVanilla
    ? t.profileVanillaDesc
    : activeProfile.enabled_mod_ids.length > 0
      ? t.modsEnabled(activeProfile.enabled_mod_ids.length)
      : t.noModsEnabled;

  return (
    <div className="flex h-full flex-col items-center justify-center px-6 py-8">
      <div className="flex w-full max-w-[340px] flex-col items-center gap-6 text-center">
        <div className="flex w-full min-w-0 flex-col items-center gap-3">
          <div className="flex size-14 items-center justify-center rounded-2xl border border-starlight/30 bg-starlight/12 shadow-[0_2px_10px_rgba(207,138,30,0.12)]">
            <SparklesIcon className="size-6 text-starlight" />
          </div>
          <div className="w-full min-w-0 space-y-1">
            <h2
              className="truncate text-lg font-semibold tracking-tight"
              title={activeProfile.name}
            >
              {activeProfile.name}
            </h2>
            <p className="text-sm text-muted-foreground">{subtitle}</p>
          </div>
        </div>

        <Button
          size="lg"
          disabled={playDisabled}
          onClick={onLaunch}
          className="h-14 w-full rounded-xl text-base font-semibold shadow-sm"
        >
          <PlayIcon className="size-5 fill-current" />
          {isRunning ? t.running : isVanilla ? t.playVanilla : t.launchGame}
        </Button>

        <div className="w-full space-y-2 text-left">
          <p className="px-0.5 text-xs font-medium text-muted-foreground">{t.profile}</p>
          <ProfileSelect
            profiles={state.profiles}
            activeProfileId={state.active_profile_id}
            onSelect={onSelectProfile}
            t={t}
            size="default"
            className="h-11 w-full"
            ariaLabel="Main profile switcher"
          />
        </div>

        {isRunning && <p className="text-sm text-muted-foreground">{t.gameRunningHint}</p>}

        {needsGame && (
          <div className="flex w-full items-center justify-between gap-3 rounded-xl border border-starlight/35 bg-starlight/10 px-4 py-3 text-left">
            <div className="flex min-w-0 items-center gap-2 text-sm text-[#8a570c] dark:text-[#f6c866]">
              <FolderSearchIcon className="size-4 shrink-0" />
              <span className="truncate">{t.notFound}</span>
            </div>
            <Button size="sm" variant="outline" onClick={() => onNavigate("system")}>
              {t.navSystem}
            </Button>
          </div>
        )}

        {needsSmapi && (
          <div className="flex w-full items-center justify-between gap-3 rounded-xl border border-starlight/35 bg-starlight/10 px-4 py-3 text-left">
            <span className="min-w-0 text-xs text-[#8a570c] dark:text-[#f6c866]">
              {t.smapiMissingHint}
            </span>
            <Button
              size="sm"
              variant="outline"
              disabled={installingSmapi}
              onClick={onInstallSmapi}
            >
              <DownloadIcon className="size-3.5" />
              {installingSmapi ? t.installingSmapi : t.installSmapi}
            </Button>
          </div>
        )}

        {!isVanilla && missingCount > 0 && (
          <button
            type="button"
            onClick={() => onNavigate("mods")}
            className="inline-flex items-center gap-1.5 rounded-full transition-opacity hover:opacity-80"
          >
            <Badge
              variant="outline"
              className="h-7 gap-1.5 border-starlight/45 bg-starlight/10 px-3 text-xs text-[#8a570c] dark:text-[#f6c866]"
            >
              <AlertTriangleIcon className="size-3.5" />
              {t.missingDepsBanner(missingCount)}
            </Badge>
          </button>
        )}
      </div>
    </div>
  );
}
