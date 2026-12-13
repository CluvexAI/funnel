// Agent Configuration Center — the registry (admin accounts only; the proxy refuses everyone else).
//   GET                                    -> { masterPause, agents, connectors, pendingApprovals }
//   POST {action: "create", slug, name, cls, codePath?, summary?, owner?}      register an agent
//        {action: "status", slug, status: "active" | "paused"}                 pause / resume one agent (its kill switch)
//        {action: "master-pause", on}                                          pause / resume every agent
//        {action: "save-connector", id?, type, name, secretRef, notes?}        add / edit a shared connector (secret by NAME only)
//        {action: "delete-connector", id}
//        {action: "save-limits", globalCapUsd, defaultAgentCapUsd, maxScheduleFailures}   monthly spend ceiling, default cap, schedule failure limit
// Every change is also written to the audit log.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson, str } from "@/lib/auth/http";
import { adminRoute } from "@/lib/admin/route";
import { connectorView, registrySummary } from "@/lib/agents/admin";
import { saveConnectorWithKey } from "@/lib/agents/keys";
import { createAgent, deleteConnector, resetGlobalPolicy, setAgentStatus, setGlobalPolicy, setMasterPause, updateSettings } from "@/lib/agents/store";

export const GET = adminRoute(async () => {
  await connection();
  return done(registrySummary(), { headers: { "Cache-Control": "no-store" } });
});

export const POST = adminRoute(async (request: NextRequest, actor) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const b = r.body;
  const refuse = (out: { ok: false; error: string; status: number }) => failure({ error: out.error, code: "refused", status: out.status });

  switch (str(b.action)) {
    case "create": {
      const out = createAgent({ slug: str(b.slug), name: str(b.name), cls: str(b.cls), codePath: str(b.codePath), summary: str(b.summary), owner: str(b.owner) }, actor);
      return out.ok ? done({ agent: out.agent }) : refuse(out);
    }
    case "status": {
      const status = str(b.status);
      if (status !== "active" && status !== "paused") return failure({ error: "Unknown status.", code: "invalid", status: 400 });
      const out = setAgentStatus(str(b.slug), status, actor);
      return out.ok ? done({}) : refuse(out);
    }
    case "master-pause": {
      const out = setMasterPause(b.on === true, actor);
      return out.ok ? done({}) : refuse(out);
    }
    case "save-connector": {
      const out = saveConnectorWithKey({ id: b.id, type: b.type, name: b.name, secretRef: b.secretRef, notes: b.notes, baseUrl: b.baseUrl, model: b.model, videoModel: b.videoModel, apiKey: b.apiKey, clearKey: b.clearKey }, actor);
      return out.ok ? done({ connector: connectorView(out.connector) }) : refuse(out);
    }
    case "delete-connector": {
      const out = deleteConnector(str(b.id), actor);
      return out.ok ? done({}) : refuse(out);
    }
    case "save-global-rules": { const out = setGlobalPolicy(b.policy, actor); return out.ok ? done({ policy: out.policy }) : refuse(out); }
    case "reset-global-rules": { const out = resetGlobalPolicy(actor); return out.ok ? done({ policy: out.policy }) : refuse(out); }
    case "save-limits": {
      const out = updateSettings({ globalCapUsd: b.globalCapUsd, defaultAgentCapUsd: b.defaultAgentCapUsd, maxScheduleFailures: b.maxScheduleFailures }, actor);
      return out.ok ? done({ settings: out.settings }) : refuse(out);
    }
    default:
      return failure({ error: "Unknown action.", code: "action", status: 400 });
  }
});
