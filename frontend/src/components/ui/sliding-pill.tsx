import { useCallback, useEffect, useLayoutEffect, useRef } from "react";
import { draggable } from "@/lib/drag";
import { Jelly, stretched } from "@/lib/jelly";
import { reducedMotion } from "@/lib/motion";

/** How each kind of switch marks its chosen option. */
const CHOSEN = '[data-pressed], [aria-selected="true"]';

/** How far the pill may stretch, in px. A bit more while it is dragged. */
const stretchLimit = (width: number, dragged: boolean) =>
  dragged ? 4 + width * 0.08 : 2 + width * 0.04;

/** Where an option is inside its switch: exactly what the pill has to cover. */
function measure(option: HTMLElement) {
  // offsetLeft and offsetWidth would be simpler, but they are rounded. Boxes on
  // screen are exact, but smaller than real while a dialog is still growing,
  // so undo that scale.
  const group = option.parentElement!;
  const box = group.getBoundingClientRect();
  const scale = box.width / parseFloat(getComputedStyle(group).width) || 1;
  const left = (option.getBoundingClientRect().left - box.left) / scale - group.clientLeft;
  const width = parseFloat(getComputedStyle(option).width) || 0;
  return { option, left, width, center: left + width / 2 };
}
type Stop = ReturnType<typeof measure>;

/** The pill's place for any center. Options differ in width, so in between two
    options it is a blend of both. */
function blend(stops: Stop[], center: number) {
  const next = Math.max(1, stops.findIndex((stop) => stop.center >= center));
  const [a, b] = [stops[next - 1], stops[next]];
  const t = (center - a.center) / (b.center - a.center);
  return { left: a.left + (b.left - a.left) * t, width: a.width + (b.width - a.width) * t };
}

/**
 * The pill behind the chosen option of a switch. Put it first inside the
 * switch. When the choice changes, it slides over from the old option. It can
 * also be dragged to another option. lib/jelly.ts makes it stretch.
 */
export function SlidingPill() {
  const ref = useRef<HTMLSpanElement>(null);
  const lastChosen = useRef<Element | null>(null);
  const stops = useRef<Stop[]>([]);
  const jelly = useRef<Jelly | null>(null);
  const dragging = useRef(false);

  const draw = useCallback((center: number, stretch: number) => {
    const all = stops.current;
    const last = all[all.length - 1];
    const inside = Math.min(last.center, Math.max(all[0].center, center));
    const { left, width } = blend(all, inside);
    const walls = { min: all[0].left, max: last.left + last.width };
    const shape = stretched(left, width, stretch, walls);
    const style = ref.current!.style;
    style.left = `${shape.left}px`;
    style.width = `${shape.width}px`;
  }, []);

  const measureAll = useCallback(() => {
    const options = ref.current!.parentElement!.querySelectorAll<HTMLElement>("button");
    stops.current = [...options].map(measure);
  }, []);

  /** Puts the pill on the chosen option, sliding there if the choice changed. */
  const place = useCallback(() => {
    const pill = ref.current!;
    const chosen = pill.parentElement!.querySelector<HTMLElement>(CHOSEN);
    pill.hidden = !chosen;
    if (!chosen) return;
    const { left, width, center } = measure(chosen);

    // Don't slide when the switch first appears, is resized, or is hidden.
    const changed = lastChosen.current !== null && lastChosen.current !== chosen;
    if (changed && width > 0 && !reducedMotion()) {
      lastChosen.current = chosen;
      measureAll();
      jelly.current!.glideTo(center, stretchLimit(width, false));
      return;
    }
    // When the jelly has arrived, it calls place() again.
    if (dragging.current || jelly.current!.busy) return;
    lastChosen.current = chosen;
    jelly.current!.reset(center);
    pill.style.left = `${left}px`;
    pill.style.width = `${width}px`;
  }, [measureAll]);

  // After every render: the parent re-renders when its choice changes. A
  // layout effect runs before the screen is painted, so nothing flashes.
  useLayoutEffect(() => {
    jelly.current ??= new Jelly(draw, place);
    place();
  });

  // The switch can also change size without a render, like the sidebar's.
  useEffect(() => {
    const observer = new ResizeObserver(place);
    observer.observe(ref.current!.parentElement!);
    return () => {
      observer.disconnect();
      jelly.current?.stop();
    };
  }, [place]);

  // Drag the pill, by pressing the chosen option.
  useEffect(() => {
    const group = ref.current!.parentElement!;
    return draggable(group, (pressed) => {
      const chosen = group.querySelector<HTMLElement>(CHOSEN);
      if (!chosen?.contains(pressed)) return null;
      measureAll();
      const { center: start, width } = measure(chosen);
      const limit = stretchLimit(width, true);
      const centers = stops.current.map((stop) => stop.center);
      const at = (dx: number) =>
        Math.min(centers[centers.length - 1], Math.max(centers[0], start + dx));

      return {
        move: (dx) => {
          dragging.current = true;
          if (reducedMotion()) draw(at(dx), 0);
          else jelly.current!.hold(at(dx), limit);
        },
        end: (dx) => {
          dragging.current = false;
          const distance = (stop: Stop) => Math.abs(stop.center - at(dx ?? 0));
          const nearest = stops.current.reduce((a, b) => (distance(b) < distance(a) ? b : a));
          // It's on its way there already, so place() has nothing to slide. If
          // the choice isn't accepted, place() finds the old one and goes back.
          lastChosen.current = nearest.option;
          if (!reducedMotion()) jelly.current!.glideTo(nearest.center, limit);
          if (nearest.option !== chosen) nearest.option.click();
          if (reducedMotion()) requestAnimationFrame(() => ref.current && place());
        },
      };
    });
  }, [draw, measureAll, place]);

  return <span ref={ref} data-slot="sliding-pill" aria-hidden="true" />;
}
