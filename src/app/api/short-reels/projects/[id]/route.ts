// GET /api/short-reels/projects/[id] - the project with its stepper state. DELETE - remove it with its transcript, reels, covers and the uploaded video.
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done } from "@/lib/auth/http";
import { removeUpload } from "@/lib/uploads/storage";
import { ownerRoute } from "@/lib/workspace-guard";
import { notFound, publicProject } from "@/lib/short-reels/http";
import { reelCounts } from "@/lib/short-reels/schedule";
import { deleteProject, getProject, getTranscript } from "@/lib/short-reels/store";

type Ctx = { params: Promise<{ id: string }> };

export const GET = ownerRoute(async (_request: NextRequest, ctx: Ctx) => {
  await connection();
  const { id } = await ctx.params;
  const p = getProject(id);
  if (!p) return notFound();
  const t = getTranscript(id);
  return done({ ok: true, project: publicProject(p), counts: reelCounts(id), transcript: t ? { provider: t.provider, estimated: t.estimated, words: t.words.length, quality: t.quality } : null });
});

export const DELETE = ownerRoute(async (_request: NextRequest, ctx: Ctx) => {
  await connection();
  const { id } = await ctx.params;
  const p = getProject(id);
  if (!p) return notFound();
  if (p.status === "running") return Response.json({ ok: false, error: "The agent is running. Wait for it to finish.", code: "conflict" }, { status: 409 });
  const files = deleteProject(id) ?? [];
  await Promise.all(files.map((f) => removeUpload(f).catch(() => undefined)));
  return done({ ok: true });
});
