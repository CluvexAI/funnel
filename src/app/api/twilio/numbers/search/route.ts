// POST /api/twilio/numbers/search { country, type, areaCode?, contains? } — numbers available to buy, with the monthly price.
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { search } from "@/lib/twilio/actions";
import { handle } from "@/lib/twilio/http";
import { ownerRoute } from "@/lib/workspace-guard";

async function POST_(request: NextRequest): Promise<Response> {
  await connection();
  return handle(request, (b) => search(b));
}

export const POST = ownerRoute(POST_);
