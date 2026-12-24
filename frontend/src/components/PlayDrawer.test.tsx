import { useState } from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MAX_BACKDROP_BLUR_PX, PEEK_HEIGHT_PX, PlayDrawer } from "@/components/PlayDrawer";
import { getMessages } from "@/i18n";

const t = getMessages("en");

function Harness({
  initialOpen = false,
  onOpenChangeSpy,
}: {
  initialOpen?: boolean;
  onOpenChangeSpy?: (open: boolean) => void;
}) {
  const [open, setOpen] = useState(initialOpen);
  return (
    <PlayDrawer
      open={open}
      onOpenChange={(next) => {
        onOpenChangeSpy?.(next);
        setOpen(next);
      }}
      isRunning={false}
      t={t}
    >
      <div className="h-full">
        <button type="button">Inner Action</button>
      </div>
    </PlayDrawer>
  );
}

function parseBlurPx(el: Element | null): number {
  if (!(el instanceof HTMLElement)) return Number.NaN;
  const raw =
    el.style.backdropFilter ||
    el.style.getPropertyValue("backdrop-filter") ||
    el.style.getPropertyValue("-webkit-backdrop-filter");
  const match = /blur\(([0-9.]+)px\)/.exec(raw);
  return match ? Number(match[1]) : Number.NaN;
}

describe("PlayDrawer unified sheet dragging and progressive blur", () => {
  const originalInnerHeight = window.innerHeight;
  // 500 * 0.82 = 410px drawer height; travel distance from peek to open = 410 - PEEK_HEIGHT_PX
  const travelDistance = 410 - PEEK_HEIGHT_PX;

  beforeEach(() => {
    Object.defineProperty(window, "innerHeight", {
      configurable: true,
      writable: true,
      value: 500,
    });
  });

  afterEach(() => {
    Object.defineProperty(window, "innerHeight", {
      configurable: true,
      writable: true,
      value: originalInnerHeight,
    });
    vi.restoreAllMocks();
  });

  it("uses a single unified sheet and drags up from peek, scaling backdrop blur with visible fraction", async () => {
    const onOpenChangeSpy = vi.fn();
    const { container } = render(<Harness initialOpen={false} onOpenChangeSpy={onOpenChangeSpy} />);

    // Single drawer shell and single handle; no dialog role or inner content while resting at peek
    expect(container.querySelectorAll('[data-slot="play-drawer"]')).toHaveLength(1);
    expect(container.querySelectorAll('[data-slot="play-drawer-handle"]')).toHaveLength(1);
    expect(screen.queryByRole("dialog", { name: t.playDrawerTitle })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Inner Action" })).not.toBeInTheDocument();

    const handle = screen.getByRole("button", { name: t.openPlayDrawer });

    // Drag up by 50% of travel distance
    fireEvent.pointerDown(handle, { button: 0, clientY: 490 });
    act(() => {
      window.dispatchEvent(new PointerEvent("pointermove", { clientY: 490 - travelDistance * 0.5 }));
    });

    // Still the exact same single sheet/handle, now expanded as a dialog
    expect(container.querySelectorAll('[data-slot="play-drawer"]')).toHaveLength(1);
    expect(container.querySelectorAll('[data-slot="play-drawer-handle"]')).toHaveLength(1);
    expect(screen.getByRole("dialog", { name: t.playDrawerTitle })).toBeInTheDocument();
    const backdrop = container.querySelector('[data-slot="play-drawer-backdrop"]');
    expect(backdrop).toBeInTheDocument();

    await waitFor(() => {
      expect(parseBlurPx(backdrop)).toBeCloseTo(MAX_BACKDROP_BLUR_PX * 0.5, 1);
      expect(Number((backdrop as HTMLElement).style.opacity)).toBeCloseTo(0.5, 1);
    });

    // Drag further up to 100% open
    act(() => {
      window.dispatchEvent(new PointerEvent("pointermove", { clientY: 490 - travelDistance }));
    });
    await waitFor(() => {
      expect(parseBlurPx(backdrop)).toBeCloseTo(MAX_BACKDROP_BLUR_PX, 1);
      expect(Number((backdrop as HTMLElement).style.opacity)).toBeCloseTo(1, 1);
    });

    // Release -> stays open and calls onOpenChange(true)
    act(() => {
      window.dispatchEvent(new PointerEvent("pointerup", { clientY: 490 - travelDistance }));
    });
    expect(onOpenChangeSpy).toHaveBeenCalledWith(true);
    expect(screen.getByRole("dialog", { name: t.playDrawerTitle })).toBeInTheDocument();
  });

  it("snaps back to peek when drag from closed does not pass the open threshold", async () => {
    const onOpenChangeSpy = vi.fn();
    const { container } = render(<Harness initialOpen={false} onOpenChangeSpy={onOpenChangeSpy} />);

    const handle = screen.getByRole("button", { name: t.openPlayDrawer });
    let fakeNow = performance.now();
    const nowSpy = vi.spyOn(performance, "now").mockImplementation(() => fakeNow);

    fireEvent.pointerDown(handle, { button: 0, clientY: 490 });
    // Slowly drag up 10% of travel distance (below 25% threshold)
    fakeNow += 400;
    act(() => {
      window.dispatchEvent(new PointerEvent("pointermove", { clientY: 490 - travelDistance * 0.1 }));
    });

    const backdrop = container.querySelector('[data-slot="play-drawer-backdrop"]');
    expect(parseBlurPx(backdrop)).toBeCloseTo(MAX_BACKDROP_BLUR_PX * 0.1, 1);

    // Pause before release so velocity is zero, then restore real clock for motion animation
    fakeNow += 200;
    act(() => {
      window.dispatchEvent(new PointerEvent("pointerup", { clientY: 490 - travelDistance * 0.1 }));
    });
    nowSpy.mockRestore();

    expect(onOpenChangeSpy).not.toHaveBeenCalled();
    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: t.playDrawerTitle })).not.toBeInTheDocument();
      expect(container.querySelector('[data-slot="play-drawer-backdrop"]')).not.toBeInTheDocument();
    });
  });

  it("drags open drawer down and back up, updating blur dynamically, and closes past threshold", async () => {
    const onOpenChangeSpy = vi.fn();
    const { container } = render(<Harness initialOpen={true} onOpenChangeSpy={onOpenChangeSpy} />);

    const handle = screen.getByRole("button", { name: t.hidePlayDrawer });
    const backdrop = container.querySelector('[data-slot="play-drawer-backdrop"]');
    expect(parseBlurPx(backdrop)).toBeCloseTo(MAX_BACKDROP_BLUR_PX, 1);

    // Drag down by 50% of travel distance (50% shown)
    fireEvent.pointerDown(handle, { button: 0, clientY: 100 });
    act(() => {
      window.dispatchEvent(new PointerEvent("pointermove", { clientY: 100 + travelDistance * 0.5 }));
    });
    await waitFor(() => {
      expect(parseBlurPx(backdrop)).toBeCloseTo(MAX_BACKDROP_BLUR_PX * 0.5, 1);
      expect(Number((backdrop as HTMLElement).style.opacity)).toBeCloseTo(0.5, 1);
    });

    // Drag back up to 75% shown -> blur increases again
    act(() => {
      window.dispatchEvent(
        new PointerEvent("pointermove", { clientY: 100 + travelDistance * 0.25 }),
      );
    });
    await waitFor(() => {
      expect(parseBlurPx(backdrop)).toBeCloseTo(MAX_BACKDROP_BLUR_PX * 0.75, 1);
    });

    // Drag down to 40% shown and release -> closes back to peek
    act(() => {
      window.dispatchEvent(new PointerEvent("pointermove", { clientY: 100 + travelDistance * 0.6 }));
    });
    await waitFor(() => {
      expect(parseBlurPx(backdrop)).toBeCloseTo(MAX_BACKDROP_BLUR_PX * 0.4, 1);
    });

    act(() => {
      window.dispatchEvent(new PointerEvent("pointerup", { clientY: 100 + travelDistance * 0.6 }));
    });

    expect(onOpenChangeSpy).toHaveBeenCalledWith(false);
    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: t.playDrawerTitle })).not.toBeInTheDocument();
      expect(container.querySelector('[data-slot="play-drawer-backdrop"]')).not.toBeInTheDocument();
    });
  });

  it("snaps back open when dragged down only slightly and does not hijack inner buttons", async () => {
    const onOpenChangeSpy = vi.fn();
    const { container } = render(<Harness initialOpen={true} onOpenChangeSpy={onOpenChangeSpy} />);

    const handle = screen.getByRole("button", { name: t.hidePlayDrawer });
    const backdrop = container.querySelector('[data-slot="play-drawer-backdrop"]');

    let fakeNow = performance.now();
    const nowSpy = vi.spyOn(performance, "now").mockImplementation(() => fakeNow);

    // Small downward drag (10% of travel distance -> 90% shown)
    fireEvent.pointerDown(handle, { button: 0, clientY: 100 });
    fakeNow += 400;
    act(() => {
      window.dispatchEvent(new PointerEvent("pointermove", { clientY: 100 + travelDistance * 0.1 }));
    });
    nowSpy.mockRestore();

    await waitFor(() => {
      expect(parseBlurPx(backdrop)).toBeCloseTo(MAX_BACKDROP_BLUR_PX * 0.9, 1);
    });

    await new Promise((resolve) => setTimeout(resolve, 120));
    act(() => {
      window.dispatchEvent(new PointerEvent("pointerup", { clientY: 100 + travelDistance * 0.1 }));
    });

    expect(onOpenChangeSpy).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog", { name: t.playDrawerTitle })).toBeInTheDocument();
    await waitFor(() => {
      expect(parseBlurPx(backdrop)).toBeCloseTo(MAX_BACKDROP_BLUR_PX, 1);
    });

    // Pointer down on an inner button should not start a drawer drag
    const innerBtn = screen.getByRole("button", { name: "Inner Action" });
    fireEvent.pointerDown(innerBtn, { button: 0, clientY: 200 });
    act(() => {
      window.dispatchEvent(new PointerEvent("pointermove", { clientY: 450 }));
      window.dispatchEvent(new PointerEvent("pointerup", { clientY: 450 }));
    });
    expect(onOpenChangeSpy).not.toHaveBeenCalled();
    expect(parseBlurPx(backdrop)).toBeCloseTo(MAX_BACKDROP_BLUR_PX, 1);
  });
});
