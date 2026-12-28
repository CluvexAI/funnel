import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

// The preview hostname serves previews and nothing else: no console, no API, no sign-in pages.
let proxy: typeof import("../proxy").proxy;
const at = (host: string, path: string) => new NextRequest(`http://${host}${path}`, { headers: { host } });

beforeEach(async () => {
  vi.resetModules();
  vi.stubEnv("AI_CODING_PREVIEW_ORIGIN", "https://preview.example.com");
  proxy = (await import("../proxy")).proxy;
});
afterEach(() => vi.unstubAllEnvs());

describe("preview hostname", () => {
  it("lets previews through", () => {
    const res = proxy(at("preview.example.com", "/ai-preview/abc.def/index.html"));
    expect(res?.status ?? 200).toBe(200);
    expect(res?.headers.get("location")).toBeNull();
  });
  it("answers 404 for everything else, including the console, the API, login and the root", () => {
    for (const path of ["/", "/control", "/ai-coding-agent", "/api/ai-coding/status", "/api/control/ruflo", "/login", "/admin/login", "/f/some-funnel", "/ai-previewer"]) {
      expect(proxy(at("preview.example.com", path))?.status, path).toBe(404);
    }
  });
  it("does not change the console hostname: a preview path there is not special-cased", () => {
    expect(proxy(at("localhost:3000", "/control"))?.status).not.toBe(404);
  });
});
