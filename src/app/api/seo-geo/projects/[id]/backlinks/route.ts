// Backlinks of a project's website. GET returns the saved readings (newest last). POST fetches a fresh reading from the market-data service and saves it: one
// credit-charged lookup (3 credits), refunded if it fails, throttled. Without a data account it says so. Public reports never include these costs or raw answers.

import { connection } from "next/server";
import { done, failure } from "@/lib/auth/http";
import { metered } from "@/lib/credits/meter";
import { refreshBacklinks } from "@/lib/seo-geo/backlinks";
import { getProject } from "@/lib/seo-geo/projects";
import { providerConfigured } from "@/lib/seo-geo/providers/dataforseo";
import { currentWorkspace } from "@/lib/workspace-context";
import { ownerRoute } from "@/lib/workspace-guard";

type Ctx = { params: Promise<{ id: string }> };
const recent: number[] = [];
const MAX_PER_MINUTE = 4;

export const GET = ownerRoute(async (_request: Request, { params }: Ctx) => {
  await connection();
  const p = getProject((await params).id);
  return p ? done({ configured: providerConfigured(), backlinks: p.backlinks ?? [] }) : failure({ error: "That project was not found.", code: "not_found", status: 404 });
}, ["admin", "reseller"]);

export const POST = ownerRoute(async (_request: Request, { params }: Ctx) => {
  await connection();
  const id = (await params).id;
  const p = getProject(id);
  if (!p) return failure({ error: "That project was not found.", code: "not_found", status: 404 });
  if (!providerConfigured()) return failure({ error: "Backlink data is not connected. Add DATAFORSEO_LOGIN and DATAFORSEO_PASSWORD to .env.local.", code: "not_configured", status: 422 });

  const now = Date.now();
  while (recent.length && now - recent[0] > 60_000) recent.shift();
  if (recent.length >= MAX_PER_MINUTE) return failure({ error: "Too many backlink lookups at once. Wait a minute and try again.", code: "throttled", status: 429 });
  recent.push(now);

  const out = await metered(currentWorkspace(), "seo-geo-backlinks", () => refreshBacklinks(id))
    .catch((e: unknown) => ({ ok: false as const, status: 422 as const, code: "data" as const, error: e instanceof Error ? e.message : "The backlinks could not be fetched." }));
  if (!out.ok) return failure({ error: out.error, code: out.code, status: out.status });
  return done({ configured: true, backlinks: out.value });
}, ["admin", "reseller"]);
