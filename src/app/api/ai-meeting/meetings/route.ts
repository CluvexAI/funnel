// AI Meeting meetings: GET lists them, POST schedules one (a meeting link, a persona, a brief).
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson } from "@/lib/auth/http";
import { ownerRoute } from "@/lib/workspace-guard";
import { createMeeting, listMeetings } from "@/lib/ai-meeting/store";

export const GET = ownerRoute(async () => {
  await connection();
  return done({ meetings: listMeetings() });
});

export const POST = ownerRoute(async (request: NextRequest) => {
  await connection();
  const j = await readJson(request);
  if ("blocked" in j) return j.blocked;
  const r = createMeeting(j.body as Parameters<typeof createMeeting>[0]);
  return r.ok ? done({ meeting: r.value }) : failure({ error: r.error, code: "invalid", status: r.status ?? 400 });
});
