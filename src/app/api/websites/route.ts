import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson, str } from "@/lib/auth/http";
import { ownerRoute } from "@/lib/workspace-guard";
import { currentWorkspace } from "@/lib/workspace-context";
import { checkTotalCount, quotaMessage, totalLimit } from "@/lib/workspace-quota";
import { blankDoc } from "@/lib/websites/plan-to-doc";
import { countSites, createSite, getSite, listSites } from "@/lib/websites/store";
import { thumbOf } from "@/lib/websites/thumb";
import { TEMPLATES, templateByKey, templateDoc } from "@/lib/websites/templates";

export const GET = ownerRoute(async () => {
  await connection();
  const ws = currentWorkspace();
  const q = checkTotalCount(ws, "website-builder", countSites());
  return done({ sites: listSites().map((s) => ({ ...s, thumb: thumbOf(getSite(s.id)?.doc) })), limit: totalLimit(ws, "website-builder"), canCreate: q.ok, blockedReason: q.ok ? "" : quotaMessage(q), templates: TEMPLATES.length });
}, ["admin", "reseller"]);

// {mode: "blank" | "template", name, templateKey?}
export const POST = ownerRoute(async (request: NextRequest) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const name = str(r.body.name).trim();
  if (name.length < 2 || name.length > 60) return failure({ error: "Give the website a name (2–60 characters).", code: "name", status: 400 });
  const q = checkTotalCount(currentWorkspace(), "website-builder", countSites());
  if (!q.ok) return failure({ error: quotaMessage(q), code: "quota", status: 429 });
  const mode = str(r.body.mode);
  if (mode === "blank") {
    const site = createSite({ name, doc: blankDoc(name, "pending"), source: "blank" });
    return done({ id: site.id }, { status: 201 });
  }
  if (mode === "template") {
    const t = templateByKey(str(r.body.templateKey));
    if (!t) return failure({ error: "That template does not exist.", code: "template", status: 400 });
    const site = createSite({ name, doc: templateDoc(t, name, "pending"), source: "template", templateKey: t.key });
    return done({ id: site.id }, { status: 201 });
  }
  return failure({ error: "Pick blank, template or AI.", code: "mode", status: 400 });
}, ["admin", "reseller"]);
