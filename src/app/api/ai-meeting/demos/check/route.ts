// AI Meeting live demos: "Try opening it". Opens the start page in the demo browser for a moment and returns what it saw (a small picture) or why it would not open.
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson } from "@/lib/auth/http";
import { ownerRoute } from "@/lib/workspace-guard";
import { checkDemoStart } from "@/lib/ai-meeting/store";

export const POST = ownerRoute(async (request: NextRequest) => {
  await connection();
  const j = await readJson(request);
  if ("blocked" in j) return j.blocked;
  const r = await checkDemoStart((j.body as { startUrl?: unknown }).startUrl);
  return r.ok ? done({ check: r.value }) : failure({ error: r.error, code: "demo_open", status: r.status ?? 400 });
});
