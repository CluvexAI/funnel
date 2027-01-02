// Totals and people of one reactivation in the signed-in owner's workspace.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure } from "@/lib/auth/http";
import { detail } from "@/lib/reactivation/people";
import { ownerRoute } from "@/lib/workspace-guard";

type Ctx = { params: Promise<{ id: string }> };

export const GET = ownerRoute(async (_request: NextRequest, ctx: Ctx) => {
  await connection();
  const out = detail((await ctx.params).id);
  return out ? done({ ...out }) : failure({ error: "Reactivation not found.", code: "missing", status: 404 });
}, ["admin", "reseller"]);
