import { afterEach, expect, it, vi } from "vitest";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

/** The texts as they are on a computer with this browser name. */
async function messagesOn(userAgent: string) {
  vi.resetModules();
  vi.stubGlobal("navigator", { userAgent });
  return (await import("./i18n")).getMessages;
}

it("names what is different on Windows", async () => {
  const getMessages = await messagesOn("Mozilla/5.0 (Windows NT 10.0; Win64; x64) Edg/140.0.0.0");
  for (const language of ["en", "ko"] as const) {
    const texts = Object.values(getMessages(language)).filter((text) => typeof text === "string");
    expect(texts.filter((text) => /macOS|Finder|menu bar|메뉴 막대/i.test(text))).toEqual([]);
  }
  expect(getMessages("en").settingsMenuBar).toBe("Show in System Tray");
  expect(getMessages("en").save).toBe("Save");
});

it("keeps the names of macOS on a Mac", async () => {
  const getMessages = await messagesOn("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)");
  expect(getMessages("en").settingsMenuBar).toBe("Show in Menu Bar");
  expect(getMessages("ko").reveal).toBe("Finder로 열기");
});
