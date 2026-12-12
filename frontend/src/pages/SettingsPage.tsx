import { InfoIcon, MonitorIcon, MoonIcon, SunIcon } from "lucide-react";
import type { ColorScheme, LanguageCode, Settings, ThemeMode } from "@/api/client";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Switch } from "@/components/ui/switch";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import type { Messages } from "@/i18n";

const LANGUAGE_LABELS: Record<LanguageCode, string> = {
  en: "English",
  ko: "한국어",
};

const COLOR_SCHEME_OPTIONS: readonly {
  id: ColorScheme;
  swatches: readonly [string, string, string];
}[] = [
  { id: "rosepine", swatches: ["#191724", "#ebbcba", "#31748f"] },
  { id: "everforest", swatches: ["#2d353b", "#a7c080", "#dbbc7f"] },
  { id: "gruvbox", swatches: ["#282828", "#fe8019", "#fabd2f"] },
  { id: "nord", swatches: ["#2e3440", "#88c0d0", "#a3be8c"] },
];

function getColorSchemeLabel(scheme: ColorScheme, t: Messages): string {
  switch (scheme) {
    case "everforest":
      return t.colorSchemeEverforest;
    case "nord":
      return t.colorSchemeNord;
    case "gruvbox":
      return t.colorSchemeGruvbox;
    case "rosepine":
    default:
      return t.colorSchemeRosepine;
  }
}

function ColorSwatch({ colors }: { colors: readonly [string, string, string] }) {
  return (
    <span className="inline-flex items-center -space-x-1" aria-hidden="true">
      {colors.map((hex) => (
        <span
          key={hex}
          className="size-2.5 rounded-full ring-1 ring-border"
          style={{ backgroundColor: hex }}
        />
      ))}
    </span>
  );
}

export function SettingsPage({
  settings,
  appVersion,
  t,
  onUpdateSettings,
  onOpenAbout,
}: {
  settings: Settings;
  appVersion: string;
  t: Messages;
  onUpdateSettings: (patch: Partial<Settings>) => void;
  onOpenAbout: () => void;
}) {
  return (
    <ScrollArea className="h-full w-full">
      <div className="w-full max-w-full space-y-5 px-5 py-5">
        {/* Appearance */}
        <section className="space-y-2">
          <h2 className="px-1 text-xs font-medium text-muted-foreground">
            {t.settingsAppearance}
          </h2>
          <div className="overflow-hidden rounded-xl border bg-card">
            <div className="flex items-center justify-between gap-4 px-4 py-4">
              <div className="min-w-0 space-y-0.5">
                <p className="text-sm font-medium">{t.settingsColorScheme}</p>
                <p className="text-xs text-muted-foreground">{t.settingsColorSchemeDesc}</p>
              </div>
              <Select
                value={settings.color_scheme}
                onValueChange={(val) => {
                  const option = COLOR_SCHEME_OPTIONS.find(({ id }) => id === val);
                  if (option) onUpdateSettings({ color_scheme: option.id });
                }}
              >
                <SelectTrigger
                  size="default"
                  aria-label={t.settingsColorScheme}
                  className="w-[164px] bg-card"
                >
                  <SelectValue>
                    {(() => {
                      const activeOption =
                        COLOR_SCHEME_OPTIONS.find((opt) => opt.id === settings.color_scheme) ??
                        COLOR_SCHEME_OPTIONS[0];
                      return (
                        <span className="inline-flex items-center gap-2">
                          <ColorSwatch colors={activeOption.swatches} />
                          <span>{getColorSchemeLabel(activeOption.id, t)}</span>
                        </span>
                      );
                    })()}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent align="end" alignItemWithTrigger={false}>
                  {COLOR_SCHEME_OPTIONS.map((opt) => (
                    <SelectItem key={opt.id} value={opt.id}>
                      <span className="inline-flex items-center gap-2">
                        <ColorSwatch colors={opt.swatches} />
                        <span>{getColorSchemeLabel(opt.id, t)}</span>
                      </span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <Separator />
            <div className="flex items-center justify-between gap-4 px-4 py-4">
              <div className="min-w-0 space-y-0.5">
                <p className="text-sm font-medium">{t.settingsTheme}</p>
                <p className="text-xs text-muted-foreground">{t.settingsThemeDesc}</p>
              </div>
              <ToggleGroup
                value={[settings.theme]}
                multiple={false}
                variant="outline"
                size="default"
                spacing={0}
                onValueChange={(vals) => {
                  const next = vals[0] as ThemeMode | undefined;
                  if (next) onUpdateSettings({ theme: next });
                }}
                aria-label={t.settingsTheme}
              >
                <ToggleGroupItem value="system" className="gap-1.5 text-xs">
                  <MonitorIcon className="size-3.5" />
                  {t.themeSystem}
                </ToggleGroupItem>
                <ToggleGroupItem value="light" className="gap-1.5 text-xs">
                  <SunIcon className="size-3.5" />
                  {t.themeLight}
                </ToggleGroupItem>
                <ToggleGroupItem value="dark" className="gap-1.5 text-xs">
                  <MoonIcon className="size-3.5" />
                  {t.themeDark}
                </ToggleGroupItem>
              </ToggleGroup>
            </div>
          </div>
        </section>

        {/* Language */}
        <section className="space-y-2">
          <h2 className="px-1 text-xs font-medium text-muted-foreground">
            {t.settingsLanguageSection}
          </h2>
          <div className="overflow-hidden rounded-xl border bg-card">
            <div className="flex items-center justify-between gap-4 px-4 py-4">
              <div className="min-w-0 space-y-0.5">
                <p className="text-sm font-medium">{t.settingsLanguage}</p>
                <p className="text-xs text-muted-foreground">{t.settingsLanguageDesc}</p>
              </div>
              <Select
                value={settings.language}
                onValueChange={(val) => {
                  if (val === "en" || val === "ko") {
                    onUpdateSettings({ language: val });
                  }
                }}
              >
                <SelectTrigger
                  size="default"
                  aria-label={t.settingsLanguage}
                  className="w-[150px] bg-card"
                >
                  <SelectValue>{LANGUAGE_LABELS[settings.language]}</SelectValue>
                </SelectTrigger>
                <SelectContent align="end" alignItemWithTrigger={false}>
                  <SelectItem value="en">{LANGUAGE_LABELS.en}</SelectItem>
                  <SelectItem value="ko">{LANGUAGE_LABELS.ko}</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
        </section>

        {/* macOS Menu Bar */}
        <section className="space-y-2">
          <h2 className="px-1 text-xs font-medium text-muted-foreground">
            {t.settingsMacosSection}
          </h2>
          <div className="overflow-hidden rounded-xl border bg-card">
            <div className="flex items-center justify-between gap-4 px-4 py-4">
              <div className="min-w-0 space-y-0.5">
                <p className="text-sm font-medium">{t.settingsMenuBar}</p>
                <p className="text-xs text-muted-foreground">{t.settingsMenuBarDesc}</p>
              </div>
              <Switch
                checked={settings.show_in_menu_bar}
                onCheckedChange={(checked) => onUpdateSettings({ show_in_menu_bar: checked })}
                aria-label={t.settingsMenuBar}
              />
            </div>
          </div>
        </section>

        {/* About */}
        <section className="space-y-2">
          <h2 className="px-1 text-xs font-medium text-muted-foreground">
            {t.settingsAboutSection}
          </h2>
          <div className="overflow-hidden rounded-xl border bg-card">
            <div className="flex items-center justify-between gap-4 px-4 py-4">
              <div className="min-w-0 space-y-0.5">
                <div className="flex items-center gap-2">
                  <p className="text-sm font-medium">{t.aboutStarpatch}</p>
                  <span className="text-xs text-muted-foreground tabular-nums">
                    v{appVersion}
                  </span>
                </div>
                <p className="text-xs text-muted-foreground">{t.aboutStarpatchDesc}</p>
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={onOpenAbout}
                className="shrink-0 gap-1.5"
              >
                <InfoIcon className="size-3.5" />
                {t.aboutOpenButton}
              </Button>
            </div>
          </div>
        </section>
      </div>
    </ScrollArea>
  );
}
