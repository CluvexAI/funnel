// One text file of a project. GET ?path=... reads it; PUT {path, content, expected} saves it (expected = what the editor
// opened, so a newer change is never overwritten; null content deletes the file). The runner keeps every path inside the
// project and refuses .env and .git.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson } from "@/lib/auth/http";
import { callRunner } from "@/lib/ai-coding/runner";
import { projectAccess, runnerFailure, upstreamFailure } from "@/lib/ai-coding/route-support";
import { ownerRoute } from "@/lib/workspace-guard";

type Ctx = { params: Promise<{ id: string }> };
const MAX_PATH = 300;
const validPath = (p: unknown): p is string => typeof p === "string" && p.length > 0 && p.length <= MAX_PATH && !p.includes("\0");

export const GET = ownerRoute(async (request: NextRequest, { params }: Ctx) => {
  await connection();
  const a = await projectAccess(request, params);
  if (!a.ok) return a.response;
  const path = request.nextUrl.searchParams.get("path");
  if (!validPath(path)) return failure({ error: "Choose a file.", code: "invalid", status: 400 });
  try {
    // encoding=base64 reads any file's exact bytes (images, fonts), up to 5 MB
    const bytes = request.nextUrl.searchParams.get("encoding") === "base64";
    const res = await callRunner(a.ctx, `/file?path=${encodeURIComponent(path)}${bytes ? "&encoding=base64" : ""}`, { timeoutMs: 30_000, signal: request.signal });
    if (!res.ok) return upstreamFailure(res);
    const body = (await res.json()) as { content?: unknown; size?: unknown };
    return done({ content: typeof body.content === "string" ? body.content : "", ...(bytes ? { encoding: "base64", size: Number(body.size) || 0 } : {}) });
  } catch (error) {
    return runnerFailure(error);
  }
}, ["admin", "reseller"]);

export const PUT = ownerRoute(async (request: NextRequest, { params }: Ctx) => {
  await connection();
  const a = await projectAccess(request, params);
  if (!a.ok) return a.response;
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const { path, content, expected } = r.body;
  if (!validPath(path)) return failure({ error: "Choose a file.", code: "invalid", status: 400 });
  if (content !== null && typeof content !== "string") return failure({ error: "The file text is missing.", code: "invalid", status: 400 });
  if (expected !== null && expected !== undefined && typeof expected !== "string") return failure({ error: "Reopen the file and try again.", code: "invalid", status: 400 });
  try {
    const res = await callRunner(a.ctx, "/file", { method: "PUT", body: { path, content, expected: expected ?? null }, timeoutMs: 15_000, signal: request.signal });
    if (!res.ok) return upstreamFailure(res);
    return done({});
  } catch (error) {
    return runnerFailure(error);
  }
}, ["admin", "reseller"]);
