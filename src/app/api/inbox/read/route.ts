// POST /api/inbox/read { leadId }: marks a conversation as read.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson } from "@/lib/auth/http";
import { markRead } from "@/lib/inbox/service";
import { ownerRoute } from "@/lib/workspace-guard";

async function POST_(request: NextRequest): Promise<Response> {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const out = markRead(r.body.leadId);
  return out.ok ? done({}) : failure(out);
}

export const POST = ownerRoute(POST_);
