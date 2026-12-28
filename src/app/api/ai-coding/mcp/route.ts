// The reseller's own MCP servers for the AI Coding Agent: GET lists them (never the keys), POST {name, url, headerName?, secret?} adds one.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson } from "@/lib/auth/http";
import { addMcp, listMcp, resolvedProblem, validateMcp } from "@/lib/ai-coding/mcp";
import { getPolicy } from "@/lib/ruflo/policy";
import { ownerRoute } from "@/lib/workspace-guard";

const off = () => failure({ error: "Your own MCP servers are not switched on. Ask your admin.", code: "disabled", status: 403 });

export const GET = ownerRoute(async () => {
  await connection();
  return done({ enabled: getPolicy().userMcp, servers: listMcp() });
}, ["admin", "reseller"]);

export const POST = ownerRoute(async (request: NextRequest) => {
  await connection();
  if (!getPolicy().userMcp) return off();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const v = validateMcp(r.body);
  const problem = v.ok ? await resolvedProblem(new URL(v.url).hostname) : null;
  if (problem) return failure({ error: problem, code: "invalid", status: 400 });
  const c = addMcp(r.body);
  return c.ok ? done({ server: c.server }, { status: 201 }) : failure({ error: c.error, code: c.code, status: c.code === "invalid" ? 400 : 409 });
}, ["admin", "reseller"]);
