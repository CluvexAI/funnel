import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson } from "@/lib/auth/http";
import { ownerRoute } from "@/lib/workspace-guard";
import { currentWorkspace } from "@/lib/workspace-context";
import { checkTotalCount, quotaMessage, totalLimit } from "@/lib/workspace-quota";
import { countLogos, createLogo, listLogos } from "@/lib/logos/store";
import { cleanProjectName, validateBrief, validateShortlist, validateSpec } from "@/lib/logos/validate";

export const GET = ownerRoute(async () => {
  await connection();
  const ws = currentWorkspace();
  const q = checkTotalCount(ws, "logo-maker", countLogos());
  return done({ logos: listLogos(), count: countLogos(), limit: totalLimit(ws, "logo-maker"), canCreate: q.ok, blockedReason: q.ok ? "" : quotaMessage(q) });
}, ["admin", "reseller"]);

// {name, brief, spec, shortlist?}: saves a chosen logo. The spec is rebuilt from known parts; raw SVG is never stored.
export const POST = ownerRoute(async (request: NextRequest) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const q = checkTotalCount(currentWorkspace(), "logo-maker", countLogos());
  if (!q.ok) return failure({ error: quotaMessage(q), code: "quota", status: 429 });
  const spec = validateSpec(r.body.spec);
  if (!spec.ok) return failure({ error: spec.error, code: "invalid", status: 400 });
  const brief = validateBrief(r.body.brief);
  const name = cleanProjectName(r.body.name) || brief.name || "My logo";
  if (name.length < 2) return failure({ error: "Give the logo a name.", code: "name", status: 400 });
  const logo = createLogo({ name, brief, spec: spec.value, shortlist: validateShortlist(r.body.shortlist) });
  return done({ id: logo.id, rev: logo.rev }, { status: 201 });
}, ["admin", "reseller"]);
