// GET one post. PATCH - edit it ({ caption, link, mediaUrls, type, accountIds, scheduledAt }) or act on it with { action }:
// "schedule" ({ scheduledAt }), "cancel", "publish-now", "duplicate", "approve", "reject" ({ note }), "queue" ({ categoryId }: next free slot of a category). DELETE - remove it.
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson } from "@/lib/auth/http";
import { cancelPost, deletePost, duplicatePost, getPost, schedulePost, updatePost } from "@/lib/social/store";
import { publishPostNow } from "@/lib/social/publish";
import { approvePost, rejectPost } from "@/lib/social/store-content";
import { queuePost } from "@/lib/social/store-more";
import { respond } from "@/lib/social/http";
import { ownerRoute } from "@/lib/workspace-guard";

type Ctx = { params: Promise<{ brand: string; id: string }> };

export const GET = ownerRoute(async (_request: NextRequest, ctx: Ctx) => {
  await connection();
  const { brand, id } = await ctx.params;
  const post = getPost(brand, id);
  return post ? done({ ok: true, post }) : failure({ error: "Post not found.", code: "not_found", status: 404 });
});

export const PATCH = ownerRoute(async (request: NextRequest, ctx: Ctx) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const { brand, id } = await ctx.params;
  switch (r.body.action) {
    case undefined: return respond(updatePost(brand, id, r.body), "post");
    case "schedule": return respond(schedulePost(brand, id, r.body.scheduledAt), "post");
    case "cancel": return respond(cancelPost(brand, id), "post");
    case "publish-now": return respond(await publishPostNow(brand, id), "post");
    case "duplicate": return respond(duplicatePost(brand, id), "post");
    case "approve": return respond(approvePost(brand, id), "post");
    case "queue": return respond(queuePost(brand, id, String(r.body.categoryId ?? "")), "post");
    case "reject": return respond(rejectPost(brand, id, r.body.note), "post");
    default: return failure({ error: "Unknown action.", code: "invalid", status: 400 });
  }
});

export const DELETE = ownerRoute(async (_request: NextRequest, ctx: Ctx) => {
  await connection();
  const { brand, id } = await ctx.params;
  const out = deletePost(brand, id);
  return out.ok ? done({ ok: true }) : respond(out, "post");
});
