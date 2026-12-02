import {
  ChevronRightIcon,
  CopyIcon,
  DownloadIcon,
  FileTextIcon,
  FolderOpenIcon,
  RefreshCwIcon,
  RotateCcwIcon,
} from "lucide-react";
import { toast } from "sonner";
import type { AppState, RevealPathKind } from "@/api/client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Progress } from "@/components/ui/progress";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import { Switch } from "@/components/ui/switch";
import type { Messages } from "@/i18n";
import type { SmapiProgress } from "@/store/appStore";

function formatSource(source: AppState["status"]["game_source"]): string {
  switch (source) {
    case "steam":
      return "Steam";
    case "gog":
      return "GOG";
    case "custom":
      return "Custom";
    default:
      return "—";
  }
}

function PathItem({
  label,
  value,
  copyLabel,
  onCopy,
}: {
  label: string;
  value: string | null;
  copyLabel: string;
  onCopy: (label: string, value: string) => void;
}) {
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
          onClick={() => onCopy(label, value)}
          aria-label={`${copyLabel} ${label}`}
        >
          <CopyIcon className="size-3.5" />
          {copyLabel}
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

  const handleCopy = async (label: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      toast.success(`Copied ${label.toLowerCase()} path`);
    } catch {
      toast.error("Clipboard unavailable");
    }
  };

  return (
    <ScrollArea className="h-full w-full">
      <div className="w-full max-w-full space-y-5 px-5 py-5">
        {/* Stardew Valley */}
        <section className="space-y-2">
          <div className="flex items-center justify-between px-1">
            <h2 className="text-xs font-medium text-muted-foreground">{t.systemGameSection}</h2>
            <Button size="sm" variant="ghost" disabled={loading} onClick={onRefresh}>
              <RefreshCwIcon className={`size-3.5 ${loading ? "animate-spin" : ""}`} />
              {loading ? t.checking : t.refresh}
            </Button>
          </div>

          <div className="overflow-hidden rounded-xl border bg-card">
            <div className="flex min-w-0 items-center justify-between gap-3 px-4 py-3.5">
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex items-center gap-2">
                  <p className="text-sm font-medium">{t.gameFolder}</p>
                  <Badge
                    variant={status.game_found ? "secondary" : "outline"}
                    className={
                      status.game_found
                        ? "bg-primary/14 text-primary"
                        : "border-starlight/45 bg-starlight/10 text-[#8a570c] dark:text-[#f6c866]"
                    }
                  >
                    {status.game_found ? t.detected(formatSource(status.game_source)) : t.notFound}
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

            <Separator />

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
          </div>
        </section>

        {/* SMAPI */}
        <section className="space-y-2">
          <h2 className="px-1 text-xs font-medium text-muted-foreground">
            {t.systemSmapiSection}
          </h2>
          <div className="overflow-hidden rounded-xl border bg-card">
            <div className="flex items-center justify-between gap-3 px-4 py-3.5">
              <div className="min-w-0 space-y-1">
                <div className="flex items-center gap-2">
                  <p className="text-sm font-medium">SMAPI</p>
                  <Badge
                    variant={status.smapi_installed ? "secondary" : "outline"}
                    className={
                      status.smapi_installed
                        ? "bg-primary/14 text-primary"
                        : "border-starlight/45 bg-starlight/10 text-[#8a570c] dark:text-[#f6c866]"
                    }
                  >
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
              <>
                <Separator />
                <div className="space-y-2 px-4 py-3.5">
                  <div className="flex items-center justify-between text-xs text-muted-foreground">
                    <span>{smapiProgress.message}</span>
                    {smapiProgress.percent !== null && (
                      <span className="tabular-nums">{smapiProgress.percent}%</span>
                    )}
                  </div>
                  <Progress value={smapiProgress.percent ?? 0} />
                </div>
              </>
            )}
          </div>
        </section>

        {/* Storage & Staging */}
        <section className="space-y-2">
          <h2 className="px-1 text-xs font-medium text-muted-foreground">
            {t.systemStorageSection}
          </h2>
          <div className="overflow-hidden rounded-xl border bg-card">
            <div className="flex items-center justify-between gap-4 px-4 py-3.5">
              <div className="min-w-0 space-y-0.5">
                <p className="text-sm font-medium">{t.smapiBuiltinsTitle}</p>
                <p className="text-xs text-muted-foreground">{t.smapiBuiltinsDesc}</p>
              </div>
              <Switch
                checked={settings.include_smapi_builtins}
                onCheckedChange={onToggleSmapiBuiltins}
                aria-label={t.smapiBuiltinsTitle}
              />
            </div>

            <Separator />

            <div className="flex items-center justify-between gap-3 px-4 py-3.5">
              <p className="text-sm font-medium">{t.openLibrary}</p>
              <Button size="sm" variant="outline" onClick={() => onRevealPath("library")}>
                <FolderOpenIcon className="size-3.5" />
                {t.reveal}
              </Button>
            </div>

            <Separator />

            <Collapsible>
              <CollapsibleTrigger className="group flex w-full items-center justify-between px-4 py-3.5 text-left text-sm font-medium transition-colors hover:bg-muted/50">
                <span>{t.detectedPaths}</span>
                <ChevronRightIcon className="size-4 text-muted-foreground transition-transform duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] group-data-[panel-open]:rotate-90" />
              </CollapsibleTrigger>
              <CollapsibleContent>
                <Separator />
                <PathItem
                  label="Game"
                  value={status.game_dir}
                  copyLabel={t.copy}
                  onCopy={handleCopy}
                />
                <Separator />
                <PathItem
                  label="SMAPI"
                  value={status.smapi_path}
                  copyLabel={t.copy}
                  onCopy={handleCopy}
                />
                <Separator />
                <PathItem
                  label="Vanilla"
                  value={status.vanilla_executable}
                  copyLabel={t.copy}
                  onCopy={handleCopy}
                />
                <Separator />
                <PathItem
                  label="Library"
                  value={status.library_dir}
                  copyLabel={t.copy}
                  onCopy={handleCopy}
                />
                <Separator />
                <PathItem
                  label="Staging"
                  value={status.staging_dir}
                  copyLabel={t.copy}
                  onCopy={handleCopy}
                />
                <Separator />
                <PathItem
                  label="App data"
                  value={status.app_data_dir}
                  copyLabel={t.copy}
                  onCopy={handleCopy}
                />
                <Separator />
                <PathItem
                  label="SMAPI log"
                  value={status.smapi_log_path}
                  copyLabel={t.copy}
                  onCopy={handleCopy}
                />
              </CollapsibleContent>
            </Collapsible>
          </div>
        </section>
      </div>
    </ScrollArea>
  );
}
