import type { ColorScheme } from "@/api/client";
import { reducedMotion } from "./motion";

/**
 * The colors in index.css and styles/design.css that differ between schemes, or
 * between dark and light. A color missing here still works, but it jumps instead
 * of gliding.
 */
const COLORS = [
  "--background", "--foreground", "--card", "--card-foreground", "--popover", "--popover-foreground",
  "--primary", "--primary-foreground", "--secondary", "--secondary-foreground",
  "--muted", "--muted-foreground", "--accent", "--accent-foreground",
  "--destructive", "--border", "--input", "--ring", "--starlight", "--starlight-ink",
  "--button", "--button-foreground", "--button-border", "--button-hover",
  "--chosen", "--chosen-border", "--marker", "--switch-off",
  "--raised", "--groove", "--tray", "--pressed", "--knob", "--edge-light",
  "--shade", "--shade-groove", "--sheet-near", "--sheet-far", "--float-near", "--float-far",
];
const NUMBERS = ["--glow-strength"];

/**
 * In dark mode these are thin layers that let the surface below show through; in
 * light mode they are bright. Halfway, they would shine on a surface that is
 * already getting dark. So they are only bright while the surface is light.
 */
const THIN_IN_DARK = ["--groove", "--switch-off", "--edge-light", "--glow-strength"];
const THIN_PART = 0.7; // of the way that they are thin

// To the browser, a CSS variable is just text. Only when it knows that a
// variable holds a color can it work out the colors in between.
const register = (name: string, syntax: string, initialValue: string) => {
  try {
    CSS.registerProperty({ name, syntax, inherits: true, initialValue });
  } catch {
    // Registered already: the dev server ran this file again after a change.
  }
};
for (const name of COLORS) register(name, "<color>", "transparent");
for (const name of NUMBERS) register(name, "<number>", "0");

function currentValues(root: HTMLElement): Keyframe {
  const style = getComputedStyle(root);
  return Object.fromEntries(
    [...COLORS, ...NUMBERS].map((name) => [name, style.getPropertyValue(name)]),
  );
}

let running: Animation | null = null;
let background = ""; // of the page, when it has finished changing

/**
 * Switches the page to other colors. With `glide`, every color moves there at
 * the same pace, and the page stays usable meanwhile. Returns the new background.
 */
export function switchColors(scheme: ColorScheme, dark: boolean, glide: boolean): string {
  const root = document.documentElement;
  const wasDark = root.classList.contains("dark");
  background ||= getComputedStyle(root).getPropertyValue("--background");
  if (root.dataset.theme === scheme && wasDark === dark) return background;
  const apply = () => {
    root.dataset.theme = scheme;
    root.classList.toggle("dark", dark);
  };
  if (!glide) {
    apply();
    return (background = getComputedStyle(root).getPropertyValue("--background"));
  }

  const before = currentValues(root); // halfway, if it is still changing
  running?.cancel();
  apply();
  const after = currentValues(root);
  background = String(after["--background"]);
  const steps = [before, after];
  if (wasDark !== dark) {
    const thin: Keyframe = { offset: dark ? 1 - THIN_PART : THIN_PART };
    for (const name of THIN_IN_DARK) thin[name] = (dark ? after : before)[name];
    steps.splice(1, 0, thin);
  }
  const animation = root.animate(steps, {
    duration: reducedMotion() ? 160 : 320,
    easing: "ease-in-out",
  });
  running = animation;

  // Many buttons and rows fade by themselves when their color changes, for
  // hovering. Here they would trail behind, so motion.css turns that off.
  root.setAttribute("data-colors-gliding", "");
  animation.onfinish = () => {
    root.removeAttribute("data-colors-gliding");
    running = null;
  };
  return background;
}
