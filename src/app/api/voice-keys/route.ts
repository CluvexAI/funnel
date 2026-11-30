// GET /api/voice-keys — every provider's connection status. Secrets are never returned, only a ••••last4 hint.
import { NextResponse, connection } from "next/server";
import { listTrunks } from "@/lib/voice-keys/sip-store";
import { listStatuses } from "@/lib/voice-keys/store";
import { ownerRoute } from "@/lib/workspace-guard";

async function GET_(): Promise<Response> {
  await connection();
  const statuses = listStatuses();
  // SIP trunks have their own page and store: that provider is "connected" once at least one trunk is saved.
  const trunks = listTrunks();
  statuses["sip-trunk"] = { id: "sip-trunk", connected: trunks.length > 0, trunks: trunks.length, savedAt: trunks[0]?.updatedAt ?? 0, fields: {}, lastTest: null };
  return NextResponse.json({ ok: true, statuses });
}

export const GET = ownerRoute(GET_);
