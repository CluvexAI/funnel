// GET /api/twilio/activity — what was bought, called and sent (newest first).
import { NextResponse, connection } from "next/server";
import { listActivity } from "@/lib/twilio/activity";
import { ownerRoute } from "@/lib/workspace-guard";

async function GET_(): Promise<Response> {
  await connection();
  return NextResponse.json({ ok: true, activity: listActivity(100) });
}

export const GET = ownerRoute(GET_);
