/** What to do during one drag. `dx` is how far the pointer went, in px. */
interface Drag {
  move: (dx: number) => void;
  /** The pointer was let go. `null` means the system interrupted the drag. */
  end: (dx: number | null) => void;
}

const THRESHOLD = 3; // px; a press that moves less than this is still a click

/**
 * Makes something inside `el` draggable sideways, with a mouse or a finger.
 * `begin` runs at each press and returns what to do, or null for "not here".
 * Call the returned function to stop listening.
 */
export function draggable(
  el: HTMLElement,
  begin: (pressed: Element) => Drag | null,
): () => void {
  let stop = () => {};

  const onDown = (down: PointerEvent) => {
    if (down.button !== 0 || !down.isPrimary) return;
    const drag = begin(down.target as Element);
    if (!drag) return;
    let dragging = false;

    const onMove = (e: PointerEvent) => {
      if (e.pointerId !== down.pointerId) return;
      if (e.buttons === 0) return onEnd(e); // let go where we couldn't see it
      const dx = e.clientX - down.clientX;
      if (!dragging) {
        if (Math.abs(dx) < THRESHOLD) return;
        dragging = true;
        el.setAttribute("data-dragging", "");
      }
      drag.move(dx);
    };
    const onEnd = (e: PointerEvent) => {
      if (e.pointerId !== down.pointerId) return;
      stop();
      if (!dragging) return;
      ignoreNextClick();
      drag.end(e.type === "pointerup" ? e.clientX - down.clientX : null);
    };

    // On window, so the drag goes on when the pointer leaves the element.
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onEnd);
    window.addEventListener("pointercancel", onEnd);
    stop = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onEnd);
      window.removeEventListener("pointercancel", onEnd);
      el.removeAttribute("data-dragging");
    };
  };

  el.addEventListener("pointerdown", onDown);
  return () => {
    stop();
    el.removeEventListener("pointerdown", onDown);
  };
}

/** After a drag, the browser still reports a click where the button was let go.
    That would switch a second time. Clicks made by our own code pass. */
function ignoreNextClick() {
  const ignore = (e: MouseEvent) => {
    if (!e.isTrusted) return;
    e.preventDefault();
    e.stopImmediatePropagation();
  };
  window.addEventListener("click", ignore, { capture: true });
  // The click comes right after pointerup, before any timer runs.
  window.setTimeout(() => window.removeEventListener("click", ignore, { capture: true }));
}
