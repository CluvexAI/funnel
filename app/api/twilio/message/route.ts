// POST /api/twilio/message { channel: "sms" | "whatsapp", to, from?, body, consent: true } — SENDS one real message.
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { message } from "@/lib/twilio/actions";
import { handle } from "@/lib/twilio/http";
import { ownerRoute } from "@/lib/workspace-guard";

async function POST_(request: NextRequest): Promise<Response> {
  await connection();
  return handle(request, (b) => message(b));
}

export const POST = ownerRoute(POST_);
