// POST /api/twilio/numbers/buy { phoneNumber, confirm: true, makeDefault? } — BUYS a number (a monthly charge on the Twilio account).
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { buy } from "@/lib/twilio/actions";
import { handle } from "@/lib/twilio/http";
import { ownerRoute } from "@/lib/workspace-guard";

async function POST_(request: NextRequest): Promise<Response> {
  await connection();
  return handle(request, (b) => buy(b));
}

export const POST = ownerRoute(POST_);
