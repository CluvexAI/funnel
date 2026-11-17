import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { metered } from "@/lib/credits/meter";
import { done, failure, readJson } from "@/lib/auth/http";
import { ownerRoute } from "@/lib/workspace-guard";
import { currentWorkspace } from "@/lib/workspace-context";
import { checkTotalCount, quotaMessage } from "@/lib/workspace-quota";
import { briefFrom, generateSitePlan } from "@/lib/websites/ai-plan";
import { planToDoc } from "@/lib/websites/plan-to-doc";
import { countSites, createSite } from "@/lib/websites/store";

// Build with AI. Credits are charged before the work and given back if it fails (lib/credits/meter.ts).
export const POST = ownerRoute(async (request: NextRequest) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const ws = currentWorkspace();
  const q = checkTotalCount(ws, "website-builder", countSites());
  if (!q.ok) return failure({ error: quotaMessage(q), code: "quota", status: 429 });
  const b = briefFrom(r.body);
  if (!b.ok) return failure({ error: b.error, code: "brief", status: 400 });
  const out = await metered(ws, "website-ai", async () => generateSitePlan(b.brief));
  if (!out.ok) return failure({ error: out.error, code: out.code, status: out.status });
  const { plan, provider } = out.value;
  const site = createSite({ name: plan.brief.businessName, doc: planToDoc(plan, "pending"), source: "ai" });
  return done({ id: site.id, provider }, { status: 201 });
}, ["admin", "reseller"]);
