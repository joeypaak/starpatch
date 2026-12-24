import { useEffect, useRef, useState } from "react";
import { colorTitlebar, type Settings } from "@/api/client";
import { switchColors } from "@/lib/colors";
import { applyMotion } from "@/lib/motion";
import { startMouseLight } from "@/lib/mouseLight";
import { isWindows } from "@/lib/platform";

const SYSTEM_DARK = window.matchMedia("(prefers-color-scheme: dark)");

/** Whether the system is dark now. */
function useSystemDark(): boolean {
  const [dark, setDark] = useState(SYSTEM_DARK.matches);
  useEffect(() => {
    const onChange = (e: MediaQueryListEvent) => setDark(e.matches);
    SYSTEM_DARK.addEventListener("change", onChange);
    return () => SYSTEM_DARK.removeEventListener("change", onChange);
  }, []);
  return dark;
}

type Appearance = Pick<Settings, "theme" | "color_scheme" | "design" | "animations">;

/** Until the saved settings are read. The real defaults are in Go (internal/store). */
const BEFORE_LOADING: Appearance = {
  theme: "system",
  color_scheme: "default",
  design: "soft",
  animations: "vivid",
};

/**
 * Applies the settings that change how the whole app looks. They end up on
 * <html>, where index.css and the files in styles/ read them. `settings` is
 * null while they are loading.
 */
export function useAppearance(settings: Appearance | null) {
  const systemDark = useSystemDark();
  const { theme, color_scheme, design, animations } = settings ?? BEFORE_LOADING;
  const dark = theme === "system" ? systemDark : theme === "dark";
  const loaded = settings !== null;

  // The colors glide, but not while the app is starting and the saved ones have
  // only just been read.
  const canGlide = useRef(false);
  useEffect(() => {
    const background = switchColors(color_scheme, dark, canGlide.current);
    // Only a detail, so there is nothing to tell the user if it fails.
    if (isWindows && loaded) colorTitlebar(dark, background).catch(() => {});
    canGlide.current = loaded;
  }, [color_scheme, dark, loaded]);

  // Soft 3D also needs the light that follows the mouse. React calls the
  // returned function to stop it when the design changes.
  useEffect(() => {
    document.documentElement.dataset.design = design;
    if (design === "soft") return startMouseLight();
  }, [design]);

  useEffect(() => applyMotion(animations), [animations]);
}
