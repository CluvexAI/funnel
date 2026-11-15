// AI Audit API. GET lists audits (or {count} for the unlock rules); POST runs a new audit.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { failure, readJson, str } from "@/lib/auth/http";
import { guard } from "@/lib/auth/session";
import { countAudits, listAudits, sanitizeBusiness, startAudit } from "@/lib/ai-audit/store";
import { getSaved, markAudited } from "@/lib/ai-audit/saved";
import { currentWorkspace } from "@/lib/workspace-context";
import { metered } from "@/lib/credits/meter";
import { appendInternal } from "@/lib/crm/store";
import { ownerRoute } from "@/lib/workspace-guard";

// Audits fetch a third-party site and may call a paid model, so cap how fast they can be started.
const recent: number[] = [];
const MAX_PER_MINUTE = 10;

async function GET_(request: NextRequest): Promise<Response> {
  await connection();
  const g = guard(request, ["admin", "reseller"]);
  if (!g.ok) return failure({ error: g.error, code: "forbidden", status: g.status });
  if (request.nextUrl.searchParams.get("count")) return NextResponse.json({ ok: true, count: countAudits() });
  // List view: the summary fields only (full findings are fetched per audit).
  const audits = listAudits().map((a) => ({ id: a.id, createdAt: a.createdAt, sentAt: a.sentAt ?? null, business: a.business, scores: a.scores, leadId: a.leadId, status: a.status ?? "ready", percent: a.percent ?? 100, stage: a.stage ?? "", fame: a.fame ?? null, slug: a.slug ?? null }));
  return NextResponse.json({ ok: true, audits });
}

async function POST_(request: NextRequest): Promise<Response> {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const g = guard(request, ["admin", "reseller"]);
  if (!g.ok) return failure({ error: g.error, code: "forbidden", status: g.status });

  const now = Date.now();
  while (recent.length && now - recent[0] > 60_000) recent.shift();
  if (recent.length >= MAX_PER_MINUTE) return failure({ error: "Too many audits at once. Wait a minute and try again.", code: "throttled", status: 429 });

  const biz = sanitizeBusiness(r.body);
  if ("error" in biz) return failure({ error: biz.error, code: "invalid", status: 400 });
  recent.push(now);
  // Resellers: quota and credits are checked first, charged before the work and refunded if it fails (lib/credits/meter.ts).
  const depth = r.body.depth === "deep" ? "deep" : "quick";
  const out = await metered(currentWorkspace(), depth === "deep" ? "ai-audit-deep" : "ai-audit", async () => startAudit(biz, str(r.body.leadId) || null, g.user?.name || "Your consultant", now, depth), { now });
  if (!out.ok) return failure({ error: out.error, code: out.code, status: out.status });
  const audit = out.value;
  const savedId = str(r.body.savedId);
  if (savedId && getSaved(savedId)) markAudited(savedId, audit.id); // a lead saved for later is now audited
  // The Sales Pipeline fills itself: only now, after the audit succeeded and was charged (a failed or refunded audit never gets here).
  // The console files the event as a lead in New Leads; a lead the reseller already has for this business just gets the audit attached.
  try {
    const b = audit.business;
    appendInternal(currentWorkspace(), {
      kind: "audit_lead", system: "sales", auditId: audit.id, leadId: str(r.body.leadId), score: audit.scores?.overall ?? null,
      business: { name: b.name, phone: b.phone ?? "", email: b.email ?? "", website: b.website, city: b.city ?? "", category: b.category ?? "", placeId: b.placeId ?? "", mapsUrl: b.mapsUrl ?? "", rating: b.rating ?? null, reviews: b.reviews ?? null },
    }, now);
  } catch { /* the audit is done; a lead that could not be queued must never fail it */ }
  return NextResponse.json({ ok: true, id: audit.id, scores: audit.scores });
}

export const GET = ownerRoute(GET_);
export const POST = ownerRoute(POST_);
