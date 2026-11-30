// POST /api/twilio/numbers/release { sid, confirm: true } — RELEASES a number you own. It can't be undone.
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { release } from "@/lib/twilio/actions";
import { handle } from "@/lib/twilio/http";
import { ownerRoute } from "@/lib/workspace-guard";

async function POST_(request: NextRequest): Promise<Response> {
  await connection();
  return handle(request, (b) => release(b));
}

export const POST = ownerRoute(POST_);
