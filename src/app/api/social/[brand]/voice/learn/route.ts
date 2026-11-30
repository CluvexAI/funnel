// POST /api/social/[brand]/voice/learn { posts?: string[] } - measures the voice from example posts (or, with none, the brand's own published posts) and SUGGESTS a card.
// Nothing is saved: the person edits it and saves it on the voice card.
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson } from "@/lib/auth/http";
import { ownerRoute } from "@/lib/workspace-guard";
import { unknownBrandAi } from "@/lib/social-ai/http";
import { learnVoiceFromPosts } from "@/lib/social-ai/rules";
import { readDb } from "@/lib/social/store";

export const POST = ownerRoute(async (request: NextRequest, ctx: { params: Promise<{ brand: string }> }) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const brand = (await ctx.params).brand;
  const missing = unknownBrandAi(brand);
  if (missing) return missing;
  const typed = (Array.isArray(r.body.posts) ? r.body.posts : []).filter((x): x is string => typeof x === "string").slice(0, 50);
  const own = readDb().posts.filter((p) => p.brandId === brand && p.status === "published").sort((a, b) => (b.publishedAt ?? 0) - (a.publishedAt ?? 0)).slice(0, 30).map((p) => p.caption);
  const posts = typed.length ? typed : own;
  if (posts.filter((p) => p.trim().length >= 20).length < 1) return failure({ error: "Paste at least one example post (a sentence or more) to learn the voice from.", code: "invalid", status: 400 });
  return done({ ok: true, suggestion: learnVoiceFromPosts(posts), from: typed.length ? "your examples" : "your published posts", count: posts.length });
});
