import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { MAX_BLOCKS, MAX_TEXT, linksToBlocks, parseVideoUrl, safeAccent, safeAvatarUrl, safeImageUrl, safeLinkUrl, safeVideoFileUrl, slugify, videoEmbedUrl, clampLogoSize } from "../shared";

const dir = mkdtempSync(path.join(tmpdir(), "bio-test-"));
const file = path.join(dir, "bio.json");
process.env.LINK_IN_BIO_STORE_PATH = file;
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const store = await import("../store");

describe("link safety", () => {
  it("accepts web, mail and phone links only", () => {
    expect(safeLinkUrl("example.com/x")).toBe("https://example.com/x");
    expect(safeLinkUrl("https://wa.me/919999999999")).toBe("https://wa.me/919999999999");
    expect(safeLinkUrl("mailto:hi@example.com")).toBe("mailto:hi@example.com");
    expect(safeLinkUrl("tel:+91 99999 99999")).toBe("tel:+91 99999 99999");
    for (const bad of ["javascript:alert(1)", "data:text/html,<script>", "file:///etc/passwd", "vbscript:x", "https://user:pw@example.com", "http://localhost", "", "   ", "x".repeat(2100)]) {
      expect(safeLinkUrl(bad), bad).toBeNull();
    }
  });
  it("only allows https or our own upload paths as avatars and banners", () => {
    expect(safeAvatarUrl("https://cdn.example.com/a.png")).toBe("https://cdn.example.com/a.png");
    expect(safeAvatarUrl("/api/uploads/abc.png")).toBe("/api/uploads/abc.png");
    for (const bad of ["http://example.com/a.png", "javascript:alert(1)", "data:image/svg+xml,<svg onload=alert(1)>", "/api/uploads/../../etc", "//evil.com/a.png", "https://u:p@x.com/a.png", ""]) {
      expect(safeAvatarUrl(bad), bad).toBe("");
      expect(safeImageUrl(bad), bad).toBe("");
    }
  });
  it("makes clean slugs", () => expect(slugify("  Sharma Dental & Care! ")).toBe("sharma-dental-care"));
});

describe("video addresses: YouTube and Vimeo ids only", () => {
  it("reads the usual YouTube and Vimeo shapes", () => {
    const yt = { provider: "youtube", videoId: "dQw4w9WgXcQ" };
    expect(parseVideoUrl("https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=3s")).toEqual(yt);
    expect(parseVideoUrl("youtu.be/dQw4w9WgXcQ")).toEqual(yt);
    expect(parseVideoUrl("https://m.youtube.com/watch?v=dQw4w9WgXcQ")).toEqual(yt);
    expect(parseVideoUrl("https://www.youtube.com/shorts/dQw4w9WgXcQ")).toEqual(yt);
    expect(parseVideoUrl("https://www.youtube.com/embed/dQw4w9WgXcQ")).toEqual(yt);
    expect(parseVideoUrl("https://vimeo.com/123456789")).toEqual({ provider: "vimeo", videoId: "123456789" });
    expect(parseVideoUrl("https://player.vimeo.com/video/123456789")).toEqual({ provider: "vimeo", videoId: "123456789" });
  });
  it("refuses anything else, including foreign hosts and look-alikes", () => {
    for (const bad of ["https://evil.com/watch?v=dQw4w9WgXcQ", "https://youtube.com.evil.com/watch?v=dQw4w9WgXcQ", "https://notyoutube.com/watch?v=dQw4w9WgXcQ", "javascript:alert(1)", "https://www.youtube.com/watch?v=short", "https://www.youtube.com/watch?v=dQw4w9WgXcQ\"onload=alert(1)", "https://vimeo.com/abc", "https://vimeo.com/123", "https://u:p@youtu.be/dQw4w9WgXcQ", "", "https://www.youtube.com/"]) {
      expect(parseVideoUrl(bad), bad).toBeNull();
    }
  });
  it("builds the embed address from the id, never from what was typed", () => {
    expect(videoEmbedUrl("youtube", "dQw4w9WgXcQ")).toBe("https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ");
    expect(videoEmbedUrl("vimeo", "123456789")).toBe("https://player.vimeo.com/video/123456789");
    expect(videoEmbedUrl("youtube", "x\"><script>")).toBe("");
    expect(videoEmbedUrl("evil", "dQw4w9WgXcQ")).toBe("");
  });
});

describe("self-hosted video", () => {
  it("accepts only our own uploads with a video extension", () => {
    for (const ok of ["/api/uploads/abc123.mp4", "/api/uploads/a-b_c.WEBM", "/api/uploads/x.mov", "/api/uploads/x.m4v", "/api/uploads/x.ogv"]) expect(safeVideoFileUrl(ok), ok).toBe(ok);
    for (const bad of ["https://cdn.example.com/a.mp4", "//evil.com/a.mp4", "/api/uploads/a.png", "/api/uploads/a.html", "/api/uploads/../../etc/x.mp4", "javascript:alert(1)", "/api/uploads/a.mp4?x=1", "/api/uploads/.mp4", "data:video/mp4;base64,AAAA", ""]) expect(safeVideoFileUrl(bad), bad).toBe("");
  });

  it("is a block: needs an uploaded file, may have a cover picture, and is saved and listed like the others", () => {
    const ok = store.sanitizeBlocks([{ type: "video_file", videoUrl: "/api/uploads/tour.mp4", posterUrl: "https://cdn.example.com/p.jpg", title: "  Tour  " }]);
    expect(ok.ok && ok.blocks[0]).toMatchObject({ type: "video_file", videoUrl: "/api/uploads/tour.mp4", posterUrl: "https://cdn.example.com/p.jpg", title: "Tour", enabled: true });
    const noCover = store.sanitizeBlocks([{ type: "video_file", videoUrl: "/api/uploads/tour.mp4", posterUrl: "javascript:alert(1)" }]);
    expect(noCover.ok && noCover.blocks[0]).toMatchObject({ posterUrl: "" }); // a bad cover is dropped, the video stays
    for (const bad of [{ type: "video_file" }, { type: "video_file", videoUrl: "https://evil.com/a.mp4" }, { type: "video_file", videoUrl: "/api/uploads/a.png" }]) expect(store.sanitizeBlocks([bad]).ok, JSON.stringify(bad)).toBe(false);
  });
});

describe("accent and logo size", () => {
  it("only #rrggbb is an accent", () => {
    expect(safeAccent("#A78BFA")).toBe("#a78bfa");
    for (const bad of ["red", "#fff", "url(x)", "#ff0000;x:y", "javascript:1"]) expect(safeAccent(bad)).toBe("");
  });
  it("logo size is 64 to 160", () => {
    expect([clampLogoSize(1), clampLogoSize(500), clampLogoSize(100), clampLogoSize("x")]).toEqual([64, 160, 100, 112]);
  });
});

describe("blocks", () => {
  const ok = (r: ReturnType<typeof store.sanitizeBlocks>) => { if (!r.ok) throw new Error(r.error); return r.blocks; };

  it("sanitises every kind and trims what is too long", () => {
    const blocks = ok(store.sanitizeBlocks([
      { type: "link", title: "  Menu  ", url: "cafe.com/menu" },
      { type: "video", url: "https://youtu.be/dQw4w9WgXcQ", title: "Tour" },
      { type: "banner", imageUrl: "/api/uploads/a.png", alt: "Sale", url: "cafe.com/sale" },
      { type: "heading", text: "H".repeat(200) },
      { type: "text", text: "T".repeat(MAX_TEXT + 50) },
    ]));
    expect(blocks.map((b) => b.type)).toEqual(["link", "video", "banner", "heading", "text"]);
    expect(blocks[0]).toMatchObject({ title: "Menu", url: "https://cafe.com/menu", clicks: 0, enabled: true });
    expect(blocks[1]).toMatchObject({ provider: "youtube", videoId: "dQw4w9WgXcQ" });
    expect(blocks[3]).toMatchObject({ text: "H".repeat(80) });
    expect((blocks[4] as { text: string }).text).toHaveLength(MAX_TEXT);
    expect(new Set(blocks.map((b) => b.id)).size).toBe(5);
  });

  it("rejects javascript: links, foreign videos, bad banners, empty text and unknown kinds", () => {
    const bad = (b: object) => expect(store.sanitizeBlocks([b]).ok, JSON.stringify(b)).toBe(false);
    bad({ type: "link", title: "x", url: "javascript:alert(1)" });
    bad({ type: "link", title: "", url: "a.com" });
    bad({ type: "video", url: "https://evil.com/watch?v=dQw4w9WgXcQ" });
    bad({ type: "video", provider: "youtube", videoId: "bad id" });
    bad({ type: "banner", imageUrl: "http://a.com/x.png" });
    bad({ type: "banner", imageUrl: "javascript:alert(1)" });
    bad({ type: "banner", imageUrl: "https://a.com/x.png", url: "javascript:alert(1)" });
    bad({ type: "heading", text: "  " });
    bad({ type: "text", text: "" });
    bad({ type: "script", text: "x" });
    expect(store.sanitizeBlocks("nope").ok).toBe(false);
  });

  it("allows at most 40 blocks", () => {
    const many = (n: number) => Array.from({ length: n }, (_, i) => ({ type: "heading", text: `H${i}` }));
    expect(store.sanitizeBlocks(many(MAX_BLOCKS)).ok).toBe(true);
    expect(store.sanitizeBlocks(many(MAX_BLOCKS + 1))).toMatchObject({ ok: false });
  });

  it("keeps an id (and its click count) only for a saved block of the same kind, used once", () => {
    const saved = ok(store.sanitizeBlocks([{ type: "link", title: "A", url: "a.com" }, { type: "heading", text: "H" }]));
    const withClicks = saved.map((b) => (b.type === "link" ? { ...b, clicks: 7 } : b));
    const next = ok(store.sanitizeBlocks([
      { type: "link", id: saved[0].id, title: "A2", url: "a.com", clicks: 0 },
      { type: "link", id: saved[0].id, title: "Duplicate id", url: "b.com", clicks: 999 },
      { type: "text", id: saved[1].id, text: "now text" },
    ], withClicks));
    expect(next[0]).toMatchObject({ id: saved[0].id, clicks: 7 });
    expect(next[1].id).not.toBe(saved[0].id);
    expect((next[1] as { clicks: number }).clicks).toBe(0);
    expect(next[2].id).not.toBe(saved[1].id); // a heading's id cannot become a text block's
  });
});

describe("pages, counters and redirects", () => {
  beforeEach(() => { for (const p of store.listPages()) store.deletePage(p.id); });

  it("creates a page with the Kraft default, a unique slug, and rejects reserved or taken ones", () => {
    const a = store.createPage({ name: "Sharma Dental" });
    expect(a.ok && a.page).toMatchObject({ slug: "sharma-dental", template: "kraft", accent: "", logoSize: 112, showLogo: true, showName: true, blocks: [], published: false });
    expect(store.createPage({ name: "Sharma Dental" })).toMatchObject({ ok: false });
    expect(store.createPage({ name: "x", slug: "api" })).toMatchObject({ ok: false });
    expect(store.createPage({ name: "x", slug: "ab" })).toMatchObject({ ok: false });
  });

  it("saves the design: a real template, a hex accent, a clamped logo size, the toggles", () => {
    const made = store.createPage({ name: "Cafe" });
    if (!made.ok) throw new Error("create");
    const r = store.updatePage(made.page.id, { template: "jaipur", accent: "#F97316", logoSize: 999, showLogo: false, showName: false, bio: "B".repeat(400) });
    if (!r.ok) throw new Error("save");
    expect(r.page).toMatchObject({ template: "jaipur", accent: "#f97316", logoSize: 160, showLogo: false, showName: false });
    expect(r.page.bio).toHaveLength(280);
    expect(store.updatePage(made.page.id, { template: "no-such-template" })).toMatchObject({ ok: false, status: 400 });
    const junk = store.updatePage(made.page.id, { accent: "red; background:url(x)" });
    expect(junk.ok && junk.page.accent).toBe(""); // not an accent: dropped, never stored
  });

  it("validates blocks on save and keeps counts server-side, through a reorder", () => {
    const made = store.createPage({ name: "Cafe", published: true });
    if (!made.ok) throw new Error("create");
    expect(store.updatePage(made.page.id, { blocks: [{ type: "link", title: "Bad", url: "javascript:alert(1)" }] })).toMatchObject({ ok: false });
    const saved = store.updatePage(made.page.id, { blocks: [{ type: "link", title: "Menu", url: "cafe.com/menu" }, { type: "heading", text: "Hours" }] });
    if (!saved.ok) throw new Error("save");
    const linkId = saved.page.blocks[0].id;
    expect(store.recordClick("cafe", linkId)).toBe("https://cafe.com/menu");
    expect(store.recordClick("cafe", linkId)).toBe("https://cafe.com/menu");
    // reorder, edit the title, and try to set the count: the count cannot change
    const edited = store.updatePage(made.page.id, { blocks: [{ type: "heading", id: saved.page.blocks[1].id, text: "Hours" }, { type: "link", id: linkId, title: "Menu v2", url: "cafe.com/menu", clicks: 0 }] });
    if (!edited.ok) throw new Error("edit");
    expect(edited.page.blocks[1]).toMatchObject({ id: linkId, title: "Menu v2", clicks: 2 });
  });

  it("counts clicks on a banner, and only redirects for published pages and enabled blocks", () => {
    const made = store.createPage({ name: "Gym", published: false });
    if (!made.ok) throw new Error("create");
    const saved = store.updatePage(made.page.id, { blocks: [
      { type: "link", title: "Join", url: "gym.in/join" }, { type: "link", title: "Off", url: "gym.in/off", enabled: false },
      { type: "banner", imageUrl: "https://cdn.example.com/b.png", url: "gym.in/sale" }, { type: "banner", imageUrl: "https://cdn.example.com/c.png" }, { type: "heading", text: "Hi" },
    ] });
    if (!saved.ok) throw new Error("save");
    const [join, off, banner, plainBanner, heading] = saved.page.blocks;
    expect(store.recordClick("gym", join.id)).toBeNull(); // draft page
    store.updatePage(made.page.id, { published: true });
    expect(store.recordClick("gym", join.id)).toBe("https://gym.in/join");
    expect(store.recordClick("gym", banner.id)).toBe("https://gym.in/sale");
    expect((store.getPageBySlug("gym")!.blocks[2] as { clicks: number }).clicks).toBe(1);
    expect(store.recordClick("gym", off.id)).toBeNull(); // disabled
    expect(store.recordClick("gym", plainBanner.id)).toBeNull(); // a banner with no link has nowhere to go
    expect(store.recordClick("gym", heading.id)).toBeNull(); // not clickable
    expect(store.recordClick("gym", "nope")).toBeNull();
    expect(store.recordClick("other", join.id)).toBeNull();
    store.recordView("gym");
    store.recordView("gym");
    expect(store.getPageBySlug("gym")?.views).toBe(2);
  });
});

describe("pages saved before the redesign", () => {
  it("get blocks (same ids and counts), the closest template and the defaults, and old clients still work", () => {
    const legacy = { id: "bio_old", slug: "oldpage", name: "Old", bio: "hi", avatarUrl: "", theme: "ocean", published: true, views: 5, createdAt: 1, updatedAt: 1, links: [{ id: "lnk_1", title: "Site", url: "https://old.com", enabled: true, clicks: 9 }, { id: "lnk_2", title: "Hidden", url: "https://h.com", enabled: false, clicks: 0 }] };
    writeFileSync(file, JSON.stringify({ version: 1, pages: [legacy] }));
    const p = store.getPageBySlug("oldpage")!;
    expect(p).toMatchObject({ template: "sky", accent: "", logoSize: 112, showLogo: true, showName: true });
    expect(p.blocks).toEqual([{ type: "link", id: "lnk_1", title: "Site", url: "https://old.com", enabled: true, clicks: 9 }, { type: "link", id: "lnk_2", title: "Hidden", url: "https://h.com", enabled: false, clicks: 0 }]);
    expect(p.links).toBeUndefined();
    // the old /go/<id> address keeps working and the count carries on from 9
    expect(store.recordClick("oldpage", "lnk_1")).toBe("https://old.com/");
    expect((store.getPageBySlug("oldpage")!.blocks[0] as { clicks: number }).clicks).toBe(10);
    // an older client that still sends `links` and `theme` is understood
    const r = store.updatePage("bio_old", { theme: "sunset", links: [{ id: "lnk_1", title: "Site 2", url: "old.com" }] });
    expect(r.ok && r.page.template).toBe("sunset");
    expect(r.ok && r.page.blocks[0]).toMatchObject({ type: "link", id: "lnk_1", title: "Site 2", clicks: 10 });
  });

  it("linksToBlocks keeps ids and counts", () => {
    expect(linksToBlocks([{ id: "a", title: "T", url: "https://x.com", enabled: true, clicks: 3 }])).toEqual([{ type: "link", id: "a", title: "T", url: "https://x.com", enabled: true, clicks: 3 }]);
  });
});
