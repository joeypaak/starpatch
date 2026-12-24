import "@testing-library/jest-dom/vitest";

if (typeof window !== "undefined" && !window.matchMedia) {
  window.matchMedia = (query: string): MediaQueryList => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  });
}

if (typeof window !== "undefined" && !window.ResizeObserver) {
  window.ResizeObserver = class ResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}

if (typeof Element !== "undefined" && !Element.prototype.getAnimations) {
  Element.prototype.getAnimations = () => [];
}

// Changing the colors only needs to finish; there is nothing to see here.
if (typeof Element !== "undefined" && !Element.prototype.animate) {
  Element.prototype.animate = () => {
    const animation = { cancel: () => {}, onfinish: null } as unknown as Animation;
    queueMicrotask(() => animation.onfinish?.(new Event("finish") as AnimationPlaybackEvent));
    return animation;
  };
}

if (typeof window !== "undefined" && !window.PointerEvent) {
  window.PointerEvent = window.MouseEvent as typeof PointerEvent;
}

// The emoji picker draws an emoji to see if the system has it. There is no canvas
// here, and jsdom would print an error about that each time.
if (typeof HTMLCanvasElement !== "undefined") {
  HTMLCanvasElement.prototype.getContext = () => null;
}
