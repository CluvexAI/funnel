// POST /api/twilio/call { to, from, message, language?, consent: true } — PLACES a real call that reads the message aloud.
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { call } from "@/lib/twilio/actions";
import { handle } from "@/lib/twilio/http";
import { ownerRoute } from "@/lib/workspace-guard";

async function POST_(request: NextRequest): Promise<Response> {
  await connection();
  return handle(request, (b) => call(b));
}

export const POST = ownerRoute(POST_);
