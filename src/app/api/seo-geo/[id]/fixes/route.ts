import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { migrateDoc } from "@/components/builder/model";
import { done, failure, readJson } from "@/lib/auth/http";
import { metered } from "@/lib/credits/meter";
import { proposeFixes } from "@/lib/seo-geo/fixes";
import { getScan, patchScan } from "@/lib/seo-geo/store";
import { currentWorkspace } from "@/lib/workspace-context";
import { ownerRoute } from "@/lib/workspace-guard";
import { getSite } from "@/lib/websites/store";
import { siteNameOf } from "@/lib/websites/seo";

type Ctx = { params: Promise<{ id: string }> };

// POST {actionIds?: string[]}: proposes changes to the site's DRAFT from the scan's plan. It stores the proposals on the scan and changes
// nothing on the site. With an AI key the writer makes the wording (charged as one batch of fixes); without one the built-in rules run for free.
export const POST = ownerRoute(async (request: NextRequest, { params }: Ctx) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const scan = getScan((await params).id);
  if (!scan || scan.status !== "ready") return failure({ error: "Scan not found.", code: "not_found", status: 404 });
  const site = scan.siteId ? getSite(scan.siteId) : null;
  if (!site) return failure({ error: "Fixes work on Website Builder sites. Scan one of your own sites to use them.", code: "no_site", status: 400 });
  const actionIds = (Array.isArray(r.body.actionIds) ? r.body.actionIds : []).filter((x): x is string => typeof x === "string" && /^act-[a-z0-9-]+$/.test(x)).slice(0, 60);
  const doc = migrateDoc(site.doc);
  if (!doc) return failure({ error: "The site could not be read.", code: "invalid", status: 400 });
  const useAi = !!process.env.ANTHROPIC_API_KEY?.trim();
  const run = () => proposeFixes({ doc, scan, name: siteNameOf(doc, site.name), useAi }, actionIds, site.rev);
  const out = useAi ? await metered(currentWorkspace(), "seo-geo-fix", run) : ({ ok: true, value: await run() } as const);
  if (!out.ok) return failure({ error: out.error, code: out.code, status: out.status });
  patchScan(scan.id, { fixes: out.value });
  return done({ fixes: out.value });
}, ["admin", "reseller"]);
