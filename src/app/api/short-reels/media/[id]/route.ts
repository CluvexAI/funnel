// DELETE /api/short-reels/media/[id] - remove a video from the Media library and from the disk. A video a project still uses is kept: delete that project first.
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure } from "@/lib/auth/http";
import { removeUpload } from "@/lib/uploads/storage";
import { ownerRoute } from "@/lib/workspace-guard";
import { deleteMedia, getMedia, mediaUsedBy } from "@/lib/short-reels/store";
import { cancelUpload } from "@/lib/short-reels/upload";

export const DELETE = ownerRoute(async (_request: NextRequest, ctx: { params: Promise<{ id: string }> }) => {
  await connection();
  const { id } = await ctx.params;
  if (!getMedia(id)) return failure({ error: "That video is not in Media.", code: "not_found", status: 404 });
  const users = mediaUsedBy(id);
  if (users.length) return failure({ error: `This video is used by ${users.length === 1 ? "the project" : "the projects"} ${users.map((u) => `"${u.name}"`).join(", ")}. Delete ${users.length === 1 ? "it" : "them"} first.`, code: "conflict", status: 409 });
  const m = getMedia(id);
  if (m?.status === "downloading" && m.uploadId) await cancelUpload(m.uploadId); // stops the download
  const file = deleteMedia(id);
  if (file) await removeUpload(file).catch(() => undefined);
  return done({ ok: true });
});
