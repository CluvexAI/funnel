// POST /api/thumbnails/[id]/publish {variantId, videoId, accountId}: sets the variant as the thumbnail of one video on the user's connected YouTube channel.
// Only on an explicit click (it costs YouTube quota). Needs a verified channel: YouTube refuses custom thumbnails otherwise, and we say so in plain words.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson, str } from "@/lib/auth/http";
import { ownerRoute } from "@/lib/workspace-guard";
import { renderBytes } from "@/lib/thumbnails/render";
import { getProject, markPublished } from "@/lib/thumbnails/store";
import { isVideoId, isYouTubeShape, setThumbnail, YouTubeError } from "@/lib/thumbnails/youtube";
import { listChannels, tokenFor } from "@/lib/thumbnails/youtube-access";

type Ctx = { params: Promise<{ id: string }> };
export const maxDuration = 90;

export const POST = ownerRoute(async (request: NextRequest, { params }: Ctx) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const { id } = await params;
  const p = getProject(id);
  const v = p?.variants.find((x) => x.id === str(r.body.variantId));
  if (!p || !v) return failure({ error: "That thumbnail was not found.", code: "not_found", status: 404 });
  if (!isYouTubeShape(v.spec)) return failure({ error: "YouTube thumbnails are 16:9. Change this design to 16:9 in the editor (Aspect ratio), then try again.", code: "aspect", status: 400 });
  const videoId = str(r.body.videoId).trim();
  if (!isVideoId(videoId)) return failure({ error: "Pick a video from your channel.", code: "invalid", status: 400 });
  const accountId = str(r.body.accountId);
  if (!listChannels().some((c) => c.id === accountId)) return failure({ error: "Connect your YouTube channel in Social Media first.", code: "no_channel", status: 400 });
  try {
    const token = await tokenFor(accountId);
    const img = await renderBytes(v.spec, "jpg");
    await setThumbnail({ token, videoId, bytes: new Uint8Array(img.bytes), contentType: "image/jpeg" });
    markPublished(id, v.id, videoId);
    return done({ videoId, variantId: v.id });
  } catch (e) {
    if (e instanceof YouTubeError) return failure({ error: e.message, code: e.kind, status: e.kind === "reconnect" ? 401 : e.kind === "not_found" ? 404 : 502 });
    return failure({ error: "The thumbnail could not be sent to YouTube. Try again.", code: "failed", status: 502 });
  }
}, ["admin", "reseller"]);
