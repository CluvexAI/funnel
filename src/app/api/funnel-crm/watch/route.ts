import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson } from "@/lib/auth/http";
import { ownerRoute } from "@/lib/workspace-guard";
import { crmWatching } from "@/lib/websites/funnels/crm-report";
import { forgetLeads } from "@/lib/websites/funnels/watch-store";

// The Funnel & Website CRM board: how much each lead has watched, across this workspace's funnels.
export const GET = ownerRoute(async () => {
  await connection();
  return done({ ...(await crmWatching()) });
}, ["admin", "reseller"]);

// {eventIds}: leads deleted for good, whose link to watch data goes with them.
export const DELETE = ownerRoute(async (request: NextRequest) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const ids = Array.isArray(r.body.eventIds) ? r.body.eventIds.filter((id): id is string => typeof id === "string" && /^[A-Za-z0-9_-]{16,64}$/.test(id)).slice(0, 100) : [];
  if (!ids.length) return failure({ error: "No leads given.", code: "invalid", status: 400 });
  try {
    await forgetLeads(ids);
  } catch (e) {
    console.error("[watch] could not forget leads:", e instanceof Error ? e.message : e);
    return failure({ error: "The watch link could not be removed.", code: "storage", status: 503 });
  }
  return done({});
}, ["admin", "reseller"]);
