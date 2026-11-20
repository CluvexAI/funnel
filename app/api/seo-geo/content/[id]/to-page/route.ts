import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { migrateDoc, uniqueSlug } from "@/components/builder/model";
import { done, failure, readJson, str } from "@/lib/auth/http";
import { draftToPage, withNewPage } from "@/lib/seo-geo/content/to-page";
import { getContent } from "@/lib/seo-geo/content/store";
import { getSite, saveDoc } from "@/lib/websites/store";
import { ownerRoute } from "@/lib/workspace-guard";

type Ctx = { params: Promise<{ id: string }> };

// Adds a Content Creation draft to one of the reseller's Website Builder sites as a NEW page of its DRAFT. Never published, existing pages untouched.
//   {action: "preview", siteId}              what the page would contain, what was left out (gaps), its address, and the draft's revision
//   {action: "apply", siteId, baseRev}       adds it; refused with 409 if the site changed since the preview
export const POST = ownerRoute(async (request: NextRequest, { params }: Ctx) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const saved = getContent((await params).id);
  if (!saved) return failure({ error: "Content not found.", code: "not_found", status: 404 });
  const site = getSite(str(r.body.siteId));
  const doc = site ? migrateDoc(site.doc) : null;
  if (!site || !doc) return failure({ error: "Choose one of your Website Builder sites.", code: "not_found", status: 404 });
  const built = draftToPage(saved.draft, saved.input.phone);
  if (!built.ok) return failure({ error: built.error, code: "gap", status: 422 });
  const slug = uniqueSlug(doc.pages, built.value.page.slug);
  if (r.body.action !== "apply") return done({ outline: built.value.outline, skipped: built.value.skipped, slug, name: built.value.page.name, baseRev: site.rev, siteName: site.name, published: !!site.published });
  if (typeof r.body.baseRev !== "number" || r.body.baseRev !== site.rev) return failure({ error: "The website was changed after you looked at this page. Preview it again so nothing you did is overwritten.", code: "conflict", status: 409 });
  const { doc: next, page } = withNewPage(doc, built.value.page);
  const s = saveDoc(site.id, next, site.rev);
  if (!s.ok) return failure({ error: "The website was changed while this was added. Preview it again.", code: "conflict", status: 409 });
  return done({ siteId: site.id, pageId: page.id, slug: page.slug, skipped: built.value.skipped, rev: s.rev }, { status: 201 });
}, ["admin", "reseller"]);
