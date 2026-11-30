// GET /api/thumbnails/youtube/videos?accountId=...: the connected channels, and (with an accountId) that channel's recent videos to pick from.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure } from "@/lib/auth/http";
import { ownerRoute } from "@/lib/workspace-guard";
import { listChannels, tokenFor } from "@/lib/thumbnails/youtube-access";
import { listVideos, YouTubeError } from "@/lib/thumbnails/youtube";

export const GET = ownerRoute(async (request: NextRequest) => {
  await connection();
  const channels = listChannels();
  const accountId = request.nextUrl.searchParams.get("accountId");
  if (!accountId) return done({ channels, videos: [] });
  if (!channels.some((c) => c.id === accountId)) return failure({ error: "That YouTube channel is not connected.", code: "not_found", status: 404 });
  try {
    return done({ channels, videos: await listVideos(await tokenFor(accountId)) });
  } catch (e) {
    const err = e instanceof YouTubeError ? e : new YouTubeError("Could not read the channel's videos.", "failed");
    return failure({ error: err.message, code: err.kind, status: err.status === 401 ? 401 : 502 });
  }
}, ["admin", "reseller"]);
