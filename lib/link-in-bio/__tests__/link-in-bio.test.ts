import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { safeAvatarUrl, safeLinkUrl, slugify } from "../shared";

const dir = mkdtempSync(path.join(tmpdir(), "bio-test-"));
process.env.LINK_IN_BIO_STORE_PATH = path.join(dir, "bio.json");
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const store = await import("../store");

describe("link safety", () => {
  it("accepts web, mail and phone links only", () => {
    expect(safeLinkUrl("example.com/x")).toBe("https://example.com/x");
    expect(safeLinkUrl("https://wa.me/919999999999")).toBe("https://wa.me/919999999999");
    expect(safeLinkUrl("mailto:hi@example.com")).toBe("mailto:hi@example.com");
    expect(safeLinkUrl("tel:+91 99999 99999")).toBe("tel:+91 99999 99999");
    for (const bad of ["javascript:alert(1)", "data:text/html,<script>", "file:///etc/passwd", "vbscript:x", "https://user:pw@example.com", "http://localhost", "", "   ", "ftp://example.com"]) {
      expect(safeLinkUrl(bad), bad).toBeNull();
    }
  });
  it("only allows https or our own upload paths as avatars", () => {
    expect(safeAvatarUrl("https://cdn.example.com/a.png")).toBe("https://cdn.example.com/a.png");
    expect(safeAvatarUrl("/api/uploads/abc.png")).toBe("/api/uploads/abc.png");
    for (const bad of ["http://example.com/a.png", "javascript:alert(1)", "/api/uploads/../../etc", "//evil.com/a.png", ""]) expect(safeAvatarUrl(bad), bad).toBe("");
  });
  it("makes clean slugs", () => expect(slugify("  Sharma Dental & Care! ")).toBe("sharma-dental-care"));
});

describe("pages, counters and redirects", () => {
  beforeEach(() => { for (const p of store.listPages()) store.deletePage(p.id); });

  it("creates a page with a unique slug and rejects reserved or taken ones", () => {
    const a = store.createPage({ name: "Sharma Dental" });
    expect(a.ok && a.page.slug).toBe("sharma-dental");
    expect(store.createPage({ name: "Sharma Dental" })).toMatchObject({ ok: false });
    expect(store.createPage({ name: "x", slug: "api" })).toMatchObject({ ok: false });
    expect(store.createPage({ name: "x", slug: "ab" })).toMatchObject({ ok: false });
  });

  it("validates links on save and keeps counts server-side", () => {
    const made = store.createPage({ name: "Cafe", published: true });
    if (!made.ok) throw new Error("create");
    expect(store.updatePage(made.page.id, { links: [{ title: "Bad", url: "javascript:alert(1)" }] })).toMatchObject({ ok: false });
    expect(store.updatePage(made.page.id, { links: [{ title: "", url: "https://a.com" }] })).toMatchObject({ ok: false });
    const saved = store.updatePage(made.page.id, { links: [{ title: "Menu", url: "cafe.com/menu" }] });
    if (!saved.ok) throw new Error("save");
    const linkId = saved.page.links[0].id;
    expect(store.recordClick("cafe", linkId)).toBe("https://cafe.com/menu");
    expect(store.recordClick("cafe", linkId)).toBe("https://cafe.com/menu");
    // an edit that tries to set the count cannot change it
    const edited = store.updatePage(made.page.id, { links: [{ id: linkId, title: "Menu v2", url: "cafe.com/menu", clicks: 0 }] });
    if (!edited.ok) throw new Error("edit");
    expect(edited.page.links[0]).toMatchObject({ id: linkId, title: "Menu v2", clicks: 2 });
  });

  it("only redirects for published pages and enabled links", () => {
    const made = store.createPage({ name: "Gym", published: false });
    if (!made.ok) throw new Error("create");
    const saved = store.updatePage(made.page.id, { links: [{ title: "Join", url: "gym.in/join" }, { title: "Off", url: "gym.in/off", enabled: false }] });
    if (!saved.ok) throw new Error("save");
    const [join, off] = saved.page.links;
    expect(store.recordClick("gym", join.id)).toBeNull(); // draft page
    store.updatePage(made.page.id, { published: true });
    expect(store.recordClick("gym", join.id)).toBe("https://gym.in/join");
    expect(store.recordClick("gym", off.id)).toBeNull(); // disabled
    expect(store.recordClick("gym", "nope")).toBeNull();
    expect(store.recordClick("other", join.id)).toBeNull();
    store.recordView("gym");
    store.recordView("gym");
    expect(store.getPageBySlug("gym")?.views).toBe(2);
  });
});
