import { useEffect, useState } from "react";
import { Button as BaseButton } from "@base-ui/react/button";
import { cn } from "cn";

export function TrafficLights({
  onClose,
  onMinimize,
  onZoom,
  closeOnly = false,
}: {
  onClose: () => void;
  onMinimize?: () => void;
  onZoom?: (zoomOnly: boolean) => void;
  closeOnly?: boolean;
}) {
  const [focused, setFocused] = useState(() =>
    typeof document === "undefined" ? true : document.hasFocus(),
  );
  const [altHeld, setAltHeld] = useState(false);

  useEffect(() => {
    const onFocus = () => setFocused(true);
    const onBlur = () => {
      setFocused(false);
      setAltHeld(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Alt") setAltHeld(true);
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === "Alt") setAltHeld(false);
    };

    window.addEventListener("focus", onFocus);
    window.addEventListener("blur", onBlur);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, []);

  const baseDot =
    "relative flex size-[14px] items-center justify-center rounded-full ring-1 ring-inset transition-colors duration-100 outline-none focus-visible:ring-2 focus-visible:ring-ring";
  const unfocusedBg =
    "bg-black/14 ring-black/10 dark:bg-white/16 dark:ring-white/10";
  const disabledBg =
    "bg-black/10 ring-black/8 dark:bg-white/12 dark:ring-white/8 cursor-default";

  return (
    <div
      className="group/lights z-20 flex shrink-0 items-center gap-2"
      aria-label="Window controls"
    >
      <BaseButton
        type="button"
        aria-label="Close window"
        onClick={onClose}
        className={cn(
          baseDot,
          focused
            ? "bg-[#ff5f57] ring-black/15 active:bg-[#e0443e]"
            : cn(
                unfocusedBg,
                "group-hover/lights:bg-[#ff5f57] group-hover/lights:ring-black/15 active:bg-[#e0443e]",
              ),
        )}
      >
        <svg
          viewBox="0 0 12 12"
          className="size-2 text-[#4d0000]/80 opacity-0 transition-opacity duration-100 group-hover/lights:opacity-100"
          fill="none"
          stroke="currentColor"
          strokeWidth={1.75}
          strokeLinecap="round"
          aria-hidden="true"
        >
          <path d="M3 3l6 6M9 3l-6 6" />
        </svg>
      </BaseButton>

      {closeOnly ? (
        <>
          <span aria-hidden="true" className={cn(baseDot, disabledBg)} />
          <span aria-hidden="true" className={cn(baseDot, disabledBg)} />
        </>
      ) : (
        <>
          <BaseButton
            type="button"
            aria-label="Minimize window"
            onClick={onMinimize}
            className={cn(
              baseDot,
              focused
                ? "bg-[#febc2e] ring-black/15 active:bg-[#dea123]"
                : cn(
                    unfocusedBg,
                    "group-hover/lights:bg-[#febc2e] group-hover/lights:ring-black/15 active:bg-[#dea123]",
                  ),
            )}
          >
            <svg
              viewBox="0 0 12 12"
              className="size-2 text-[#6b4400]/85 opacity-0 transition-opacity duration-100 group-hover/lights:opacity-100"
              fill="none"
              stroke="currentColor"
              strokeWidth={1.8}
              strokeLinecap="round"
              aria-hidden="true"
            >
              <path d="M2.5 6h7" />
            </svg>
          </BaseButton>

          <BaseButton
            type="button"
            aria-label={altHeld ? "Zoom window" : "Toggle full screen"}
            onClick={(e) => onZoom?.(e.altKey)}
            className={cn(
              baseDot,
              focused
                ? "bg-[#28c840] ring-black/15 active:bg-[#1aab29]"
                : cn(
                    unfocusedBg,
                    "group-hover/lights:bg-[#28c840] group-hover/lights:ring-black/15 active:bg-[#1aab29]",
                  ),
            )}
          >
            {altHeld ? (
              <svg
                viewBox="0 0 12 12"
                className="size-2 text-[#004d00]/85 opacity-0 transition-opacity duration-100 group-hover/lights:opacity-100"
                fill="none"
                stroke="currentColor"
                strokeWidth={1.75}
                strokeLinecap="round"
                aria-hidden="true"
              >
                <path d="M6 2.5v7M2.5 6h7" />
              </svg>
            ) : (
              <svg
                viewBox="0 0 12 12"
                className="size-2 text-[#004d00]/85 opacity-0 transition-opacity duration-100 group-hover/lights:opacity-100"
                fill="currentColor"
                aria-hidden="true"
              >
                <path d="M3 3h4.2L3 7.2V3Zm6 6H4.8L9 4.8V9Z" />
              </svg>
            )}
          </BaseButton>
        </>
      )}
    </div>
  );
}
