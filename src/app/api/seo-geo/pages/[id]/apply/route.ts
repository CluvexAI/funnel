import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { migrateDoc } from "@/components/builder/model";
import { done, failure, readJson, str } from "@/lib/auth/http";
import { applyChanges } from "@/lib/seo-geo/fixes";
import { changesFromKit } from "@/lib/seo-geo/page-optimizer/apply";
import { getPage } from "@/lib/seo-geo/page-optimizer/store";
import { getSite, saveDoc } from "@/lib/websites/store";
import { ownerRoute } from "@/lib/workspace-guard";

type Ctx = { params: Promise<{ id: string }> };

// Puts a Page Optimizer fix kit onto a page of one of the reseller's Website Builder sites: the DRAFT only, never published.
//   {action: "preview", siteId, pageId}                       the changes it would make, each shown before and after, and the draft's revision
//   {action: "apply", siteId, pageId, accept: [ids], baseRev}  applies the accepted ones; refused with 409 if the site was edited since the preview
// Anything that still has a [NEEDS: ...] gap is left out. Text the owner has edited since is left alone.
export const POST = ownerRoute(async (request: NextRequest, { params }: Ctx) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const saved = getPage((await params).id);
  if (!saved) return failure({ error: "Page check not found.", code: "not_found", status: 404 });
  const site = getSite(str(r.body.siteId));
  if (!site) return failure({ error: "Choose one of your Website Builder sites.", code: "not_found", status: 404 });
  const doc = migrateDoc(site.doc);
  const page = doc?.pages.find((p) => p.id === str(r.body.pageId));
  if (!doc || !page) return failure({ error: "Choose the page of the site that this check is about.", code: "not_found", status: 404 });
  const { changes, notes } = changesFromKit(page, saved.kit);

  if (r.body.action !== "apply") return done({ changes, notes, baseRev: site.rev, siteName: site.name, pageName: page.name, published: !!site.published });

  const accept = new Set((Array.isArray(r.body.accept) ? r.body.accept : []).filter((x): x is string => typeof x === "string").slice(0, 60));
  if (typeof r.body.baseRev !== "number" || r.body.baseRev !== site.rev) return failure({ error: "The website was changed after you looked at these changes. Preview them again so nothing you did is overwritten.", code: "conflict", status: 409 });
  const chosen = changes.filter((c) => accept.has(c.id));
  if (!chosen.length) return failure({ error: "Choose at least one change to add.", code: "invalid", status: 400 });
  const result = applyChanges(doc, chosen);
  let rev = site.rev;
  if (result.applied.length) {
    const s = saveDoc(site.id, result.doc, site.rev);
    if (!s.ok) return failure({ error: "The website was changed while this was applied. Preview the changes again.", code: "conflict", status: 409 });
    rev = s.rev;
  }
  return done({ applied: result.applied.length, skipped: result.skipped.length, rev, siteId: site.id, pageId: page.id });
}, ["admin", "reseller"]);
