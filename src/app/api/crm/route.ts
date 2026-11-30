// CRM database sync. GET returns the document + revision + waiting form submissions (?rev=N answers
// {unchanged:true} when nothing moved); PUT saves it if the caller still holds the current revision.
// Admins use the agency CRM; a reseller gets their own separate CRM (workspace). Never anyone else's.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { failure, readJson } from "@/lib/auth/http";
import { workspaceGuard } from "@/lib/workspace-guard";
import { readCrm, readInbox, writeCrm } from "@/lib/crm/store";

const noStore = { "Cache-Control": "no-store" };

export async function GET(request: NextRequest): Promise<Response> {
  await connection();
  const g = workspaceGuard(request);
  if (!g.ok) return g.response;
  const ws = g.ws;
  const crm = readCrm(ws);
  const inbox = readInbox(ws);
  const known = request.nextUrl.searchParams.get("rev");
  if (known !== null && Number(known) === crm.rev && inbox.length === 0) return NextResponse.json({ ok: true, unchanged: true, rev: crm.rev }, { headers: noStore });
  return NextResponse.json({ ok: true, rev: crm.rev, doc: crm.doc, inbox }, { headers: noStore });
}

export async function PUT(request: NextRequest): Promise<Response> {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const g = workspaceGuard(request);
  if (!g.ok) return g.response;
  const baseRev = typeof r.body.baseRev === "number" ? r.body.baseRev : null;
  const ack = Array.isArray(r.body.ackInbox) ? r.body.ackInbox.filter((x): x is string => typeof x === "string").slice(0, 5000) : [];
  const out = writeCrm(r.body.doc, baseRev, ack, Date.now(), g.ws);
  if (out.ok) return NextResponse.json({ ok: true, rev: out.rev, inbox: out.inbox }, { headers: noStore });
  if (out.reason === "conflict") return NextResponse.json({ ok: false, code: "conflict", rev: out.rev, doc: out.doc, inbox: out.inbox }, { status: 409, headers: noStore });
  return failure({ error: out.error, code: "invalid", status: 400 });
}
