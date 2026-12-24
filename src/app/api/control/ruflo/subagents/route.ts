// Admin > Ruflo > Subagents: the agents the AI Coding Agent may hand work to.
//   GET                                   -> every definition (draft, live version, history) and the allowed tools
//   POST {action:"save", name, description, prompt, model?, tools?}   save a draft
//        {action:"publish", name}          make the draft the live version (the next run can delegate to it)
//        {action:"retire"|"unretire", name}
//        {action:"delete", name}           only when not live
//        {action:"seed"}                   add the starter agents (as drafts)
// Every change is written to the audit log.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson, str } from "@/lib/auth/http";
import { adminRoute } from "@/lib/admin/route";
import { recordAudit } from "@/lib/admin/audit";
import { ALL_MODELS } from "@/lib/ruflo/policy";
import { MAX_LIVE, SUBAGENT_TOOLS, deleteDef, listAgentDefs, publish, saveDraft, seedDefaults, setRetired } from "@/lib/ruflo/agent-defs";

const payload = () => ({ agents: listAgentDefs(), tools: SUBAGENT_TOOLS, models: ALL_MODELS, maxLive: MAX_LIVE });

export const GET = adminRoute(async () => {
  await connection();
  return done(payload(), { headers: { "Cache-Control": "no-store" } });
});

export const POST = adminRoute(async (request: NextRequest, actor) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const b = r.body;
  const action = str(b.action);
  const audit = (what: string, name: string, reason: string, details?: Record<string, unknown>) =>
    recordAudit({ actorId: actor.id, actorEmail: actor.email, action: `ruflo.subagent-${what}`, targetType: "coding-subagent", targetId: name, reason, details });
  const refuse = (out: { error: string; status: number }) => failure({ error: out.error, code: "refused", status: out.status });

  switch (action) {
    case "save": {
      const out = saveDraft(b.name, b, actor.email);
      if (!out.ok) return refuse(out);
      audit("save", out.value.name, `Saved a draft of the ${out.value.name} subagent`);
      return done({ ...payload(), saved: out.value.name });
    }
    case "publish": {
      const out = publish(b.name, actor.email);
      if (!out.ok) return refuse(out);
      audit("publish", out.value.name, `Published version ${out.value.published?.version} of the ${out.value.name} subagent`, { version: out.value.published?.version, tools: out.value.published?.tools, model: out.value.published?.model });
      return done(payload());
    }
    case "retire":
    case "unretire": {
      const out = setRetired(b.name, action === "retire", actor.email);
      if (!out.ok) return refuse(out);
      audit(action, out.value.name, `${action === "retire" ? "Retired" : "Brought back"} the ${out.value.name} subagent`);
      return done(payload());
    }
    case "delete": {
      const out = deleteDef(b.name);
      if (!out.ok) return refuse(out);
      audit("delete", String(b.name), `Deleted the ${String(b.name)} subagent`);
      return done(payload());
    }
    case "seed": {
      const out = seedDefaults(actor.email);
      if (out.added.length) audit("seed", "starter-agents", `Added the starter agents: ${out.added.join(", ")}`);
      return done({ ...payload(), added: out.added });
    }
    default:
      return failure({ error: "Unknown action.", code: "invalid", status: 400 });
  }
});
