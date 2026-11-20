import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { migrateDoc } from "@/components/builder/model";
import { done, failure, readJson } from "@/lib/auth/http";
import { applyChanges } from "@/lib/seo-geo/fixes";
import { getScan, patchScan } from "@/lib/seo-geo/store";
import { ownerRoute } from "@/lib/workspace-guard";
import { getSite, saveDoc } from "@/lib/websites/store";

type Ctx = { params: Promise<{ id: string }> };

// POST {accept: string[], reject?: string[]}: applies the accepted changes to the site's DRAFT (revision-checked) and never publishes.
// If the site was edited after the proposals were written, nothing is applied: the owner generates them again, so work is never overwritten.
export const POST = ownerRoute(async (request: NextRequest, { params }: Ctx) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const scan = getScan((await params).id);
  if (!scan?.fixes || !scan.siteId) return failure({ error: "There are no proposed fixes for this scan.", code: "not_found", status: 404 });
  const site = getSite(scan.siteId);
  if (!site) return failure({ error: "The website was not found.", code: "not_found", status: 404 });
  const ids = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").slice(0, 200) : []);
  const accept = new Set(ids(r.body.accept)), reject = new Set(ids(r.body.reject));
  if (site.rev !== scan.fixes.siteRev) return failure({ error: "The website was changed after these fixes were written. Generate them again so nothing you did is overwritten.", code: "conflict", status: 409 });
  const doc = migrateDoc(site.doc);
  if (!doc) return failure({ error: "The site could not be read.", code: "invalid", status: 400 });
  const chosen = scan.fixes.changes.filter((c) => accept.has(c.id) && c.status === "proposed");
  const result = applyChanges(doc, chosen);
  let rev = site.rev;
  if (result.applied.length) {
    const saved = saveDoc(site.id, result.doc, site.rev);
    if (!saved.ok) return failure({ error: "The website was changed while the fixes were applied. Generate them again.", code: "conflict", status: 409 });
    rev = saved.rev;
  }
  const changes = scan.fixes.changes.map((c) => (result.applied.includes(c.id) ? { ...c, status: "applied" as const } : reject.has(c.id) && c.status === "proposed" ? { ...c, status: "rejected" as const } : c));
  patchScan(scan.id, { fixes: { ...scan.fixes, changes, siteRev: rev, ...(result.applied.length ? { appliedAt: Date.now() } : {}) } });
  return done({ applied: result.applied.length, skipped: result.skipped.length, rev, siteId: site.id });
}, ["admin", "reseller"]);
