// GET /api/twilio/overview — is Twilio connected, the account balance and the numbers you own.
import { NextResponse, connection } from "next/server";
import { overview } from "@/lib/twilio/actions";
import { ownerRoute } from "@/lib/workspace-guard";

async function GET_(): Promise<Response> {
  await connection();
  return NextResponse.json({ ok: true, ...(await overview()) });
}

export const GET = ownerRoute(GET_);
