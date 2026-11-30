// PUT/DELETE /api/voice-keys/sip-trunks/:id — edit or remove a SIP trunk. A blank password on PUT keeps the saved one.
import { NextResponse, connection } from "next/server";
import type { NextRequest } from "next/server";
import { deleteTrunk, saveTrunk } from "@/lib/voice-keys/sip-store";
import { ownerRoute } from "@/lib/workspace-guard";

type Ctx = { params: Promise<{ id: string }> };

async function PUT_(request: NextRequest, { params }: Ctx): Promise<Response> {
  await connection();
  const { id } = await params;
  let body: unknown = {};
  try { body = await request.json(); } catch { /* empty */ }
  const r = saveTrunk(body, id);
  return r.ok ? NextResponse.json({ ok: true, trunk: r.trunk }) : NextResponse.json({ ok: false, error: r.error }, { status: r.status });
}

async function DELETE_(_r: NextRequest, { params }: Ctx): Promise<Response> {
  await connection();
  const { id } = await params;
  return deleteTrunk(id) ? NextResponse.json({ ok: true }) : NextResponse.json({ ok: false, error: "SIP trunk not found." }, { status: 404 });
}

export const PUT = ownerRoute(PUT_);
export const DELETE = ownerRoute(DELETE_);
