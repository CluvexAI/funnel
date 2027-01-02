// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DomainSettings, cleanHostname } from "../domain/domain-settings";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null;
afterEach(() => { act(() => root?.unmount()); document.body.innerHTML = ""; root = null; vi.unstubAllGlobals(); });

const flush = () => act(async () => { await Promise.resolve(); await new Promise((r) => setTimeout(r, 0)); });

async function addDomain(typed: string, nameserversAvailable: boolean) {
  const posts: Array<Record<string, string>> = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === "POST") { posts.push(JSON.parse(String(init.body))); return { ok: true, json: async () => ({ ok: true, domain: null, nameserversAvailable }) }; }
    const body = url.endsWith("/domain") ? { ok: true, domain: null, nameserversAvailable } : { ok: true, site: { id: "s1", name: "Smile", slug: "smile", status: "draft", publishedAt: null } };
    return { ok: true, json: async () => body };
  }));
  const host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  act(() => root!.render(<DomainSettings siteId="s1" endpoint="/api/websites/s1/domain" onPublish={() => undefined} publishing={false} onRenamed={() => undefined} />));
  await flush();
  expect(host.textContent).toContain("No custom domains configured.");
  act(() => { [...host.querySelectorAll("button")].find((b) => b.textContent?.includes("Add domain"))!.click(); });
  const input = host.querySelector("#site-domain") as HTMLInputElement;
  act(() => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, typed); input.dispatchEvent(new Event("input", { bubbles: true })); });
  act(() => { input.form!.requestSubmit(); });
  await flush();
  return posts;
}

describe("Add domain", () => {
  it("cleans up what is typed", () => {
    expect(cleanHostname(" https://WWW.Brand.com/shop?x=1 ")).toBe("www.brand.com");
  });

  it("uses name servers for a main domain when they are available", async () => {
    expect(await addDomain("https://Brand.com/", true)).toEqual([{ action: "connect", hostname: "brand.com", method: "nameservers" }]);
  });

  it("uses DNS records for a subdomain, or when name servers are not available", async () => {
    expect(await addDomain("www.brand.com", true)).toEqual([{ action: "connect", hostname: "www.brand.com", method: "records" }]);
    act(() => root?.unmount()); root = null; document.body.innerHTML = "";
    expect(await addDomain("brand.com", false)).toEqual([{ action: "connect", hostname: "brand.com", method: "records" }]);
  });
});
