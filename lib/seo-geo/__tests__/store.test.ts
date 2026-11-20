// The scan store: draft scans, sharing with a public link, the monthly re-scan flag, and keeping workspaces apart. No network: draft scans read the
// site's document only, and the monthly pass is exercised only on the branches that start nothing.
import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const dir = mkdtempSync(path.join(os.tmpdir(), "seo-geo-"));
process.env.SEO_GEO_STORE_PATH = path.join(dir, "scans.json");
process.env.SEO_GEO_STORE_PATH_RS_1 = path.join(dir, "scans-rs1.json");
process.env.SEO_GEO_STORE_PATH_RS_2 = path.join(dir, "scans-rs2.json");
process.env.WEBSITES_STORE_PATH = path.join(dir, "sites.json");
process.env.WEBSITES_STORE_PATH_RS_1 = path.join(dir, "sites-rs1.json");
process.env.WEBSITES_STORE_PATH_RS_2 = path.join(dir, "sites-rs2.json");
process.env.SLUG_REGISTRY_PATH = path.join(dir, "slugs.json");

const store = await import("../store");
const sites = await import("@/lib/websites/store");
const { runInWorkspace } = await import("@/lib/workspace-context");
const { TEMPLATES, templateDoc } = await import("@/lib/websites/templates");

const A = "rs_1", B = "rs_2";
const mkSite = (ws: string | null, name: string) => runInWorkspace(ws, () => sites.createSite({ name, doc: templateDoc(TEMPLATES[0], name, "pending"), source: "template", templateKey: TEMPLATES[0].key }));

describe("draft scans and sharing", () => {
  it("saves a finished draft scan of a site, labelled as a preview and tied to the site's revision", () => {
    const s = mkSite(A, "Iron Forge");
    const r = runInWorkspace(A, () => store.saveDraftScan(s.id));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.scan.status).toBe("ready");
    expect(r.scan.mode).toBe("draft");
    expect(r.scan.siteRev).toBe(s.rev);
    expect(r.scan.scores.geo).not.toBeNull();
    expect(runInWorkspace(A, () => store.listScans()).some((x) => x.id === r.scan.id)).toBe(true);
    expect(runInWorkspace(A, () => store.saveDraftScan("site_missing")).ok).toBe(false);
  });
  it("keeps one workspace's scans away from another's", () => {
    const s = mkSite(A, "Iron Forge Two");
    const a = runInWorkspace(A, () => store.saveDraftScan(s.id));
    expect(a.ok && runInWorkspace(B, () => store.getScan(a.scan.id))).toBeFalsy();
    expect(runInWorkspace(B, () => store.listScans()).length).toBe(0);
  });
  it("shares a finished scan with a public link that keeps the reseller's branding, and turns it off again", () => {
    const s = mkSite(A, "Iron Forge Three");
    const r = runInWorkspace(A, () => store.saveDraftScan(s.id));
    if (!r.ok) throw new Error("no scan");
    const shared = runInWorkspace(A, () => store.shareScan(r.scan.id));
    expect(shared?.slug).toMatch(/^[a-z0-9-]+$/);
    expect(shared?.contact).toBeDefined();
    expect(runInWorkspace(A, () => store.shareScan(r.scan.id))?.slug).toBe(shared?.slug); // sharing again keeps the link
    expect(runInWorkspace(A, () => store.getScanBySlug(shared!.slug!))?.id).toBe(r.scan.id);
    expect(runInWorkspace(B, () => store.getScanBySlug(shared!.slug!))).toBeUndefined();
    runInWorkspace(A, () => store.unshareScan(r.scan.id));
    expect(runInWorkspace(A, () => store.getScanBySlug(shared!.slug!))).toBeUndefined();
  });
  it("only a finished scan can be shared, and deleting a scan frees its link", () => {
    expect(runInWorkspace(A, () => store.shareScan("seo_nope"))).toBeUndefined();
    const s = mkSite(A, "Iron Forge Four");
    const r = runInWorkspace(A, () => store.saveDraftScan(s.id));
    if (!r.ok) throw new Error("no scan");
    const slug = runInWorkspace(A, () => store.shareScan(r.scan.id))!.slug!;
    expect(runInWorkspace(A, () => store.deleteScan(r.scan.id))).toBe(true);
    expect(runInWorkspace(A, () => store.getScanBySlug(slug))).toBeUndefined();
  });
});

describe("the monthly re-scan flag", () => {
  it("can be turned on only for a finished scan of a live address, never for a preview", () => {
    const s = mkSite(A, "Iron Forge Five");
    const r = runInWorkspace(A, () => store.saveDraftScan(s.id));
    if (!r.ok) throw new Error("no scan");
    expect(runInWorkspace(A, () => store.setAuto(r.scan.id, true))).toBeUndefined();
  });
  it("starts nothing for scans that are not due or have no flag", () => {
    const now = Date.now();
    expect(runInWorkspace(A, () => store.runMonthlyRescans(now)).started).toBe(0);
    expect(runInWorkspace(A, () => store.runMonthlyRescans(now + 90 * 86_400_000)).started).toBe(0); // old but not flagged: left alone
  });
});
