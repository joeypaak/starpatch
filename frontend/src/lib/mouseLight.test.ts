import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { startMouseLight } from "./mouseLight";

/** A switch of 40 x 20 px, `left` px from the left of the window. */
function addSwitch(parent: Element, left: number): HTMLElement {
  const el = document.createElement("span");
  el.dataset.slot = "switch";
  el.getBoundingClientRect = () => new DOMRect(left, 0, 40, 20);
  parent.append(el);
  return el;
}

const moveMouse = (x: number, y: number) =>
  window.dispatchEvent(new MouseEvent("pointermove", { clientX: x, clientY: y }));

const lightOn = (el: HTMLElement) => Number(el.style.getPropertyValue("--light"));

describe("the light that follows the mouse", () => {
  let stop: () => void;

  beforeEach(() => {
    window.DOMRect ??= class {
      constructor(
        public x: number,
        public y: number,
        public width: number,
        public height: number,
      ) {}
      get left() { return this.x; }
      get top() { return this.y; }
      get right() { return this.x + this.width; }
      get bottom() { return this.y + this.height; }
    } as unknown as typeof DOMRect;
    vi.stubGlobal("requestAnimationFrame", (draw: () => void) => {
      draw();
      return 0;
    });
    stop = startMouseLight();
  });

  afterEach(() => {
    stop();
    vi.unstubAllGlobals();
    document.body.replaceChildren();
    delete document.documentElement.dataset.motion;
  });

  it("is full on the thing under it, weaker next to it, and gone further away", () => {
    const [under, near, far] = [0, 75, 300].map((left) => addSwitch(document.body, left));
    moveMouse(40, 10);
    expect(lightOn(under)).toBe(1);
    expect(under.style.getPropertyValue("--light-x")).toBe("40.0px");
    expect(lightOn(near)).toBe(0.5);
    expect(lightOn(far)).toBe(0);

    moveMouse(310, 10);
    expect(lightOn(under)).toBe(0);
    expect(lightOn(far)).toBe(1);
  });

  it("leaves the window behind an open dialog alone", () => {
    const behind = addSwitch(document.body, 0);
    const dialog = document.createElement("div");
    dialog.dataset.slot = "dialog-content";
    document.body.append(dialog);
    const inside = addSwitch(dialog, 0);
    moveMouse(10, 10);
    expect(lightOn(behind)).toBe(0);
    expect(lightOn(inside)).toBe(1);
  });

  it("goes out with reduced animations, and when it is stopped", () => {
    const el = addSwitch(document.body, 0);
    moveMouse(10, 10);
    expect(lightOn(el)).toBe(1);
    document.documentElement.dataset.motion = "reduced";
    moveMouse(11, 10);
    expect(lightOn(el)).toBe(0);

    document.documentElement.dataset.motion = "vivid";
    moveMouse(10, 10);
    expect(lightOn(el)).toBe(1);
    stop();
    expect(lightOn(el)).toBe(0);
  });
});
