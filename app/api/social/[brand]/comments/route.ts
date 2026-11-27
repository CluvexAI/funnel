// GET /api/social/[brand]/comments?platform&account&unread&replied&from&to&q&page - the comments inbox, newest first, with the unread count.
// POST { accountId, text, author?, postId? } - add a comment by hand on a TEST account (real connections will sync their own).
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, readJson } from "@/lib/auth/http";
import { ownerRoute } from "@/lib/workspace-guard";
import { respond, unknownBrand } from "@/lib/social/http";
import { addComment, listComments } from "@/lib/social/store-more";
import type { CommentFilters } from "@/lib/social/more";
import { isPlatform } from "@/lib/social/shared";

type Ctx = { params: Promise<{ brand: string }> };
const time = (v: string | null): number | undefined => { if (!v) return undefined; const t = /^\d+$/.test(v) ? Number(v) : Date.parse(v); return Number.isFinite(t) ? t : undefined; };

export const GET = ownerRoute(async (request: NextRequest, ctx: Ctx) => {
  await connection();
  const brand = (await ctx.params).brand;
  const sp = request.nextUrl.searchParams;
  const platform = sp.get("platform") ?? "";
  const f: CommentFilters = {
    platform: isPlatform(platform) ? platform : undefined, accountId: sp.get("account") || undefined, unread: sp.get("unread") === "1" || undefined,
    replied: sp.get("replied") === "1" ? true : sp.get("replied") === "0" ? false : undefined, from: time(sp.get("from")), to: time(sp.get("to")), q: (sp.get("q") ?? "").slice(0, 200),
  };
  return unknownBrand(brand) ?? done({ ok: true, ...listComments(brand, f, Number(sp.get("page")) || 1) });
});

export const POST = ownerRoute(async (request: NextRequest, ctx: Ctx) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  return respond(addComment((await ctx.params).brand, String(r.body.accountId ?? ""), r.body, typeof r.body.postId === "string" ? r.body.postId : undefined), "comment");
});
