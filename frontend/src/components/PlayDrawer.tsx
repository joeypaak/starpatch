import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { ChevronDownIcon } from "lucide-react";
import {
  animate,
  motion,
  useMotionValue,
  useReducedMotion,
  useTransform,
  type AnimationPlaybackControls,
} from "motion/react";
import type { Messages } from "@/i18n";

const DRAWER_HEIGHT_RATIO = 0.82;
const FALLBACK_VIEWPORT_HEIGHT = 600;
export const PEEK_HEIGHT_PX = 28;
const DRAG_THRESHOLD_PX = 4;
const FLICK_VELOCITY_PX_PER_S = 350;
const OPEN_SNAP_THRESHOLD = 0.25;
const CLOSE_SNAP_THRESHOLD = 0.72;
export const MAX_BACKDROP_BLUR_PX = 6;

const INTERACTIVE_SELECTOR =
  'button, a, input, textarea, select, [role="button"], [contenteditable="true"]';

function getFallbackDrawerHeight(): number {
  if (typeof window !== "undefined" && window.innerHeight > 0) {
    return Math.round(window.innerHeight * DRAWER_HEIGHT_RATIO);
  }
  return Math.round(FALLBACK_VIEWPORT_HEIGHT * DRAWER_HEIGHT_RATIO);
}

function getClosedY(drawerHeight: number): number {
  return Math.max(1, drawerHeight - PEEK_HEIGHT_PX);
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function isInteractiveTarget(target: EventTarget | null, handleEl: HTMLElement | null): boolean {
  if (!(target instanceof Element)) return false;
  if (handleEl && handleEl.contains(target)) return false;
  return Boolean(target.closest(INTERACTIVE_SELECTOR));
}

export function PlayDrawer({
  open,
  onOpenChange,
  isRunning,
  t,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  isRunning: boolean;
  t: Messages;
  children: ReactNode;
}) {
  const prefersReducedMotion = useReducedMotion();
  // True while the sheet is open, being dragged above peek, or animating back to peek
  const [expanded, setExpanded] = useState(open);
  const [isDragging, setIsDragging] = useState(false);

  const drawerRef = useRef<HTMLElement | null>(null);
  const handleRef = useRef<HTMLButtonElement | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);

  const openRef = useRef(open);
  openRef.current = open;
  const expandedRef = useRef(expanded);
  expandedRef.current = expanded;
  const onOpenChangeRef = useRef(onOpenChange);
  onOpenChangeRef.current = onOpenChange;
  const prefersReducedMotionRef = useRef(prefersReducedMotion);
  prefersReducedMotionRef.current = prefersReducedMotion;

  const isDraggingRef = useRef(false);
  const suppressNextClickRef = useRef(false);
  const animationRef = useRef<AnimationPlaybackControls | null>(null);
  const dragCleanupRef = useRef<(() => void) | null>(null);

  const initialClosedY = getClosedY(getFallbackDrawerHeight());
  const closedYMv = useMotionValue(initialClosedY);
  const y = useMotionValue(open ? 0 : initialClosedY);

  const progress = useTransform([y, closedYMv], ([latestY, latestClosedY]: number[]) => {
    if (latestClosedY <= 0) return 0;
    return clamp(1 - latestY / latestClosedY, 0, 1);
  });

  const backdropOpacity = useTransform(progress, [0, 1], [0, 1]);
  const backdropBlur = useTransform(
    progress,
    (p) => `blur(${(p * MAX_BACKDROP_BLUR_PX).toFixed(2)}px)`,
  );
  const chevronOpacity = useTransform(progress, [0.15, 0.7], [0, 1]);
  const runningDotOpacity = useTransform(progress, [0, 0.4], [1, 0]);

  const measureClosedY = useCallback((): number => {
    const measured = drawerRef.current?.getBoundingClientRect().height ?? 0;
    const height = measured > 0 ? measured : getFallbackDrawerHeight();
    const closedY = getClosedY(height);
    closedYMv.set(closedY);
    return closedY;
  }, [closedYMv]);

  const stopAnimation = useCallback(() => {
    if (animationRef.current) {
      animationRef.current.stop();
      animationRef.current = null;
    }
  }, []);

  const animateTo = useCallback(
    (targetY: number, onComplete?: () => void) => {
      stopAnimation();
      const transition = prefersReducedMotionRef.current
        ? { duration: 0 }
        : { duration: 0.32, ease: [0.16, 1, 0.3, 1] as const };
      const controls = animate(y, targetY, transition);
      animationRef.current = controls;
      void controls.then(() => {
        if (animationRef.current === controls) {
          animationRef.current = null;
          onComplete?.();
        }
      });
    },
    [stopAnimation, y],
  );

  // Sync controlled `open` prop with expanded state and sheet position
  useLayoutEffect(() => {
    if (isDraggingRef.current) return;

    const closedY = measureClosedY();
    if (open) {
      if (!expandedRef.current) {
        y.set(closedY);
        setExpanded(true);
        expandedRef.current = true;
      }
      animateTo(0);
    } else if (expandedRef.current) {
      animateTo(closedY, () => {
        if (!openRef.current && !isDraggingRef.current) {
          setExpanded(false);
          expandedRef.current = false;
        }
      });
    } else {
      y.set(closedY);
    }
  }, [open, animateTo, measureClosedY, y]);

  // Keep closedYMv and resting y in sync on mount and viewport resize
  useEffect(() => {
    const updateHeight = () => {
      const nextClosedY = measureClosedY();
      if (!isDraggingRef.current && !animationRef.current) {
        y.set(openRef.current ? 0 : nextClosedY);
      }
    };
    updateHeight();

    const drawerEl = drawerRef.current;
    let observer: ResizeObserver | null = null;
    if (drawerEl && typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(updateHeight);
      observer.observe(drawerEl);
    }
    window.addEventListener("resize", updateHeight);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", updateHeight);
    };
  }, [measureClosedY, y]);

  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onOpenChangeRef.current(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open]);

  useEffect(() => {
    return () => {
      dragCleanupRef.current?.();
      stopAnimation();
    };
  }, [stopAnimation]);

  const startDragSession = useCallback(
    (event: ReactPointerEvent<HTMLElement>) => {
      if (event.button !== 0) return;

      dragCleanupRef.current?.();

      const startedExpanded = expandedRef.current;
      const startY = event.clientY;
      let lastY = startY;
      let lastTime = performance.now();
      let velocityY = 0;
      let hasMoved = false;
      let dragStartDrawerY = 0;
      let closedY = measureClosedY();

      const cleanup = () => {
        window.removeEventListener("pointermove", handlePointerMove);
        window.removeEventListener("pointerup", handlePointerEnd);
        window.removeEventListener("pointercancel", handlePointerEnd);
        dragCleanupRef.current = null;
      };

      const handlePointerMove = (moveEvent: PointerEvent) => {
        const deltaY = moveEvent.clientY - startY;

        if (!hasMoved) {
          if (!startedExpanded) {
            // While resting at the bottom peek lip, only begin dragging when pulling upward
            if (deltaY > -DRAG_THRESHOLD_PX) return;
          } else if (Math.abs(deltaY) < DRAG_THRESHOLD_PX) {
            return;
          }

          // If dragging inside scrollable drawer content (not the handle) and scrolled down, let content scroll
          if (
            startedExpanded &&
            !(handleRef.current && handleRef.current.contains(event.target as Node))
          ) {
            const scrollable = contentRef.current?.firstElementChild;
            if (scrollable && scrollable.scrollTop > 0 && deltaY > 0) {
              cleanup();
              return;
            }
          }

          hasMoved = true;
          isDraggingRef.current = true;
          setIsDragging(true);
          stopAnimation();
          closedY = measureClosedY();

          if (!expandedRef.current) {
            y.set(closedY);
            setExpanded(true);
            expandedRef.current = true;
          }
          dragStartDrawerY = y.get();
        }

        const now = performance.now();
        const dt = now - lastTime;
        if (dt > 0) {
          const instantVelocity = ((moveEvent.clientY - lastY) / dt) * 1000;
          velocityY = velocityY * 0.4 + instantVelocity * 0.6;
          lastY = moveEvent.clientY;
          lastTime = now;
        }

        const nextY = clamp(dragStartDrawerY + deltaY, 0, closedY);
        y.set(nextY);
      };

      const handlePointerEnd = (endEvent: PointerEvent) => {
        cleanup();
        if (!hasMoved) return;

        suppressNextClickRef.current = true;
        window.setTimeout(() => {
          suppressNextClickRef.current = false;
        }, 0);

        isDraggingRef.current = false;
        setIsDragging(false);
        closedY = measureClosedY();
        const currentY = y.get();
        const currentProgress = closedY > 0 ? clamp(1 - currentY / closedY, 0, 1) : 0;
        const effectiveVelocity = performance.now() - lastTime > 100 ? 0 : velocityY;

        let shouldOpen: boolean;
        if (endEvent.type === "pointercancel") {
          shouldOpen = openRef.current;
        } else if (effectiveVelocity < -FLICK_VELOCITY_PX_PER_S) {
          shouldOpen = true;
        } else if (effectiveVelocity > FLICK_VELOCITY_PX_PER_S) {
          shouldOpen = false;
        } else if (!startedExpanded) {
          shouldOpen = currentProgress >= OPEN_SNAP_THRESHOLD;
        } else {
          shouldOpen = currentProgress > CLOSE_SNAP_THRESHOLD;
        }

        if (shouldOpen) {
          if (!openRef.current) {
            onOpenChangeRef.current(true);
          }
          animateTo(0);
        } else {
          if (openRef.current) {
            onOpenChangeRef.current(false);
          }
          animateTo(closedY, () => {
            if (!openRef.current && !isDraggingRef.current) {
              setExpanded(false);
              expandedRef.current = false;
            }
          });
        }
      };

      dragCleanupRef.current = cleanup;
      window.addEventListener("pointermove", handlePointerMove);
      window.addEventListener("pointerup", handlePointerEnd);
      window.addEventListener("pointercancel", handlePointerEnd);
    },
    [animateTo, measureClosedY, stopAnimation, y],
  );

  const handleToggleClick = () => {
    if (suppressNextClickRef.current) {
      suppressNextClickRef.current = false;
      return;
    }
    onOpenChange(!open);
  };

  const handleDrawerPointerDown = (event: ReactPointerEvent<HTMLElement>) => {
    if (isInteractiveTarget(event.target, handleRef.current)) return;
    startDragSession(event);
  };

  return (
    <>
      {/* Reserve bottom clearance (28px peek lip + 12px breathing room below nav slider) */}
      <div aria-hidden="true" className="h-10 shrink-0 bg-card/80" />

      {/* Progressive dimmed/blurred backdrop mounted whenever the sheet rises above peek */}
      {expanded && (
        <motion.div
          data-slot="play-drawer-backdrop"
          aria-hidden="true"
          style={{
            opacity: backdropOpacity,
            backdropFilter: backdropBlur,
            WebkitBackdropFilter: backdropBlur,
          }}
          onClick={() => {
            if (!isDraggingRef.current) onOpenChange(false);
          }}
          className="fixed inset-0 z-40 bg-background/55"
        />
      )}

      {/* Single unified draggable sheet: rests at bottom peek when closed, slides to 82% height when open */}
      <motion.section
        ref={drawerRef}
        role={expanded ? "dialog" : undefined}
        aria-modal={expanded ? "true" : undefined}
        aria-label={expanded ? t.playDrawerTitle : undefined}
        data-slot="play-drawer"
        style={{ y }}
        onPointerDown={handleDrawerPointerDown}
        className="fixed inset-x-0 bottom-0 z-50 flex h-[82%] max-h-[82%] flex-col overflow-hidden rounded-t-2xl border-t border-border bg-card shadow-[0_-4px_24px_rgba(0,0,0,0.12)]"
      >
        <button
          ref={handleRef}
          type="button"
          data-slot="play-drawer-handle"
          data-dragging={isDragging ? "" : undefined}
          aria-label={open ? t.hidePlayDrawer : t.openPlayDrawer}
          aria-expanded={open}
          onClick={handleToggleClick}
          className="group relative flex h-7 w-full shrink-0 cursor-grab touch-none select-none items-center justify-center text-muted-foreground transition-colors hover:text-foreground active:cursor-grabbing focus-visible:outline-2 focus-visible:outline-ring"
        >
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-linear-to-b from-accent/65 via-accent/25 to-transparent opacity-0 transition-opacity group-hover:opacity-100 group-active:from-accent/85 group-active:via-accent/35 group-active:opacity-100 group-data-[dragging]:from-accent/85 group-data-[dragging]:via-accent/35 group-data-[dragging]:opacity-100"
          />
          <span className="relative inline-flex items-center justify-center">
            {isRunning && (
              <motion.span
                aria-hidden="true"
                style={{ opacity: runningDotOpacity }}
                className="absolute right-full mr-2 size-1.5 animate-pulse rounded-full bg-primary motion-reduce:animate-none"
              />
            )}
            <span
              aria-hidden="true"
              className="h-1 w-10 rounded-full bg-muted-foreground/35 transition-colors group-hover:bg-muted-foreground/60"
            />
            <motion.span
              aria-hidden="true"
              style={{ opacity: chevronOpacity }}
              className="absolute left-full ml-1.5 flex items-center"
            >
              <ChevronDownIcon className="size-3.5 opacity-60 transition-opacity group-hover:opacity-100" />
            </motion.span>
          </span>
        </button>

        {expanded && (
          <div ref={contentRef} className="min-h-0 flex-1 overflow-hidden">
            {children}
          </div>
        )}
      </motion.section>
    </>
  );
}
