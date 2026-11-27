// DELETE /api/social/[brand]/invites/[id] - revoke an invite link (it stops working at once).
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done } from "@/lib/auth/http";
import { revokeInvite } from "@/lib/social/store-content";
import { respond } from "@/lib/social/http";
import { ownerRoute } from "@/lib/workspace-guard";

export const DELETE = ownerRoute(async (_request: NextRequest, ctx: { params: Promise<{ brand: string; id: string }> }) => {
  await connection();
  const { brand, id } = await ctx.params;
  const out = revokeInvite(brand, id);
  return out.ok ? done({ ok: true }) : respond(out, "invite");
});
