// @vitest-environment jsdom
// The one renderer draws the public page, the preview and the thumbnails. User text must never become HTML, and no user value may reach a style.

import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { TEMPLATES } from "@/lib/link-in-bio/templates";
import type { BioBlock } from "@/lib/link-in-bio/shared";
import { BioRenderer, SAMPLE_PAGE, type RenderPage } from "../bio-renderer";

const page = (over: Partial<RenderPage> = {}): RenderPage => ({ ...SAMPLE_PAGE, slug: "asha", name: "Asha Studio", bio: "Hello there", template: "kraft", blocks: [], ...over });
const html = (p: RenderPage, mode: "live" | "preview" | "thumb" = "live") => renderToStaticMarkup(<BioRenderer page={p} mode={mode} />);

const EVIL = `<img src=x onerror=alert(1)><script>alert(1)</script>"'><svg onload=alert(1)>`;

describe("BioRenderer: user text is never HTML", () => {
  it("escapes the name, bio, link titles, headings, text, banner alt and video title", () => {
    const blocks: BioBlock[] = [
      { type: "link", id: "l1", title: EVIL, url: "https://a.com", enabled: true, clicks: 0 },
      { type: "heading", id: "h1", text: EVIL, enabled: true },
      { type: "text", id: "t1", text: EVIL, enabled: true },
      { type: "banner", id: "b1", imageUrl: "https://cdn.example.com/x.png", alt: EVIL, url: "https://a.com", enabled: true, clicks: 0 },
      { type: "video", id: "v1", provider: "youtube", videoId: "dQw4w9WgXcQ", title: EVIL, enabled: true },
    ];
    for (const mode of ["live", "preview"] as const) {
      const out = html(page({ name: EVIL, bio: EVIL, blocks }), mode);
      // Parse what we produced the way a browser would: there must be no script, no svg, and no attribute that runs code.
      const doc = new DOMParser().parseFromString(`<body>${out}</body>`, "text/html");
      expect(doc.querySelector("script,svg,object,embed"), mode).toBeNull();
      expect([...doc.querySelectorAll("*")].flatMap((el) => [...el.attributes].map((a) => a.name)).filter((n) => n.startsWith("on")), mode).toEqual([]);
      expect([...doc.querySelectorAll("img")].every((i) => i.getAttribute("src") !== "x"), mode).toBe(true);
      expect(out, mode).toContain("&lt;script&gt;"); // the text is shown as text
    }
  });

  it("never puts a user value into a style: only colours and sizes we computed", () => {
    const out = html(page({ accent: "red; background:url(https://evil.com/x)", logoSize: 5000 }));
    expect(out).not.toContain("evil.com");
    expect(out).not.toMatch(/style="[^"]*red;/);
    expect(out).toMatch(/width:160px/); // the logo size was clamped, not trusted
  });

  it("uses an accent only when it is a real #rrggbb colour", () => {
    expect(html(page({ accent: "#ff0000" }))).toContain("#ff0000");
  });
});

describe("BioRenderer: blocks", () => {
  const blocks: BioBlock[] = [
    { type: "link", id: "l1", title: "Menu", url: "https://a.com", enabled: true, clicks: 0 },
    { type: "link", id: "l2", title: "Hidden", url: "https://a.com", enabled: false, clicks: 0 },
    { type: "banner", id: "b1", imageUrl: "/api/uploads/b.png", alt: "Sale", url: "https://a.com/sale", enabled: true, clicks: 0 },
    { type: "video", id: "v1", provider: "vimeo", videoId: "123456789", title: "Tour", enabled: true },
  ];

  it("live: links and banners go through the click counter, videos embed only YouTube or Vimeo, disabled blocks are not drawn", () => {
    const out = html(page({ blocks }));
    expect(out).toContain('href="/api/bio/asha/go/l1"');
    expect(out).toContain('href="/api/bio/asha/go/b1"');
    expect(out).toContain("https://player.vimeo.com/video/123456789");
    expect(out).toMatch(/sandbox="[^"]*allow-scripts/);
    expect(out).not.toContain("Hidden");
    expect(out).not.toContain('href="https://a.com'); // the real address is never in the page, only the counter
    expect(out).toContain("Made with Cluvex");
  });

  it("a video with an invalid id draws nothing, not an iframe", () => {
    const out = html(page({ blocks: [{ type: "video", id: "v", provider: "youtube", videoId: "x\"><script>", title: "", enabled: true }] }));
    expect(out).not.toContain("<iframe");
    expect(out).not.toContain("<script");
  });

  it("preview: links are inert and videos are a placeholder (nothing loads)", () => {
    const out = html(page({ blocks }), "preview");
    expect(out).not.toContain("<iframe");
    expect(out).not.toContain("/go/");
    expect(out).toContain("Menu");
  });

  it("an uploaded video plays in the browser's own player (nothing loads until play), with its cover picture", () => {
    const out = html(page({ blocks: [{ type: "video_file", id: "u1", videoUrl: "/api/uploads/tour.mp4", posterUrl: "/api/uploads/cover.png", title: "Tour", enabled: true }] }));
    expect(out).toContain("<video");
    expect(out).toContain('src="/api/uploads/tour.mp4"');
    expect(out).toContain('poster="/api/uploads/cover.png"');
    expect(out).toContain("controls");
    expect(out).toContain('preload="metadata"');
    expect(out).not.toContain("<iframe");
    expect(html(page({ blocks: [{ type: "video_file", id: "u2", videoUrl: "", posterUrl: "", title: "", enabled: true }] }))).not.toContain("<video");
  });

  it("an empty page says 'No links yet'", () => expect(html(page())).toContain("No links yet"));
  it("brand name and logo can be hidden", () => {
    const out = html(page({ showName: false, showLogo: false }));
    expect(out).not.toContain("Asha Studio");
    expect(out).not.toContain("border-radius:50%");
  });
});

describe("BioRenderer: thumbnails", () => {
  it("every one of the 150 templates renders as a thumbnail with no page content", () => {
    for (const t of TEMPLATES) {
      const out = html({ ...SAMPLE_PAGE, template: t.key }, "thumb");
      expect(out, t.name).toContain(`data-bio-template="${t.key}"`);
      expect(out, t.name).not.toContain("Made with");
      expect(out, t.name).not.toContain("<h1");
    }
  });

  it("the thumbnail and the live page come from the same template (same background)", () => {
    const t = TEMPLATES.find((x) => x.key === "jaipur")!;
    const bg = t.bg.replace(/"/g, "&quot;");
    expect(html({ ...SAMPLE_PAGE, template: "jaipur" }, "thumb")).toContain(bg.split(",")[0]);
    expect(html(page({ template: "jaipur" }))).toContain(bg.split(",")[0]);
  });

  it("an unknown template falls back to Kraft instead of crashing", () => {
    expect(html(page({ template: "does-not-exist" }))).toContain('data-bio-template="kraft"');
  });
});
