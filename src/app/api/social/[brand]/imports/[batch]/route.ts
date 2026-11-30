// DELETE /api/social/[brand]/imports/[batch] - undo an import: removes its posts that have not gone out yet.
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { undoImport } from "@/lib/social/store-content";
import { respond } from "@/lib/social/http";
import { ownerRoute } from "@/lib/workspace-guard";

export const DELETE = ownerRoute(async (_request: NextRequest, ctx: { params: Promise<{ brand: string; batch: string }> }) => {
  await connection();
  const { brand, batch } = await ctx.params;
  return respond(undoImport(brand, batch), "result");
});
