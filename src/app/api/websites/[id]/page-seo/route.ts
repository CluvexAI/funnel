import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { migrateDoc } from "@/components/builder/model";
import { done, failure, readJson } from "@/lib/auth/http";
import { metered } from "@/lib/credits/meter";
import { currentWorkspace } from "@/lib/workspace-context";
import { ownerRoute } from "@/lib/workspace-guard";
import { PageSeoUnavailable, suggestPageSeo } from "@/lib/websites/page-seo-ai";
import { getSite } from "@/lib/websites/store";

type Ctx = { params: Promise<{ id: string }> };

// POST /api/websites/:id/page-seo: suggested search text for one page of the draft the editor is showing. Nothing is saved here.
export const POST = ownerRoute(async (request: NextRequest, { params }: Ctx) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const site = getSite((await params).id);
  if (!site) return failure({ error: "Website not found.", code: "not_found", status: 404 });
  if (JSON.stringify(r.body.doc ?? "").length > 6_000_000) return failure({ error: "This website is too large.", code: "too_large", status: 413 });
  const doc = migrateDoc(r.body.doc);
  const page = doc?.pages.find((p) => p.id === r.body.pageId);
  if (!doc || !page) return failure({ error: "That page could not be read.", code: "invalid", status: 400 });
  try {
    const out = await metered(currentWorkspace(), "website-ai-edit", () => suggestPageSeo(doc, page, site.name));
    if (!out.ok) return failure({ error: out.error, code: out.code, status: out.status });
    return done({ suggestion: out.value });
  } catch (e) {
    if (e instanceof PageSeoUnavailable) return failure({ error: e.message, code: "unavailable", status: 503 });
    throw e;
  }
}, ["admin", "reseller"]);
