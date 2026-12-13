// AI Meeting live demos the agent gives by running an app in its own browser. GET lists them; POST saves one (with an id it replaces that demo, without it makes a new one).
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson } from "@/lib/auth/http";
import { ownerRoute } from "@/lib/workspace-guard";
import { listDemos, saveDemo } from "@/lib/ai-meeting/store";

export const GET = ownerRoute(async () => {
  await connection();
  return done({ demos: listDemos() });
});

export const POST = ownerRoute(async (request: NextRequest) => {
  await connection();
  const j = await readJson(request);
  if ("blocked" in j) return j.blocked;
  const r = saveDemo(j.body as Parameters<typeof saveDemo>[0]);
  return r.ok ? done({ demo: r.value }) : failure({ error: r.error, code: "invalid", status: r.status ?? 400 });
});
