// The installed shop app must open INSIDE its own scope. The server redirects "/shop/<slug>/" to "/shop/<slug>" (no slash), which is outside
// the scope "/shop/<slug>/": an app that started there was thrown out of its window right after opening, as if the store closed by itself.
import { describe, expect, it } from "vitest";
import { buildManifest } from "@/lib/client-portals/pwa";

const manifest = (storefront: Record<string, unknown>) =>
  buildManifest({ portal: { slug: "sharma-sweets", businessName: "Sharma Sweets" }, settings: null, app: null, storefront: { origin: "http://localhost:3000", ...storefront } } as never) as {
    start_url: string; scope: string; id: string; display: string;
  };

describe("the shop app's manifest", () => {
  it("starts inside its scope, at an address the server serves as it is (no trailing slash to redirect)", () => {
    const m = manifest({ dedicated: false, pathPrefix: "/shop/sharma-sweets/" });
    const start = new URL(m.start_url, "http://localhost:3000");
    expect(m.scope).toBe("/shop/sharma-sweets/");
    expect(start.pathname.startsWith(m.scope)).toBe(true);
    expect(start.pathname.endsWith("/")).toBe(false); // "/shop/<slug>/" would be redirected out of the scope
    expect(start.pathname).toBe("/shop/sharma-sweets/home");
    expect(m.display).toBe("standalone");
  });

  it("keeps one store's scope from reaching another store's pages", () => {
    const m = manifest({ dedicated: false, pathPrefix: "/shop/sharma-sweets/" });
    expect("/shop/sharma-sweets-hub/home".startsWith(m.scope)).toBe(false);
  });

  it("on a store's own domain the app owns the whole site", () => {
    const m = manifest({ dedicated: true, pathPrefix: "/" });
    expect(m.start_url).toBe("/");
    expect(m.scope).toBe("/");
  });
});
