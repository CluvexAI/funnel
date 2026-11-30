// GET /api/short-reels/media - the Media library: every video uploaded or downloaded (newest first, a download in progress included), which projects use each, the user's Media quota (at least 100 GB) and the server's disk.
import { connection } from "next/server";
import { done } from "@/lib/auth/http";
import { ownerRoute } from "@/lib/workspace-guard";
import { mediaQuotaBytes } from "@/lib/short-reels/shared";
import { listMedia, mediaUsedBy } from "@/lib/short-reels/store";
import { diskInfo } from "@/lib/short-reels/disk";
import { downloadAlive, uploadStatus } from "@/lib/short-reels/upload";

export const GET = ownerRoute(async () => {
  await connection();
  const items = listMedia(downloadAlive);
  const disk = await diskInfo().catch(() => ({ freeBytes: 0, totalBytes: 0 }));
  const live = (uploadId: string) => { const s = uploadId ? uploadStatus(uploadId) : null; return s && s.ok ? { received: s.value.received, total: s.value.total, phase: s.value.phase } : { received: 0, total: 0, phase: "" }; };
  const ready = items.filter((m) => m.status === "ready");
  return done({
    ok: true,
    items: items.map((m) => ({ id: m.id, name: m.name, url: m.file ? `/api/uploads/${m.file}` : "", sizeBytes: m.sizeBytes, durationSec: m.durationSec, width: m.width, height: m.height, hasAudio: m.hasAudio, source: m.source, link: m.link, status: m.status, error: m.error, createdAt: m.createdAt, usedBy: mediaUsedBy(m.id), progress: m.status === "downloading" ? live(m.uploadId) : null })),
    stats: { count: ready.length, usedBytes: ready.reduce((s, m) => s + m.sizeBytes, 0), quotaBytes: mediaQuotaBytes(), freeBytes: disk.freeBytes, diskBytes: disk.totalBytes },
  }, { headers: { "Cache-Control": "no-store" } });
});
