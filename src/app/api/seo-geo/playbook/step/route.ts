import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson, str } from "@/lib/auth/http";
import { isYmyl } from "@/lib/seo-geo/playbook/readiness";
import { getPlaybook, normHost, updateStep } from "@/lib/seo-geo/playbook/store";
import { ownerRoute } from "@/lib/workspace-guard";

// {host, id, status?: "todo"|"doing"|"done"|"skipped", note?, skippedWhy?}: records what the owner did on one step.
export const POST = ownerRoute(async (request: NextRequest) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const host = normHost(str(r.body.host));
  if (!host) return failure({ error: "Choose a website.", code: "invalid", status: 400 });
  if (r.body.status === "skipped" && !str(r.body.skippedWhy).trim()) return failure({ error: "Say why you are skipping this step.", code: "invalid", status: 400 });
  // Health, money, legal and safety topics are judged on credentials: the expert steps cannot be ticked without a named reviewer.
  if (r.body.status === "done" && (str(r.body.id) === "experts" || str(r.body.id) === "people-schema")) {
    const cur = getPlaybook(host);
    if (isYmyl(cur.data.brief.category, cur.data.brief.name, ...cur.data.keywords.map((k) => k.term)) && !cur.data.people.some((p) => p.reviewer)) return failure({ error: "Your topic looks like health, money, legal or safety, which are judged on credentials. Add a qualified reviewer in the toolkit (Brand and people) first, with credentials you can show.", code: "invalid", status: 400 });
  }
  const pb = updateStep(host, str(r.body.id), { status: r.body.status, note: r.body.note, skippedWhy: r.body.skippedWhy });
  if (!pb) return failure({ error: "Unknown step.", code: "not_found", status: 404 });
  return done({ recorded: pb.steps[str(r.body.id)] });
}, ["admin", "reseller"]);
