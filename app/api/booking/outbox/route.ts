// GET /api/booking/outbox — the notification emails that were rendered (newest first).
import { NextResponse, connection } from "next/server";
import { listOutbox } from "@/lib/booking/store";
import { ownerRoute } from "@/lib/workspace-guard";

async function GET_(): Promise<Response> {
  await connection();
  return NextResponse.json({ ok: true, outbox: listOutbox(100) });
}

export const GET = ownerRoute(GET_);
