// POST /api/social/[brand]/imports { csv, accountIds, commit? } - bulk upload (basic format: date, text, link, media).
// Without commit it only checks the file and answers every row with its problem (nothing is saved). With commit: true it schedules the good rows as one batch.
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, readJson } from "@/lib/auth/http";
import { commitImport, previewImport } from "@/lib/social/store-content";
import { respond } from "@/lib/social/http";
import { ownerRoute } from "@/lib/workspace-guard";

export const POST = ownerRoute(async (request: NextRequest, ctx: { params: Promise<{ brand: string }> }) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const brand = (await ctx.params).brand;
  const csv = typeof r.body.csv === "string" ? r.body.csv : "";
  const ids = Array.isArray(r.body.accountIds) ? r.body.accountIds.filter((x): x is string => typeof x === "string") : [];
  if (r.body.commit === true) return respond(commitImport(brand, csv, ids), "result");
  const out = previewImport(brand, csv, ids);
  return out.ok ? done({ ok: true, ...out.value }) : respond(out, "result");
});
