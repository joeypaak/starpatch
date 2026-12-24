import { useSyncExternalStore } from "react";
import type { Animations } from "@/api/client";

/**
 * The Animations setting ends up as <html data-motion="vivid"> or "reduced".
 * styles/motion.css reads it for everything CSS can animate; code that moves
 * things itself asks reducedMotion().
 */
const system = window.matchMedia("(prefers-reduced-motion: reduce)");
const listeners = new Set<() => void>();

/** Applies the setting. The system's own Reduce Motion always wins.
    Call the returned function to stop watching the system. */
export function applyMotion(setting: Animations): () => void {
  const apply = () => {
    const reduced = setting === "reduced" || system.matches;
    document.documentElement.dataset.motion = reduced ? "reduced" : "vivid";
    for (const tell of listeners) tell();
  };
  apply();
  system.addEventListener("change", apply);
  return () => system.removeEventListener("change", apply);
}

export function reducedMotion(): boolean {
  return document.documentElement.dataset.motion === "reduced";
}

/** The same for a component, which renders again when it changes. */
export function useReducedMotion(): boolean {
  return useSyncExternalStore(subscribe, reducedMotion);
}

function subscribe(tell: () => void) {
  listeners.add(tell);
  return () => listeners.delete(tell);
}
