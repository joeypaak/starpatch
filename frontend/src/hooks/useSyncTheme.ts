import { useEffect } from "react";
import type { ColorScheme, ThemeMode } from "@/api/client";

export function useSyncTheme(theme: ThemeMode, colorScheme: ColorScheme = "rosepine") {
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = colorScheme;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");

    const apply = () => {
      const isDark = theme === "dark" || (theme === "system" && mq.matches);
      root.classList.toggle("dark", isDark);
    };

    apply();
    if (theme === "system") {
      mq.addEventListener("change", apply);
      return () => mq.removeEventListener("change", apply);
    }
    return undefined;
  }, [theme, colorScheme]);
}
