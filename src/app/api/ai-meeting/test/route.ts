// Test room: what would this persona say to a line? Nothing is posted to any meeting.
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson, str } from "@/lib/auth/http";
import { previewReply } from "@/lib/ai-meeting/store";
import { ownerRoute } from "@/lib/workspace-guard";

export const POST = ownerRoute(async (request: NextRequest) => {
  await connection();
  const j = await readJson(request);
  if ("blocked" in j) return j.blocked;
  const r = await previewReply(str(j.body.personaId), str(j.body.text));
  return r.ok ? done({ result: r.value }) : failure({ error: r.error, code: "invalid", status: r.status ?? 400 });
});
