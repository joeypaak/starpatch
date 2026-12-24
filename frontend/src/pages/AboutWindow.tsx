import { useEffect, useState } from "react";
import { CheckIcon, CopyIcon, SparklesIcon } from "lucide-react";
import { cn } from "cn";
import { toast } from "sonner";
import {
  closeAboutWindow,
  getAboutState,
  showAboutWindow,
  subscribeBackendEvents,
  type AppState,
  type PlatformName,
  type Settings,
} from "@/api/client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Toaster } from "@/components/ui/sonner";
import { useAppearance } from "@/hooks/useAppearance";
import { getMessages } from "@/i18n";

const PLATFORM_LABELS: Record<PlatformName, string> = {
  macos: "macOS",
  windows: "Windows",
  linux: "Linux",
};

const RUNTIME_STACK = "Wails · React · Go";

export function AboutWindow() {
  const [state, setState] = useState<Pick<AppState, "settings" | "status"> | null>(null);
  const [ready, setReady] = useState(false);
  const [copied, setCopied] = useState(false);

  useAppearance(state?.settings ?? null);
  const t = getMessages(state?.settings.language ?? "en");

  useEffect(() => {
    let active = true;
    void getAboutState()
      .then((loaded) => {
        if (active) setState(loaded);
      })
      .catch(() => {
        // Show fallback metadata if the settings file cannot be read.
      })
      .finally(() => {
        if (active) setReady(true);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!ready) return;
    // A hidden WKWebView can throttle animation frames. Force layout before showing it.
    document.documentElement.getBoundingClientRect();
    void showAboutWindow().catch((error) => console.error("Could not show About", error));
  }, [ready]);

  useEffect(() => {
    return subscribeBackendEvents((event) => {
      if (event.type === "settings_updated") {
        // Go sends all settings, each time one of them changes.
        const settings = event.payload as unknown as Settings;
        setState((old) => old && { ...old, settings });
      }
    });
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        void closeAboutWindow();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const version = state?.status.app_version ?? "0.1.0";
  const platformLabel = state ? PLATFORM_LABELS[state.status.platform] : "macOS";

  const gameStatusLabel = !state
    ? t.checking
    : state.status.game_found
      ? t.detected(state.status.game_source)
      : t.notFound;

  const smapiStatusLabel = !state
    ? t.checking
    : state.status.smapi_installed
      ? t.installed
      : t.notInstalled;

  const details: { label: string; value: string; found?: boolean }[] = [
    { label: t.aboutPlatform, value: platformLabel },
    { label: t.aboutRuntime, value: RUNTIME_STACK },
    {
      label: t.aboutStardewStatus,
      value: gameStatusLabel,
      found: state?.status.game_found ?? false,
    },
    {
      label: t.aboutSmapiStatus,
      value: smapiStatusLabel,
      found: state?.status.smapi_installed ?? false,
    },
  ];

  const handleCopyInfo = async () => {
    const summary = [
      `starpatch v${version}`,
      `Platform: ${platformLabel}`,
      `Runtime: ${RUNTIME_STACK}`,
      `Stardew Valley: ${gameStatusLabel}`,
      `SMAPI: ${smapiStatusLabel}`,
    ].join("\n");

    try {
      await navigator.clipboard.writeText(summary);
      setCopied(true);
      toast.success(t.aboutInfoCopied);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      toast.error("Could not copy to clipboard");
    }
  };

  return (
    <div className="flex h-full flex-col overflow-hidden bg-background text-foreground select-none">
      {/* Blended Titlebar */}
      <header className="shrink-0">
        <div className="native-titlebar drag-region flex items-center px-4">
          <div className="w-[74px] shrink-0" aria-hidden="true" />
          <span className="pointer-events-none flex-1 text-center text-xs font-medium text-muted-foreground">
            {t.aboutStarpatch}
          </span>
          <div className="w-[74px] shrink-0" aria-hidden="true" />
        </div>
      </header>

      {/* Main About Content */}
      <main className="flex min-h-0 flex-1 flex-col items-center justify-between px-6 pt-2 pb-6">
        <div className="flex flex-col items-center text-center">
          <div
            data-slot="about-mark"
            className="mb-3 flex size-14 items-center justify-center rounded-2xl bg-primary/12 text-primary ring-1 ring-primary/20"
          >
            <SparklesIcon className="size-7 text-starlight" />
          </div>

          <h1 className="text-xl font-bold tracking-[-0.02em]">
            starpatch <span className="text-starlight">✦</span>
          </h1>

          <div className="mt-1.5 flex items-center gap-2">
            <Badge variant="secondary" className="tabular-nums">
              v{version}
            </Badge>
            <span className="text-xs text-muted-foreground">{t.aboutSubtitle}</span>
          </div>
        </div>

        {/* App & Environment Details */}
        <Card role="region" aria-label={t.aboutStarpatch} className="w-full divide-y text-xs">
          {details.map(({ label, value, found }) => (
            <div key={label} className="flex items-center justify-between gap-3 px-3.5 py-2.5">
              <span className="text-muted-foreground">{label}</span>
              <span
                className={cn(
                  "font-medium",
                  found && "text-primary",
                  found === false && "text-muted-foreground",
                )}
              >
                {value}
              </span>
            </div>
          ))}
        </Card>

        {/* Actions */}
        <div className="flex w-full justify-center">
          <Button
            variant="outline"
            size="sm"
            onClick={() => void handleCopyInfo()}
            className="gap-1.5 px-4"
          >
            {copied ? (
              <CheckIcon className="size-3.5 text-primary" />
            ) : (
              <CopyIcon className="size-3.5" />
            )}
            {t.aboutCopyInfo}
          </Button>
        </div>
      </main>

      <Toaster position="bottom-center" theme={state?.settings.theme} richColors />
    </div>
  );
}
