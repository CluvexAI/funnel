// One of the reseller's MCP servers: PATCH {enabled} switches it on or off, DELETE removes it (and its key).

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson } from "@/lib/auth/http";
import { MCP_ID, removeMcp, setMcpEnabled } from "@/lib/ai-coding/mcp";
import { ownerRoute } from "@/lib/workspace-guard";

type Ctx = { params: Promise<{ id: string }> };
const missing = () => failure({ error: "Server not found.", code: "not_found", status: 404 });

export const PATCH = ownerRoute(async (request: NextRequest, { params }: Ctx) => {
  await connection();
  const id = (await params).id;
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  if (typeof r.body.enabled !== "boolean") return failure({ error: "Say whether it is on or off.", code: "invalid", status: 400 });
  const server = MCP_ID.test(id) ? setMcpEnabled(id, r.body.enabled) : null;
  return server ? done({ server }) : missing();
}, ["admin", "reseller"]);

export const DELETE = ownerRoute(async (_request: NextRequest, { params }: Ctx) => {
  await connection();
  const id = (await params).id;
  return MCP_ID.test(id) && removeMcp(id) ? done({ ok: true }) : missing();
}, ["admin", "reseller"]);
