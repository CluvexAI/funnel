// AI Meeting: one saved picture of a past live demo run (?run=&n=), for the Summaries tab. Owner only.
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { ownerRoute } from "@/lib/workspace-guard";
import { demoRecordShot } from "@/lib/ai-meeting/store";

export const GET = ownerRoute(async (request: NextRequest, { params }: { params: Promise<{ id: string }> }) => {
  await connection();
  const { id } = await params;
  const q = request.nextUrl.searchParams;
  const b = demoRecordShot(id, Number(q.get("run")), Number(q.get("n")));
  return b ? new Response(new Uint8Array(b), { headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=3600" } }) : new Response(null, { status: 404 });
});
