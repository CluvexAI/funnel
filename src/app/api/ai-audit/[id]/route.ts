import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { currentWorkspace } from "@/lib/workspace-context";
import { NextResponse } from "next/server";
import { failure, readJson, str } from "@/lib/auth/http";
import { guard } from "@/lib/auth/session";
import { deleteAudit, getAudit, markSent, profileOf, refreshContact, saveManualFigures } from "@/lib/ai-audit/store";
import { appendInternal } from "@/lib/crm/store";
import { NEW_LEADS, REPORT_SENT } from "@/lib/crm/events";
import { ownerRoute } from "@/lib/workspace-guard";

type Ctx = { params: Promise<{ id: string }> };

async function GET_(request: NextRequest, ctx: Ctx): Promise<Response> {
  await connection();
  const g = guard(request, ["admin", "reseller"]);
  if (!g.ok) return failure({ error: g.error, code: "forbidden", status: g.status });
  const audit = getAudit((await ctx.params).id);
  // What the deep parts cost us is the agency's business, not the reseller's.
  const { measured, ...visible } = audit ?? ({} as NonNullable<typeof audit>);
  const withProfile = audit ? { ...(currentWorkspace() ? visible : audit), profile: profileOf(audit) } : null;
  return withProfile ? NextResponse.json({ ok: true, audit: withProfile }) : failure({ error: "Audit not found.", code: "missing", status: 404 });
}

// {action: "sent", phone} — remembers that the share link went to the owner's WhatsApp.
// {action: "contact"} — copies the current Settings → Branding contact details onto this audit.
// {action: "figures", figures: {...}} — the visitors, followers and viral-post numbers the owner shared.
async function PATCH_(request: NextRequest, ctx: Ctx): Promise<Response> {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const g = guard(request, ["admin", "reseller"]);
  if (!g.ok) return failure({ error: g.error, code: "forbidden", status: g.status });
  if (str(r.body.action) === "figures") {
    const a = saveManualFigures((await ctx.params).id, (r.body.figures && typeof r.body.figures === "object" ? r.body.figures : {}) as Record<string, unknown>);
    return a ? NextResponse.json({ ok: true }) : failure({ error: "Audit not found.", code: "missing", status: 404 });
  }
  if (str(r.body.action) === "contact") {
    const a = refreshContact((await ctx.params).id);
    return a ? NextResponse.json({ ok: true, contact: a.contact }) : failure({ error: "Audit not found.", code: "missing", status: 404 });
  }
  if (str(r.body.action) !== "sent") return failure({ error: "Unknown action.", code: "action", status: 400 });
  const phone = str(r.body.phone).replace(/[^\d+]/g, "");
  if (phone.replace(/\D/g, "").length < 8) return failure({ error: "Enter a valid WhatsApp number.", code: "invalid", status: 400 });
  const id = (await ctx.params).id;
  const audit = markSent(id, phone);
  if (!audit) return failure({ error: "Audit not found.", code: "missing", status: 404 });
  // "Sent" is recorded when the reseller presses Send on WhatsApp. Move the lead to Report Sent, but only from New Leads: a card
  // the reseller already moved further is left where it is.
  try { appendInternal(currentWorkspace(), { kind: "lead_stage", system: "sales", auditId: id, toStage: REPORT_SENT, onlyFrom: [NEW_LEADS] }); } catch { /* never fail the send */ }
  return NextResponse.json({ ok: true });
}

async function DELETE_(request: NextRequest, ctx: Ctx): Promise<Response> {
  await connection();
  const g = guard(request, ["admin", "reseller"]);
  if (!g.ok) return failure({ error: g.error, code: "forbidden", status: g.status });
  return deleteAudit((await ctx.params).id) ? NextResponse.json({ ok: true }) : failure({ error: "Audit not found.", code: "missing", status: 404 });
}

export const GET = ownerRoute(GET_);
export const PATCH = ownerRoute(PATCH_);
export const DELETE = ownerRoute(DELETE_);
