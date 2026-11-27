// POST /api/social/[brand]/candidates/[id]/send - put the draft in the Approval queue as a post waiting for approval. A draft that breaks a rule cannot be sent. Nothing is published from here.
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure } from "@/lib/auth/http";
import { ownerRoute } from "@/lib/workspace-guard";
import { sendToApproval } from "@/lib/social-ai/employee";

export const POST = ownerRoute(async (_request: NextRequest, ctx: { params: Promise<{ brand: string; id: string }> }) => {
  await connection();
  const { brand, id } = await ctx.params;
  const out = sendToApproval(brand, id);
  return out.ok ? done({ ok: true, ...out.value }) : failure({ error: out.error, code: out.status === 404 ? "not_found" : out.status === 409 ? "conflict" : "invalid", status: out.status });
});
