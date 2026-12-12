import {
  act, cleanup, createEvent, fireEvent, render, screen, waitFor, within,
} from "@testing-library/react";
import type { ComponentProps } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import type { Profile } from "@/api/client";
import { getMessages } from "@/i18n";
import { ProfileStrip } from "./ProfileStrip";

const profiles: Profile[] = [
  { id: "vanilla", name: "Vanilla", is_builtin: true, enabled_mod_ids: [] },
  { id: "modded", name: "Modded", is_builtin: false, enabled_mod_ids: ["ContentPatcher"] },
  { id: "farm", name: "Co-op Farm", is_builtin: false, enabled_mod_ids: [] },
];

function renderStrip(overrides: Partial<ComponentProps<typeof ProfileStrip>> = {}) {
  const props = {
    profiles,
    activeProfileId: "modded",
    t: getMessages("en"),
    onSelectProfile: vi.fn(),
    onReorderProfiles: vi.fn().mockResolvedValue({ ok: true }),
    onCreateProfile: vi.fn(),
    onRenameProfile: vi.fn(),
    onDuplicateProfile: vi.fn().mockResolvedValue(true),
    onDeleteProfile: vi.fn(),
    ...overrides,
  };
  return { ...render(<ProfileStrip {...props} />), props };
}

function profileOrder() {
  return within(screen.getByRole("list", { name: "Profile order" }))
    .getAllByRole("listitem")
    .map((item) => item.getAttribute("data-profile-id"));
}

async function pickUp(name: string) {
  const handle = screen.getByRole("button", { name: `Reorder ${name}` });
  act(() => handle.focus());
  fireEvent.keyDown(handle, { code: "Space", key: " " });
  // The keyboard sensor installs its document listener after the activation event.
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  expect(handle).toHaveAttribute("aria-pressed", "true");
}

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    const item = this.closest<HTMLElement>("[data-profile-id]");
    const index = item ? Array.from(item.parentElement!.children).indexOf(item) : 0;
    const left = index * 120;
    return {
      x: left, y: 0, left, right: left + 112, top: 0, bottom: 36, width: 112, height: 36,
      toJSON: () => ({}),
    };
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("ProfileStrip", () => {
  it("moves a profile right with the pointer without selecting it or opening a menu", async () => {
    const { props } = renderStrip();
    const handle = screen.getByRole("button", { name: "Reorder Vanilla" });
    const pointerDown = createEvent.pointerDown(handle, { button: 0, clientX: 12, clientY: 16 });
    Object.defineProperties(pointerDown, {
      isPrimary: { value: true },
      pointerId: { value: 1 },
    });
    fireEvent(handle, pointerDown);
    fireEvent.pointerMove(document, { clientX: 24, clientY: 16 });
    fireEvent.pointerMove(document, { clientX: 132, clientY: 16 });
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("position 2 of 3"));
    fireEvent.pointerUp(document);

    await waitFor(() => expect(props.onReorderProfiles).toHaveBeenCalledWith(
      ["modded", "vanilla", "farm"],
    ));
    expect(props.onSelectProfile).not.toHaveBeenCalled();
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
  });

  it.each([160, 48])(
    "keeps a %spx profile unscaled while dragging it to the left end",
    async (width) => {
      const widths: Record<string, number> = { vanilla: 80, modded: width, farm: 112 };
      vi.mocked(HTMLElement.prototype.getBoundingClientRect).mockImplementation(
        function (this: HTMLElement) {
          const item = this.closest<HTMLElement>("[data-profile-id]");
          const siblings = item ? Array.from(item.parentElement!.children) as HTMLElement[] : [];
          const index = item ? siblings.indexOf(item) : 0;
          const left = siblings.slice(0, index).reduce(
            (sum, sibling) => sum + widths[sibling.dataset.profileId!] + 8,
            0,
          );
          const itemWidth = widths[item?.dataset.profileId ?? ""] ?? 112;
          return {
            x: left, y: 0, left, right: left + itemWidth, top: 0, bottom: 36,
            width: itemWidth, height: 36, toJSON: () => ({}),
          };
        },
      );
      const { props } = renderStrip();
      const handle = screen.getByRole("button", { name: "Reorder Modded" });
      const pill = handle.closest<HTMLElement>("[data-profile-id]")!;
      const pointerDown = createEvent.pointerDown(handle, {
        button: 0, clientX: 100, clientY: 16,
      });
      Object.defineProperties(pointerDown, {
        isPrimary: { value: true },
        pointerId: { value: 1 },
      });
      fireEvent(handle, pointerDown);
      fireEvent.pointerMove(document, { clientX: 88, clientY: 16 });
      fireEvent.pointerMove(document, { clientX: 12, clientY: 16 });

      await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent(
        "Modded, position 1 of 3.",
      ));
      expect(pill.style.transform).toContain("translate3d(");
      expect(pill.style.transform).not.toMatch(/scale/);
      fireEvent.pointerUp(document);
      await waitFor(() => expect(props.onReorderProfiles).toHaveBeenCalledWith(
        ["modded", "vanilla", "farm"],
      ));
    },
  );

  it.each([
    { name: "Vanilla", key: "ArrowRight", expected: ["modded", "vanilla", "farm"] },
    { name: "Co-op Farm", key: "ArrowLeft", expected: ["vanilla", "farm", "modded"] },
  ])("moves $name with $key and previews the saved order", async ({ name, key, expected }) => {
    let finish!: (result: { ok: boolean }) => void;
    const reorder = vi.fn(() => new Promise<{ ok: boolean }>((resolve) => { finish = resolve; }));
    const { props } = renderStrip({ onReorderProfiles: reorder });
    await pickUp(name);
    fireEvent.keyDown(document, { code: key, key });
    fireEvent.keyDown(document, { code: "Space", key: " " });

    await waitFor(() => expect(reorder).toHaveBeenCalledWith(expected));
    expect(profileOrder()).toEqual(expected);
    expect(screen.getByRole("list", { name: "Profile order" })).toHaveAttribute("aria-busy", "true");
    expect(screen.getByRole("button", { name: `Reorder ${name}` })).toBeDisabled();
    expect(props.onSelectProfile).not.toHaveBeenCalled();
    await act(async () => finish({ ok: true }));
  });

  it("cancels with Escape without saving or changing selection", async () => {
    const { props } = renderStrip();
    await pickUp("Vanilla");
    fireEvent.keyDown(document, { code: "ArrowRight", key: "ArrowRight" });
    fireEvent.keyDown(document, { code: "Escape", key: "Escape" });

    expect(profileOrder()).toEqual(["vanilla", "modded", "farm"]);
    expect(props.onReorderProfiles).not.toHaveBeenCalled();
    expect(props.onSelectProfile).not.toHaveBeenCalled();
  });

  it("does not save a profile dropped in the same position", async () => {
    const { props } = renderStrip();
    await pickUp("Modded");
    fireEvent.keyDown(document, { code: "Space", key: " " });
    expect(props.onReorderProfiles).not.toHaveBeenCalled();
  });

  it("restores the previous order and notifies the user if saving fails", async () => {
    const notify = vi.spyOn(toast, "error");
    const { props } = renderStrip({
      onReorderProfiles: vi.fn().mockResolvedValue({
        ok: false,
        code: "INTERNAL_ERROR",
        error: "Permission denied while saving profiles.json",
      }),
    });
    await pickUp("Vanilla");
    fireEvent.keyDown(document, { code: "ArrowRight", key: "ArrowRight" });
    fireEvent.keyDown(document, { code: "Space", key: " " });

    await waitFor(() => expect(notify).toHaveBeenCalledWith(props.t.profileReorderFailed, {
      description: "Permission denied while saving profiles.json",
    }));
    expect(profileOrder()).toEqual(["vanilla", "modded", "farm"]);
    expect(screen.getByRole("button", { name: "Reorder Vanilla" })).toBeEnabled();
  });

  it("asks for a desktop restart when the running backend lacks the reorder command", async () => {
    const notify = vi.spyOn(toast, "error");
    const { props } = renderStrip({
      onReorderProfiles: vi.fn().mockResolvedValue({
        ok: false,
        code: "UNKNOWN_COMMAND",
        error: "Backend command not found: reorder_profiles",
      }),
    });
    await pickUp("Vanilla");
    fireEvent.keyDown(document, { code: "ArrowRight", key: "ArrowRight" });
    fireEvent.keyDown(document, { code: "Space", key: " " });

    await waitFor(() => expect(notify).toHaveBeenCalledWith(
      props.t.profileReorderRestartRequired,
      { description: props.t.profileReorderRestartHint },
    ));
    expect(profileOrder()).toEqual(["vanilla", "modded", "farm"]);
    expect(screen.getByRole("button", { name: "Reorder Vanilla" })).toBeEnabled();
  });

  it("applies the focus ring to the outer pill instead of the inner trigger", () => {
    renderStrip();
    const trigger = screen.getByTitle("Modded");
    const pill = trigger.closest<HTMLElement>("[data-profile-id='modded']")!;

    expect(trigger.className).not.toContain("focus-visible:ring");
    expect(pill.className).toContain("has-[[data-slot=dropdown-menu-trigger]:focus-visible]:ring-2");
  });

  it("fades the left and right edges of the strip only when overflowing", () => {
    renderStrip();
    const list = screen.getByRole("list", { name: "Profile order" });

    let scrollLeft = 0;
    Object.defineProperties(list, {
      clientWidth: { configurable: true, get: () => 200 },
      scrollWidth: { configurable: true, get: () => 400 },
      scrollLeft: {
        configurable: true,
        get: () => scrollLeft,
        set: (v: number) => { scrollLeft = v; },
      },
    });

    fireEvent.scroll(list);
    expect(list.style.maskImage).toBe("linear-gradient(to right, black calc(100% - 28px), transparent)");

    scrollLeft = 60;
    fireEvent.scroll(list);
    expect(list.style.maskImage).toBe(
      "linear-gradient(to right, transparent, black 28px, black calc(100% - 28px), transparent)",
    );

    scrollLeft = 200;
    fireEvent.scroll(list);
    expect(list.style.maskImage).toBe("linear-gradient(to right, transparent, black 28px)");
  });
});
