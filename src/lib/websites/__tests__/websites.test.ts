// Website Builder: templates, the AI text safety net, and the per-workspace store (create, save conflicts, publish snapshot, delete).
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { migrateDoc } from "@/components/builder/model";

const A = "rs-1";
const B = "rs-2";

async function fresh() {
  const dir = mkdtempSync(join(tmpdir(), "wb-"));
  // Every file is a temp file, including each workspace's own websites document (the per-workspace env name ends in the workspace id).
  for (const [k, f] of [["AUTH_STORE_PATH", "auth"], ["ADMIN_ACCESS_PATH", "acc"], ["SLUG_REGISTRY_PATH", "slugs"], ["WEBSITES_STORE_PATH", "sites"], ["WEBSITES_STORE_PATH_RS_1", "sites-rs1"], ["WEBSITES_STORE_PATH_RS_2", "sites-rs2"], ["LINK_IN_BIO_HOSTS_PATH", "hosts"], ["USAGE_STORE_PATH", "use"]]) process.env[k] = join(dir, `${f}.json`);
  vi.resetModules();
  const st = await import("../store");
  const { blankDoc } = await import("../plan-to-doc");
  const { runInWorkspace } = await import("@/lib/workspace-context");
  const slugs = await import("@/lib/slugs/registry");
  return { st, blankDoc, runIn: runInWorkspace, slugs };
}

describe("templates", () => {
  it("every template is a valid builder document with a start page and unique page slugs", async () => {
    const { TEMPLATES, templateDoc } = await import("../templates");
    expect(TEMPLATES.length).toBeGreaterThan(11);
    expect(new Set(TEMPLATES.map((t) => t.key)).size).toBe(TEMPLATES.length);
    for (const t of TEMPLATES) {
      const d = templateDoc(t, "Test", "x");
      expect(migrateDoc(JSON.parse(JSON.stringify(d))), t.key).not.toBeNull();
      expect(d.pages.some((p) => p.id === d.startPageId), t.key).toBe(true);
      expect(new Set(d.pages.map((p) => p.slug)).size, t.key).toBe(d.pages.length);
      expect(JSON.stringify(d), t.key).not.toContain("http://");
    }
  });
});

describe("template library design", () => {
  it("has 16 categories with three looks each, plus the hand-built Neon design", async () => {
    const { TEMPLATES, TEMPLATE_CATEGORIES } = await import("../templates");
    expect(TEMPLATE_CATEGORIES).toHaveLength(16);
    for (const c of TEMPLATE_CATEGORIES) expect(c.count, c.name).toBeGreaterThanOrEqual(3);
    expect(TEMPLATES[0].key).toBe("gym-fitness-neon");
    expect(TEMPLATES.length).toBe(1 + 16 * 3);
  });

  it("every brand colour yields readable text and buttons on every tone", async () => {
    const { ARCHETYPES, fontsOf } = await import("../design/archetypes");
    const { makeTheme } = await import("../design/kit");
    const { contrast } = await import("@/lib/theme/engine");
    for (const a of ARCHETYPES) {
      for (const brand of a.accents) {
        const t = makeTheme(brand, { ...fontsOf(a), pattern: a.pattern });
        expect(contrast(t.brandOnLight, "#FFFFFF"), `${a.key} ${brand} on light`).toBeGreaterThanOrEqual(4.5);
        expect(contrast(t.brandOnDark, t.dark), `${a.key} ${brand} on dark`).toBeGreaterThanOrEqual(4.5);
        expect(contrast(t.brandContrast, t.brand), `${a.key} ${brand} button`).toBeGreaterThanOrEqual(3);
      }
    }
  });

  it("every page of every template links only to pages of its own site", async () => {
    const { TEMPLATES, templateDoc } = await import("../templates");
    type N = { type: string; props?: Record<string, unknown>; children?: N[] };
    const walk = (nodes: N[], f: (n: N) => void) => { for (const n of nodes) { f(n); if (n.children) walk(n.children, f); } };
    for (const t of TEMPLATES) {
      const d = templateDoc(t, "Test", "x");
      const ids = new Set(d.pages.map((p) => p.id));
      for (const p of d.pages) walk(p.tree as unknown as N[], (n) => { if (n.type === "button" && n.props?.linkType === "page") expect(ids.has(String(n.props.pageId)), `${t.key}/${p.slug}`).toBe(true); });
    }
  });
});

describe("AI text safety", () => {
  it("strips markup, links, emails and phone numbers the owner did not type", async () => {
    const ai = await import("../ai-plan");
    const { EMPTY_BRIEF } = await import("../site-plan");
    const brief = { ...EMPTY_BRIEF, phone: "+91 98310 12129", email: "a@gym.in" };
    const out = ai.cleanModelText("Call 9876543210 or +91 98310 12129, mail x@y.com or a@gym.in, see https://evil.com <b>now</b>", 300, brief);
    expect(out).not.toMatch(/9876543210|x@y\.com|evil|<b>/);
    expect(out).toContain("98310");
    expect(out).toContain("a@gym.in");
  });
  it("falls back to the default wording when the model's lists are missing or too short", async () => {
    const ai = await import("../ai-plan");
    const { EMPTY_BRIEF, categoryPlan } = await import("../site-plan");
    const base = categoryPlan(EMPTY_BRIEF);
    const v = ai.validateCopy({ features: [{ title: "A", text: "B" }], services: "junk" }, base.copy, EMPTY_BRIEF);
    expect(v.features).toBe(base.copy.features);
    expect(v.services).toBe(base.copy.services);
  });
  it("needs a business name and a description", async () => {
    const ai = await import("../ai-plan");
    expect(ai.briefFrom({ businessName: "X", description: "short" }).ok).toBe(false);
    const ok = ai.briefFrom({ businessName: "Iron Gym", description: "A family-run gym in Kolkata.", pages: ["about", "nope"], accent: "red" });
    expect(ok.ok && ok.brief.pages).toContain("home");
    expect(ok.ok && ok.brief.pages).not.toContain("nope");
  });
});

describe("website store", () => {
  let t: Awaited<ReturnType<typeof fresh>>;
  beforeEach(async () => { t = await fresh(); });
  const make = (name = "Iron Gym") => ({ name, doc: undefined as never, source: "blank" as const });

  it("gives a clashing name a numbered slug and keeps workspaces apart", () => {
    const mk = (ws: string) => t.runIn(ws, () => t.st.createSite({ ...make(), doc: t.blankDoc("Iron Gym", "p") }));
    const a1 = mk(A), a2 = mk(A), b1 = mk(B);
    expect([a1.slug, a2.slug]).toEqual(["iron-gym", "iron-gym-2"]);
    expect(b1.slug).not.toBe(a1.slug);
    expect(t.runIn(B, () => t.st.getSite(a1.id))).toBeNull();
    expect(t.runIn(A, () => t.st.listSites().length)).toBe(2);
  });

  it("refuses a stale save and keeps drafts out of the published copy", () => {
    const s = t.runIn(A, () => t.st.createSite({ ...make(), doc: t.blankDoc("Iron Gym", "p") }));
    const edit = { ...s.doc, title: "Edited" };
    expect(t.runIn(A, () => t.st.saveDoc(s.id, edit, 1)).ok).toBe(true);
    const stale = t.runIn(A, () => t.st.saveDoc(s.id, edit, 1));
    expect(!stale.ok && stale.reason).toBe("conflict");
    expect(t.runIn(A, () => t.st.getSiteBySlug(s.slug))?.published).toBeNull();
    t.runIn(A, () => t.st.publishSite(s.id));
    t.runIn(A, () => t.st.saveDoc(s.id, { ...edit, title: "Later draft" }, 2));
    expect(t.runIn(A, () => t.st.getSiteBySlug(s.slug))?.published?.doc.title).toBe("Edited");
    t.runIn(A, () => t.st.unpublishSite(s.id));
    expect(t.runIn(A, () => t.st.getSiteBySlug(s.slug))?.published).toBeNull();
  });

  it("delete frees the public name", () => {
    const s = t.runIn(A, () => t.st.createSite({ ...make(), doc: t.blankDoc("Iron Gym", "p") }));
    expect(t.slugs.ownerOf("website", s.slug)).toBe(A);
    t.runIn(A, () => t.st.deleteSite(s.id));
    expect(t.slugs.ownerOf("website", s.slug)).toBeUndefined();
  });
});
