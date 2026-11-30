// GET/POST /api/voice-keys/sip-trunks — SIP trunks (AI Voice Agent → API Keys → SIP Trunk). The password is write-only.
import { NextResponse, connection } from "next/server";
import type { NextRequest } from "next/server";
import { listTrunks, saveTrunk } from "@/lib/voice-keys/sip-store";
import { ownerRoute } from "@/lib/workspace-guard";

async function GET_(): Promise<Response> {
  await connection();
  return NextResponse.json({ ok: true, trunks: listTrunks() });
}

async function POST_(request: NextRequest): Promise<Response> {
  await connection();
  let body: unknown = {};
  try { body = await request.json(); } catch { /* empty */ }
  const r = saveTrunk(body);
  return r.ok ? NextResponse.json({ ok: true, trunk: r.trunk }, { status: 201 }) : NextResponse.json({ ok: false, error: r.error }, { status: r.status });
}

export const GET = ownerRoute(GET_);
export const POST = ownerRoute(POST_);
