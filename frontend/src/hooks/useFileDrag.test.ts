import { cleanup, fireEvent, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useFileDrag } from "./useFileDrag";

afterEach(cleanup);

describe("useFileDrag", () => {
  it("accepts file drags and keeps the highlight across nested elements", () => {
    const { result } = renderHook(useFileDrag);
    const dataTransfer = { types: ["Files"], files: [], dropEffect: "none" };

    fireEvent.dragEnter(document, { dataTransfer });
    expect(result.current).toBe(true);
    fireEvent.dragEnter(document.body, { dataTransfer });
    fireEvent.dragLeave(document.body, { dataTransfer });
    expect(result.current).toBe(true);
    expect(fireEvent.dragOver(document, { dataTransfer })).toBe(false);
    expect(dataTransfer.dropEffect).toBe("copy");
    fireEvent.dragLeave(document, { dataTransfer });
    expect(result.current).toBe(false);
  });

  it("prevents file navigation without stopping the native drop listener", () => {
    const { result } = renderHook(useFileDrag);
    const dataTransfer = { types: ["Files"], files: [new File(["mod"], "mod.zip")] };
    const nativeDrop = vi.fn();
    document.addEventListener("drop", nativeDrop);
    try {
      fireEvent.dragEnter(document, { dataTransfer });
      expect(fireEvent.drop(document.body, { dataTransfer })).toBe(false);
      expect(result.current).toBe(false);
      expect(nativeDrop).toHaveBeenCalledOnce();
    } finally {
      document.removeEventListener("drop", nativeDrop);
    }
  });

  it("ignores text and link drags", () => {
    const { result } = renderHook(useFileDrag);
    const dataTransfer = { types: ["text/plain", "text/uri-list"], files: [] };

    expect(fireEvent.dragEnter(document, { dataTransfer })).toBe(true);
    expect(fireEvent.dragOver(document, { dataTransfer })).toBe(true);
    expect(result.current).toBe(false);
    expect(fireEvent.drop(document, { dataTransfer })).toBe(true);
  });

  it.each(["blur", "dragend"])("clears the highlight on %s", (event) => {
    const { result } = renderHook(useFileDrag);
    fireEvent.dragEnter(document, { dataTransfer: { types: ["Files"] } });
    expect(result.current).toBe(true);

    if (event === "blur") fireEvent.blur(window);
    else fireEvent.dragEnd(document);
    expect(result.current).toBe(false);
  });

  it("removes document listeners on unmount", () => {
    const { unmount } = renderHook(useFileDrag);
    unmount();
    expect(fireEvent.dragOver(document, { dataTransfer: { types: ["Files"] } })).toBe(true);
  });
});
