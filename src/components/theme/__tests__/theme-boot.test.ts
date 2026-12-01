// @vitest-environment jsdom
// The saved dashboard theme is written into the page by an inline script before anything is drawn.
import { afterEach, describe, expect, it } from "vitest";
import { THEME_BOOT, THEME_KEY, THEME_STYLE_ID } from "../boot";

const run = () => new Function(THEME_BOOT)();
afterEach(() => {
  document.getElementById(THEME_STYLE_ID)?.remove();
  document.documentElement.removeAttribute("data-console-theme");
  localStorage.clear();
});

describe("theme boot script", () => {
  it("applies the cached theme straight away and marks the page themed", () => {
    localStorage.setItem(THEME_KEY, "html:root[data-console-theme]{--bg-base:#FBF6EC}");
    run();
    expect(document.getElementById(THEME_STYLE_ID)?.textContent).toContain("--bg-base:#FBF6EC");
    expect(document.documentElement.getAttribute("data-console-theme")).toBe("1");
  });

  it("does nothing when nothing is cached", () => {
    run();
    expect(document.getElementById(THEME_STYLE_ID)).toBeNull();
    expect(document.documentElement.hasAttribute("data-console-theme")).toBe(false);
  });

  it("never throws when storage is blocked", () => {
    const orig = Object.getOwnPropertyDescriptor(window, "localStorage")!;
    Object.defineProperty(window, "localStorage", { get() { throw new Error("blocked"); }, configurable: true });
    try { expect(run).not.toThrow(); } finally { Object.defineProperty(window, "localStorage", orig); }
  });

  it("uses the same names ThemeSync keeps the cache under", () => {
    expect(THEME_KEY).toBe("cluvex.theme.css");
    expect(THEME_STYLE_ID).toBe("cluvex-console-theme");
  });
});
