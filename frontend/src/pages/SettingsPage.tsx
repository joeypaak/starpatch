import { InfoIcon, MonitorIcon, MoonIcon, SunIcon } from "lucide-react";
import type { ColorScheme, LanguageCode, Settings } from "@/api/client";
import { Choice } from "@/components/Choice";
import { Section, SettingRow } from "@/components/Section";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import type { Messages } from "@/i18n";

const LANGUAGES: Record<LanguageCode, string> = {
  en: "English",
  ko: "한국어",
};

/** The name of each scheme (a key of Messages) and three of its colors. */
const COLOR_SCHEMES = {
  default: { label: "colorSchemeDefault", swatches: ["#22211f", "#8fb3e8", "#c98a42"] },
  rosepine: { label: "colorSchemeRosepine", swatches: ["#191724", "#ebbcba", "#31748f"] },
  everforest: { label: "colorSchemeEverforest", swatches: ["#2d353b", "#a7c080", "#dbbc7f"] },
  gruvbox: { label: "colorSchemeGruvbox", swatches: ["#282828", "#fe8019", "#fabd2f"] },
  nord: { label: "colorSchemeNord", swatches: ["#2e3440", "#88c0d0", "#a3be8c"] },
} as const satisfies Record<ColorScheme, { label: keyof Messages; swatches: readonly string[] }>;

function SchemeName({ scheme, t }: { scheme: ColorScheme; t: Messages }) {
  const { label, swatches } = COLOR_SCHEMES[scheme];
  return (
    <span className="inline-flex items-center gap-2">
      <span className="inline-flex items-center -space-x-1" aria-hidden="true">
        {swatches.map((color) => (
          <span
            key={color}
            className="size-2.5 rounded-full ring-1 ring-border"
            style={{ backgroundColor: color }}
          />
        ))}
      </span>
      <span>{t[label]}</span>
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
        <Section title={t.settingsAppearance}>
          <SettingRow title={t.settingsColorScheme} description={t.settingsColorSchemeDesc}>
            <Select
              value={settings.color_scheme}
              onValueChange={(scheme) => {
                if (scheme) onUpdateSettings({ color_scheme: scheme });
              }}
            >
              <SelectTrigger aria-label={t.settingsColorScheme} className="w-[164px]">
                <SelectValue>
                  <SchemeName scheme={settings.color_scheme} t={t} />
                </SelectValue>
              </SelectTrigger>
              <SelectContent align="end" alignItemWithTrigger={false}>
                {(Object.keys(COLOR_SCHEMES) as ColorScheme[]).map((scheme) => (
                  <SelectItem key={scheme} value={scheme}>
                    <SchemeName scheme={scheme} t={t} />
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </SettingRow>
          <SettingRow title={t.settingsTheme} description={t.settingsThemeDesc}>
            <Choice
              label={t.settingsTheme}
              value={settings.theme}
              onChange={(theme) => onUpdateSettings({ theme })}
              options={[
                {
                  value: "system",
                  content: (
                    <>
                      <MonitorIcon className="size-3.5" />
                      {t.themeSystem}
                    </>
                  ),
                },
                {
                  value: "light",
                  content: (
                    <>
                      <SunIcon className="size-3.5" />
                      {t.themeLight}
                    </>
                  ),
                },
                {
                  value: "dark",
                  content: (
                    <>
                      <MoonIcon className="size-3.5" />
                      {t.themeDark}
                    </>
                  ),
                },
              ]}
            />
          </SettingRow>
          <SettingRow title={t.settingsDesign} description={t.settingsDesignDesc}>
            <Choice
              label={t.settingsDesign}
              value={settings.design}
              onChange={(design) => onUpdateSettings({ design })}
              options={[
                { value: "soft", content: t.designSoft },
                { value: "flat", content: t.designFlat },
              ]}
            />
          </SettingRow>
          <SettingRow title={t.settingsAnimations} description={t.settingsAnimationsDesc}>
            <Choice
              label={t.settingsAnimations}
              value={settings.animations}
              onChange={(animations) => onUpdateSettings({ animations })}
              options={[
                { value: "vivid", content: t.animationsVivid },
                { value: "reduced", content: t.animationsReduced },
              ]}
            />
          </SettingRow>
        </Section>

        <Section title={t.settingsLanguageSection}>
          <SettingRow title={t.settingsLanguage} description={t.settingsLanguageDesc}>
            <Select
              value={settings.language}
              onValueChange={(language) => {
                if (language) onUpdateSettings({ language });
              }}
            >
              <SelectTrigger aria-label={t.settingsLanguage} className="w-[150px]">
                <SelectValue>{LANGUAGES[settings.language]}</SelectValue>
              </SelectTrigger>
              <SelectContent align="end" alignItemWithTrigger={false}>
                <SelectItem value="en">{LANGUAGES.en}</SelectItem>
                <SelectItem value="ko">{LANGUAGES.ko}</SelectItem>
              </SelectContent>
            </Select>
          </SettingRow>
        </Section>

        <Section title={t.settingsSystemSection}>
          <SettingRow title={t.settingsMenuBar} description={t.settingsMenuBarDesc}>
            <Switch
              checked={settings.show_in_menu_bar}
              onCheckedChange={(checked) => onUpdateSettings({ show_in_menu_bar: checked })}
              aria-label={t.settingsMenuBar}
            />
          </SettingRow>
        </Section>

        <Section title={t.settingsAboutSection}>
          <SettingRow
            title={
              <span className="flex items-center gap-2">
                {t.aboutStarpatch}
                <span className="text-xs font-normal text-muted-foreground tabular-nums">
                  v{appVersion}
                </span>
              </span>
            }
            description={t.aboutStarpatchDesc}
          >
            <Button variant="outline" size="sm" onClick={onOpenAbout}>
              <InfoIcon className="size-3.5" />
              {t.aboutOpenButton}
            </Button>
          </SettingRow>
        </Section>
      </div>
    </ScrollArea>
  );
}
