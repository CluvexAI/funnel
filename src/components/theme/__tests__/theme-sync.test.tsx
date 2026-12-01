// @vitest-environment jsdom
// The dashboard inside colours a provider picked for a white-label client are written into the page, and the admin's published theme doesn't replace them.
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ThemeSync } from "../theme-sync";
import { themeCss } from "@/lib/theme/engine";
import { schemeById } from "@/lib/theme/schemes";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
const cream = (): string => { const s = schemeById("cream")!; return themeCss({ mode: "fixed", scheme: s, dark: s, light: s, accent: "#EC4899", aurora: "off" }).css; };
const styleText = () => document.getElementById("cluvex-console-theme")?.textContent ?? "";

afterEach(() => {
  if (root) act(() => root?.unmount());
  root = null;
  document.getElementById("cluvex-console-theme")?.remove();
  document.documentElement.removeAttribute("data-console-theme");
  localStorage.clear();
  vi.unstubAllGlobals();
});

function mount(override?: string) {
  const el = document.createElement("div");
  document.body.appendChild(el);
  root = createRoot(el);
  act(() => root!.render(<ThemeSync override={override} />));
}
const rerender = (override?: string) => act(() => root!.render(<ThemeSync override={override} />));

describe("a client's dashboard inside colour", () => {
  it("is written into the page and marks the page as themed", () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ ok: true, css: "", etag: "none" }))));
    mount(cream());
    expect(document.documentElement.getAttribute("data-console-theme")).toBe("1");
    expect(styleText()).toContain("--bg-base:#FBF6EC");
    expect(styleText()).toContain("html:root[data-console-theme]");
  });

  it("is not replaced by the admin's published theme", async () => {
    const f = vi.fn(async () => new Response(JSON.stringify({ ok: true, css: "html:root[data-console-theme]{--bg-base:#000001}", etag: "x" })));
    vi.stubGlobal("fetch", f);
    mount(cream());
    await act(async () => { await Promise.resolve(); });
    expect(f).not.toHaveBeenCalled();
    expect(styleText()).toContain("--bg-base:#FBF6EC");
    expect(styleText()).not.toContain("#000001");
  });

  it("is kept for the next page load, so it shows with no flash of the old colours", () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}")));
    mount(cream());
    expect(localStorage.getItem("cluvex.theme.css")).toBe(cream());
  });

  it("does not fetch the admin's theme, and does not change the page, while the client's settings are still loading", async () => {
    const f = vi.fn(async () => new Response(JSON.stringify({ ok: true, css: "html:root[data-console-theme]{--bg-base:#000001}", etag: "x" })));
    vi.stubGlobal("fetch", f);
    mount(undefined);
    await act(async () => { await Promise.resolve(); });
    expect(f).not.toHaveBeenCalled();
    expect(styleText()).toBe("");
  });

  it("is not repainted by an admin-theme answer that arrives after the client's own colours were applied", async () => {
    let release: (r: Response) => void = () => {};
    const slow = new Promise<Response>((res) => { release = res; });
    vi.stubGlobal("fetch", vi.fn(() => slow));
    mount("");                      // a plain account: the published theme is requested...
    rerender(cream());              // ...then it turns out to be a client with its own colours
    expect(styleText()).toContain("--bg-base:#FBF6EC");
    await act(async () => { release(new Response(JSON.stringify({ ok: true, css: "html:root[data-console-theme]{--bg-base:#000001}", etag: "x" }))); await slow; });
    expect(styleText()).toContain("--bg-base:#FBF6EC");
    expect(styleText()).not.toContain("#000001");
    expect(document.documentElement.getAttribute("data-console-theme")).toBe("1");
  });

  it("follows the published theme when the client has no colours of its own", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ ok: true, css: "html:root[data-console-theme]{--bg-base:#000001}", etag: "x" }))));
    mount("");
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    expect(styleText()).toContain("#000001");
  });
});
