// DELETE /api/social/[brand]/categories/[id] - remove a category. Its posts stay, outside the queue.
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done } from "@/lib/auth/http";
import { ownerRoute } from "@/lib/workspace-guard";
import { respond } from "@/lib/social/http";
import { deleteCategory } from "@/lib/social/store-more";

export const DELETE = ownerRoute(async (_request: NextRequest, ctx: { params: Promise<{ brand: string; id: string }> }) => {
  await connection();
  const { brand, id } = await ctx.params;
  const out = deleteCategory(brand, id);
  return out.ok ? done({ ok: true }) : respond(out, "category");
});
