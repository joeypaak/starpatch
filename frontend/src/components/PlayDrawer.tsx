import { useEffect, type ReactNode } from "react";
import { ChevronDownIcon } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import type { Messages } from "@/i18n";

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

  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onOpenChange(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onOpenChange]);

  const drawerTransition = prefersReducedMotion
    ? { duration: 0 }
    : { duration: 0.32, ease: [0.16, 1, 0.3, 1] as const };

  const backdropTransition = prefersReducedMotion ? { duration: 0 } : { duration: 0.22 };

  return (
    <>
      {/* Always-visible bottom peek lip so the user can pull up the Play drawer anytime */}
      <div className="shrink-0 bg-card/80 px-3 pt-0.5">
        <button
          type="button"
          data-slot="play-drawer-peek"
          aria-label={t.openPlayDrawer}
          aria-expanded={open}
          onClick={() => onOpenChange(true)}
          className="group flex h-6 w-full items-center justify-center gap-2 rounded-t-2xl border border-b-0 border-border/80 bg-background/90 shadow-[0_-3px_12px_rgba(0,0,0,0.06)] transition-colors hover:bg-accent/70 focus-visible:outline-2 focus-visible:outline-ring"
        >
          {isRunning && (
            <span
              aria-hidden="true"
              className="size-1.5 animate-pulse rounded-full bg-primary motion-reduce:animate-none"
            />
          )}
          <span
            aria-hidden="true"
            className="h-1 w-10 rounded-full bg-muted-foreground/35 transition-colors group-hover:bg-muted-foreground/60"
          />
        </button>
      </div>

      {/* Partial-height bottom drawer leaving background visible at the top */}
      <AnimatePresence>
        {open && (
          <>
            <motion.div
              key="play-drawer-backdrop"
              data-slot="play-drawer-backdrop"
              aria-hidden="true"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={backdropTransition}
              onClick={() => onOpenChange(false)}
              className="fixed inset-0 z-40 bg-background/55 backdrop-blur-[2px]"
            />
            <motion.section
              key="play-drawer"
              role="dialog"
              aria-modal="true"
              aria-label={t.playDrawerTitle}
              data-slot="play-drawer"
              initial={{ y: "100%" }}
              animate={{ y: 0 }}
              exit={{ y: "100%" }}
              transition={drawerTransition}
              className="fixed inset-x-0 bottom-0 z-50 flex h-[82%] max-h-[82%] flex-col overflow-hidden rounded-t-2xl border-t border-border bg-card shadow-2xl"
            >
              <button
                type="button"
                data-slot="play-drawer-hide"
                aria-label={t.hidePlayDrawer}
                onClick={() => onOpenChange(false)}
                className="group flex shrink-0 items-center justify-center gap-1.5 pt-3 pb-2 text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
              >
                <span
                  aria-hidden="true"
                  className="h-1 w-10 rounded-full bg-muted-foreground/35 transition-colors group-hover:bg-muted-foreground/60"
                />
                <ChevronDownIcon className="size-3.5 opacity-60 transition-opacity group-hover:opacity-100" />
              </button>
              <div className="min-h-0 flex-1 overflow-hidden">{children}</div>
            </motion.section>
          </>
        )}
      </AnimatePresence>
    </>
  );
}
