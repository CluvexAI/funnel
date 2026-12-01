// GET /api/inbox: the emails this workspace has sent from the Inbox and which conversations are read. Signed-in owner only.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done } from "@/lib/auth/http";
import { inboxView } from "@/lib/inbox/service";
import { ownerRoute } from "@/lib/workspace-guard";

async function GET_(_request: NextRequest): Promise<Response> {
  await connection();
  return done(inboxView());
}

export const GET = ownerRoute(GET_);
