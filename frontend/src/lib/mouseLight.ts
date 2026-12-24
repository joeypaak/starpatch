import { reducedMotion } from "./motion";

/**
 * The moving light of the "Soft 3D" design.
 *
 * When the mouse comes close to a button or switch, a soft pool of light
 * appears on it and follows the pointer. This file only works out how close
 * the pointer is and where; styles/design.css draws the light. React is not
 * involved, so moving the mouse never re-renders the app.
 */
const LIT = [
  '.group\\/button:not([data-variant="ghost"], [data-variant="link"])',
  '[data-slot="select-trigger"]',
  '[data-slot="switch"]',
  '[data-slot="toggle-group"]',
  '[data-slot="tabs-list"]',
  '[data-slot="sliding-pill"]',
  '[data-slot="profile-pill"][data-selected]',
].join(",");

/** What covers the rest of the window while it is open. */
const ON_TOP =
  '[data-slot="dialog-content"], [data-slot="alert-dialog-content"], [data-slot="play-drawer"][role="dialog"]';

const NEAR = 70; // px from the element's edge; further away there is no light

/** Starts following the mouse. Call the returned function to stop. */
export function startMouseLight(): () => void {
  const pointer = { x: 0, y: 0 };
  let lit: HTMLElement[] = []; // the elements that have light on them now
  let frame = 0; // id of the scheduled update; 0 = none

  const update = () => {
    frame = 0;
    // With a dialog open, leave the dimmed window behind it alone.
    const scope = document.querySelector(ON_TOP) ?? document;
    // Measure everything first, then change styles. Mixing the two would make
    // the browser redo its layout for every element.
    const near = [...scope.querySelectorAll<HTMLElement>(LIT)]
      .map((el) => {
        const box = el.getBoundingClientRect();
        const gapX = Math.max(box.left - pointer.x, 0, pointer.x - box.right);
        const gapY = Math.max(box.top - pointer.y, 0, pointer.y - box.bottom);
        return {
          el,
          x: pointer.x - box.left,
          y: pointer.y - box.top,
          light: 1 - Math.hypot(gapX, gapY) / NEAR, // 1 = on it, 0 = too far
        };
      })
      .filter((item) => item.light > 0);

    turnOff();
    for (const { el, x, y, light } of near) {
      el.style.setProperty("--light-x", `${x.toFixed(1)}px`);
      el.style.setProperty("--light-y", `${y.toFixed(1)}px`);
      el.style.setProperty("--light", light.toFixed(3));
    }
    lit = near.map((item) => item.el);
  };

  const turnOff = () => {
    for (const el of lit) el.style.removeProperty("--light");
    lit = [];
  };

  const onMove = (e: PointerEvent) => {
    if (e.pointerType === "touch") return;
    if (reducedMotion()) return stop();
    pointer.x = e.clientX;
    pointer.y = e.clientY;
    // The mouse can report many moves per frame; one update is enough.
    if (!frame) frame = requestAnimationFrame(update);
  };
  const stop = () => {
    cancelAnimationFrame(frame);
    frame = 0;
    turnOff();
  };

  const root = document.documentElement;
  window.addEventListener("pointermove", onMove, { passive: true });
  root.addEventListener("pointerleave", stop);
  return () => {
    window.removeEventListener("pointermove", onMove);
    root.removeEventListener("pointerleave", stop);
    stop();
  };
}
