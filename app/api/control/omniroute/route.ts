// Admin > OmniRoute — the backup model route for every AI agent (admin accounts only; the proxy refuses everyone else).
//   GET                                                  -> the connection (no key), models, default / tier presets, every agent's backup and its 30-day numbers
//   POST {action: "save-connection", baseUrl, apiKey?, clearKey?}   save the server address and (encrypted) key
//        {action: "test-connection"}                      list the models once and remember the result
//        {action: "refresh-models"}                       fetch OmniRoute's model list (new models start unticked)
//        {action: "set-models", ids: string[]}            the models agents may choose
//        {action: "set-default", model}                   the default backup model
//        {action: "set-tier-defaults", tierDefaults}      one model per kind of agent (writer, judge, researcher, other)
//        {action: "set-master", on}                       the backup for every agent, on or off
//        {action: "set-agent-backup", slug, enabled?, model?, onMissingKey?}
//        {action: "set-backup-all", enabled?, model?, onMissingKey?}
//        {action: "test-agent", slug}                     one real call through that agent's backup route
// Every change is also written to the audit log.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson, str } from "@/lib/auth/http";
import { adminRoute } from "@/lib/admin/route";
import { omniView, saveConnection, testAgentBackup, testConnection } from "@/lib/agents/omniroute-admin";
import { getAgent, setBackup, setBackupAll, setOmniEnabledModels, setOmniRoute } from "@/lib/agents/store";

export const GET = adminRoute(async () => {
  await connection();
  return done(omniView(), { headers: { "Cache-Control": "no-store" } });
});

export const POST = adminRoute(async (request: NextRequest, actor) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const b = r.body;
  const refuse = (out: { ok: false; error: string; status: number }) => failure({ error: out.error, code: "refused", status: out.status });
  const patch = { enabled: b.enabled, model: b.model, onMissingKey: b.onMissingKey };

  switch (str(b.action)) {
    case "save-connection": {
      const out = saveConnection({ baseUrl: b.baseUrl, apiKey: b.apiKey, clearKey: b.clearKey === true }, actor);
      return out.ok ? done(omniView()) : refuse(out);
    }
    case "test-connection":
    case "refresh-models": {
      const out = await testConnection(actor, str(b.action) === "refresh-models");
      return out.ok ? done({ ...omniView(), tested: { ok: true, latencyMs: out.latencyMs, models: out.models.length } }) : refuse(out);
    }
    case "set-models": {
      const out = setOmniEnabledModels(b.ids, actor);
      return out.ok ? done({ ...omniView(), dropped: out.dropped }) : refuse(out);
    }
    case "set-default": {
      const out = setOmniRoute({ defaultModel: b.model }, actor);
      return out.ok ? done(omniView()) : refuse(out);
    }
    case "set-tier-defaults": {
      const out = setOmniRoute({ tierDefaults: b.tierDefaults }, actor);
      return out.ok ? done(omniView()) : refuse(out);
    }
    case "set-master": {
      if (typeof b.on !== "boolean") return failure({ error: "Send on: true or false.", code: "invalid", status: 400 });
      const out = setOmniRoute({ enabled: b.on }, actor);
      return out.ok ? done(omniView()) : refuse(out);
    }
    case "set-agent-backup": {
      const out = setBackup(str(b.slug), patch, actor);
      return out.ok ? done(omniView()) : refuse(out);
    }
    case "set-backup-all": {
      const out = setBackupAll(patch, actor);
      return out.ok ? done({ ...omniView(), changed: out.changed }) : refuse(out);
    }
    case "test-agent": {
      if (!getAgent(str(b.slug))) return failure({ error: "That agent doesn't exist.", code: "refused", status: 404 });
      return done({ test: await testAgentBackup(str(b.slug)) });
    }
    default:
      return failure({ error: "Unknown action.", code: "action", status: 400 });
  }
});
