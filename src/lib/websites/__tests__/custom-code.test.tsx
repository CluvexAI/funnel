import { describe, expect, it, vi } from "vitest";
import { migrateDoc } from "@/components/builder/model";

let host = "";
vi.mock("next/server", () => ({ connection: async () => undefined }));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ host, "x-forwarded-proto": "https" }), cookies: async () => ({ has: () => false }) }));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("404"); }, permanentRedirect: () => { throw new Error("redirect"); } }));
vi.mock("@/components/websites/public-site", () => ({ PublicSite: () => null }));
vi.mock("@/lib/websites/funnels/serve", () => ({ funnelLinkFor: () => null, asFunnelStep: (_site: string, page: unknown) => page }));
vi.mock("@/lib/workspace-context", async (load) => ({ ...(await load<object>()), runInWorkspace: (_ws: unknown, fn: () => unknown) => fn() }));

const doc = migrateDoc({
  title: "Smile", tracking: { header: "<script>SITEHEAD()</script>", footer: "<script>SITEFOOT()</script>" },
  pages: [{ id: "p1", name: "Home", slug: "home", tree: [], code: { header: "<script>PAGEHEAD()</script>", footer: "" }, meta: [{ name: "google-site-verification", content: "abc" }, { name: "__proto__", content: "x" }, { name: "robots", content: "none" }, { name: "og:title", content: "no" }, { name: "a b", content: "no" }] }],
})!;
const domain = { hostname: "www.brand.com", status: "verified", ssl: "active", verifiedAt: 1, token: "t", method: "records" };
vi.mock("@/lib/websites/serve", async (load) => ({
  ...(await load<object>()),
  findPublished: () => ({ ws: null, rec: { id: "s1", name: "Smile", slug: "smile", domain, published: { doc, at: 1, version: 1 } } }),
}));

const sent = async (at: string): Promise<string> => {
  host = at;
  const { default: SitePage } = await import("@/app/site/[slug]/[[...page]]/page");
  // Everything the server hands to the browser: the elements and their properties.
  return JSON.stringify(await SitePage({ params: Promise.resolve({ slug: "smile" }), searchParams: Promise.resolve({}) }));
};

describe("custom meta tags", () => {
  it("are in the page's metadata on any address, without the ones the platform writes", async () => {
    host = "cluvex.in";
    const { generateMetadata } = await import("@/app/site/[slug]/[[...page]]/page");
    const meta = await generateMetadata({ params: Promise.resolve({ slug: "smile" }) });
    expect(Object.entries(meta.other!)).toEqual([["google-site-verification", ["abc"]], ["__proto__", ["x"]]]);
  });
});

describe("custom code", () => {
  it("is never sent to the console's address", async () => {
    for (const at of ["localhost:3000", "cluvex.in", "app.cluvex.in"]) {
      const out = await sent(at);
      expect(out).toContain('"pageId":"p1"');
      expect(out).not.toMatch(/SITEHEAD|SITEFOOT|PAGEHEAD/);
    }
  });

  it("is sent on the site's own live domain", async () => {
    const out = await sent("www.brand.com");
    for (const code of ["SITEHEAD", "SITEFOOT", "PAGEHEAD"]) expect(out).toContain(code);
  });
});
