import { useEffect, useState } from "react";
import { CheckIcon, CopyIcon, SparklesIcon } from "lucide-react";
import { toast } from "sonner";
import {
  closeAboutWindow,
  getAboutState,
  showAboutWindow,
  subscribeBackendEvents,
  type AppState,
  type ColorScheme,
  type LanguageCode,
  type PlatformName,
  type ThemeMode,
} from "@/api/client";
import { TrafficLights } from "@/components/TrafficLights";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { Toaster } from "@/components/ui/sonner";
import { useSyncTheme } from "@/hooks/useSyncTheme";
import { getMessages } from "@/i18n";

const PLATFORM_LABELS: Record<PlatformName, string> = {
  macos: "macOS",
  windows: "Windows",
  linux: "Linux",
};

const RUNTIME_STACK = "Tauri · React · Rust";

export function AboutWindow() {
  const [state, setState] = useState<Pick<AppState, "settings" | "status"> | null>(null);
  const [ready, setReady] = useState(false);
  const [theme, setTheme] = useState<ThemeMode>("system");
  const [colorScheme, setColorScheme] = useState<ColorScheme>("rosepine");
  const [language, setLanguage] = useState<LanguageCode>("en");
  const [copied, setCopied] = useState(false);

  useSyncTheme(theme, colorScheme);
  const t = getMessages(language);

  useEffect(() => {
    let active = true;
    void getAboutState()
      .then((loaded) => {
        if (!active) return;
        setState(loaded);
        setTheme(loaded.settings.theme);
        setColorScheme(loaded.settings.color_scheme);
        setLanguage(loaded.settings.language);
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
        const nextTheme = event.payload.theme;
        if (nextTheme === "system" || nextTheme === "light" || nextTheme === "dark") {
          setTheme(nextTheme);
        }
        const nextScheme = event.payload.color_scheme;
        if (
          nextScheme === "rosepine" ||
          nextScheme === "everforest" ||
          nextScheme === "gruvbox" ||
          nextScheme === "nord"
        ) {
          setColorScheme(nextScheme);
        }
        const nextLang = event.payload.language;
        if (nextLang === "en" || nextLang === "ko") {
          setLanguage(nextLang);
        }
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
  const useCustomTrafficLights = state?.status.use_custom_traffic_lights ?? false;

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
        {useCustomTrafficLights ? (
          <div className="flex h-11 items-center pl-4">
            <TrafficLights closeOnly onClose={() => void closeAboutWindow()} />
            <div data-tauri-drag-region="" className="flex h-full flex-1 items-center justify-center pr-[74px]">
              <span className="pointer-events-none text-xs font-medium text-muted-foreground">
                {t.aboutStarpatch}
              </span>
            </div>
          </div>
        ) : (
          <div className="native-titlebar flex items-center px-4" data-tauri-drag-region="">
            <div className="w-[74px] shrink-0" aria-hidden="true" />
            <span className="pointer-events-none flex-1 text-center text-xs font-medium text-muted-foreground">
              {t.aboutStarpatch}
            </span>
            <div className="w-[74px] shrink-0" aria-hidden="true" />
          </div>
        )}
      </header>

      {/* Main About Content */}
      <main className="flex min-h-0 flex-1 flex-col items-center justify-between px-6 pt-2 pb-6">
        <div className="flex flex-col items-center text-center">
          <div className="mb-3 flex size-14 items-center justify-center rounded-2xl bg-primary/12 text-primary ring-1 ring-primary/20">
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
        <section
          aria-label={t.aboutStarpatch}
          className="w-full overflow-hidden rounded-xl border bg-card text-xs"
        >
          <div className="flex items-center justify-between gap-3 px-3.5 py-2.5">
            <span className="text-muted-foreground">{t.aboutPlatform}</span>
            <span className="font-medium">{platformLabel}</span>
          </div>
          <Separator />
          <div className="flex items-center justify-between gap-3 px-3.5 py-2.5">
            <span className="text-muted-foreground">{t.aboutRuntime}</span>
            <span className="font-medium">{RUNTIME_STACK}</span>
          </div>
          <Separator />
          <div className="flex items-center justify-between gap-3 px-3.5 py-2.5">
            <span className="text-muted-foreground">{t.aboutStardewStatus}</span>
            <span
              className={
                state?.status.game_found
                  ? "font-medium text-primary"
                  : "font-medium text-muted-foreground"
              }
            >
              {gameStatusLabel}
            </span>
          </div>
          <Separator />
          <div className="flex items-center justify-between gap-3 px-3.5 py-2.5">
            <span className="text-muted-foreground">{t.aboutSmapiStatus}</span>
            <span
              className={
                state?.status.smapi_installed
                  ? "font-medium text-primary"
                  : "font-medium text-muted-foreground"
              }
            >
              {smapiStatusLabel}
            </span>
          </div>
        </section>

        {/* Actions */}
        <div className="flex w-full justify-center">
          <Button
            variant="outline"
            size="sm"
            onClick={() => void handleCopyInfo()}
            className="gap-1.5 px-4"
          >
            {copied ? <CheckIcon className="size-3.5 text-primary" /> : <CopyIcon className="size-3.5" />}
            {t.aboutCopyInfo}
          </Button>
        </div>
      </main>

      <Toaster position="bottom-center" theme={theme} richColors />
    </div>
  );
}
