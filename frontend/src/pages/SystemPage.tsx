import {
  ChevronRightIcon,
  CopyIcon,
  DownloadIcon,
  FileTextIcon,
  FolderOpenIcon,
  RefreshCwIcon,
  RotateCcwIcon,
} from "lucide-react";
import { cn } from "cn";
import { toast } from "sonner";
import type { AppState, GameInstallSource, RevealPathKind } from "@/api/client";
import { Section, SettingRow } from "@/components/Section";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Progress } from "@/components/ui/progress";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Switch } from "@/components/ui/switch";
import type { Messages } from "@/i18n";
import type { SmapiProgress } from "@/store/appStore";

const SOURCE_NAMES: Record<GameInstallSource, string> = {
  steam: "Steam",
  gog: "GOG",
  custom: "Custom",
  none: "—",
};

/** Where something is on this Mac, with a button to copy it. */
function PathRow({ label, value, t }: { label: string; value: string | null; t: Messages }) {
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value ?? "");
      toast.success(`Copied ${label.toLowerCase()} path`);
    } catch {
      toast.error("Clipboard unavailable");
    }
  };

  return (
    <div className="flex min-w-0 items-center justify-between gap-3 px-4 py-3">
      <div className="min-w-0 flex-1 space-y-0.5">
        <p className="text-xs font-medium text-muted-foreground">{label}</p>
        <p
          title={value ?? undefined}
          className="font-mono truncate text-xs text-foreground/80 select-text"
        >
          {value ?? "—"}
        </p>
      </div>
      {value && (
        <Button
          size="sm"
          variant="ghost"
          className="shrink-0"
          onClick={() => void copy()}
          aria-label={`${t.copy} ${label}`}
        >
          <CopyIcon className="size-3.5" />
          {t.copy}
        </Button>
      )}
    </div>
  );
}

export function SystemPage({
  state,
  loading,
  installingSmapi,
  smapiProgress,
  t,
  onRefresh,
  onPickGameDir,
  onResetGameDir,
  onInstallSmapi,
  onRevealPath,
  onToggleSmapiBuiltins,
}: {
  state: AppState;
  loading: boolean;
  installingSmapi: boolean;
  smapiProgress: SmapiProgress | null;
  t: Messages;
  onRefresh: () => void;
  onPickGameDir: () => void;
  onResetGameDir: () => void;
  onInstallSmapi: () => void;
  onRevealPath: (kind: RevealPathKind) => void;
  onToggleSmapiBuiltins: (enabled: boolean) => void;
}) {
  const { status, settings } = state;

  const paths: [label: string, value: string | null][] = [
    ["Game", status.game_dir],
    ["SMAPI", status.smapi_path],
    ["Vanilla", status.vanilla_executable],
    ["Library", status.library_dir],
    ["Staging", status.staging_dir],
    ["App data", status.app_data_dir],
    ["SMAPI log", status.smapi_log_path],
  ];

  return (
    <ScrollArea className="h-full w-full">
      <div className="w-full max-w-full space-y-5 px-5 py-5">
        <Section
          title={t.systemGameSection}
          action={
            <Button size="sm" variant="ghost" disabled={loading} onClick={onRefresh}>
              <RefreshCwIcon className={cn("size-3.5", loading && "animate-spin")} />
              {loading ? t.checking : t.refresh}
            </Button>
          }
        >
          <div className="flex min-w-0 items-center justify-between gap-3 px-4 py-3.5">
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex items-center gap-2">
                <p className="text-sm font-medium">{t.gameFolder}</p>
                <Badge variant={status.game_found ? "success" : "warning"}>
                  {status.game_found ? t.detected(SOURCE_NAMES[status.game_source]) : t.notFound}
                </Badge>
              </div>
              <p
                title={status.game_dir ?? undefined}
                className="font-mono truncate text-xs text-muted-foreground select-text"
              >
                {status.game_dir ?? "—"}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              {settings.game_dir_override && (
                <Button size="sm" variant="ghost" onClick={onResetGameDir}>
                  <RotateCcwIcon className="size-3.5" />
                  {t.resetAuto}
                </Button>
              )}
              <Button size="sm" variant="outline" onClick={onPickGameDir}>
                {t.chooseFolder}
              </Button>
              {status.game_found && (
                <Button
                  size="icon-sm"
                  variant="ghost"
                  aria-label={t.reveal}
                  onClick={() => onRevealPath("game")}
                >
                  <FolderOpenIcon className="size-4" />
                </Button>
              )}
            </div>
          </div>
          <div className="flex items-center justify-between gap-3 px-4 py-3.5">
            <div className="min-w-0 space-y-0.5">
              <p className="text-sm font-medium">{t.vanillaRowTitle}</p>
              <p
                title={status.vanilla_executable ?? undefined}
                className="font-mono truncate text-xs text-muted-foreground select-text"
              >
                {status.vanilla_executable ?? "—"}
              </p>
            </div>
            <Badge variant="secondary">
              {status.vanilla_executable ? t.vanillaReady : t.vanillaUnavailable}
            </Badge>
          </div>
        </Section>

        <Section title={t.systemSmapiSection}>
          <div className="flex items-center justify-between gap-3 px-4 py-3.5">
            <div className="min-w-0 space-y-1">
              <div className="flex items-center gap-2">
                <p className="text-sm font-medium">SMAPI</p>
                <Badge variant={status.smapi_installed ? "success" : "warning"}>
                  {status.smapi_installed ? t.installed : t.notInstalled}
                </Badge>
              </div>
              <p className="text-xs text-muted-foreground">
                {status.smapi_installed ? t.smapiReadyHint : t.smapiMissingHint}
              </p>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              {!status.smapi_installed && status.game_found && (
                <Button size="sm" disabled={installingSmapi} onClick={onInstallSmapi}>
                  <DownloadIcon className="size-3.5" />
                  {installingSmapi ? t.installingSmapi : t.installSmapi}
                </Button>
              )}
              <Button size="sm" variant="outline" onClick={() => onRevealPath("smapi_log")}>
                <FileTextIcon className="size-3.5" />
                {t.openLog}
              </Button>
            </div>
          </div>
          {installingSmapi && smapiProgress && (
            <div className="space-y-2 px-4 py-3.5">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>{smapiProgress.message}</span>
                {smapiProgress.percent !== null && (
                  <span className="tabular-nums">{smapiProgress.percent}%</span>
                )}
              </div>
              <Progress value={smapiProgress.percent ?? 0} />
            </div>
          )}
        </Section>

        <Section title={t.systemStorageSection}>
          <SettingRow
            title={t.smapiBuiltinsTitle}
            description={t.smapiBuiltinsDesc}
            className="py-3.5"
          >
            <Switch
              checked={settings.include_smapi_builtins}
              onCheckedChange={onToggleSmapiBuiltins}
              aria-label={t.smapiBuiltinsTitle}
            />
          </SettingRow>
          <SettingRow title={t.openLibrary} className="py-3.5">
            <Button size="sm" variant="outline" onClick={() => onRevealPath("library")}>
              <FolderOpenIcon className="size-3.5" />
              {t.reveal}
            </Button>
          </SettingRow>
          <Collapsible>
            <CollapsibleTrigger className="group flex w-full items-center justify-between px-4 py-3.5 text-left text-sm font-medium transition-colors hover:bg-muted/50">
              <span>{t.detectedPaths}</span>
              <ChevronRightIcon className="size-4 text-muted-foreground transition-transform duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] group-data-[panel-open]:rotate-90" />
            </CollapsibleTrigger>
            <CollapsibleContent>
              <div className="divide-y border-t">
                {paths.map(([label, value]) => (
                  <PathRow key={label} label={label} value={value} t={t} />
                ))}
              </div>
            </CollapsibleContent>
          </Collapsible>
        </Section>
      </div>
    </ScrollArea>
  );
}
