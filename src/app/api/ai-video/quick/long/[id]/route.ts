// GET: moves the video forward (asks for the next scene clips, collects finished ones, joins when all are made) and answers with it.
// PATCH {style?, scenes?: [{id, prompt}]}: edits a draft. POST {action: "start" | "cancel"}. DELETE: removes it (not while it is running or being joined).

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson } from "@/lib/auth/http";
import { advanceLong, cancelLong, editDraft, startLong, type Made } from "@/lib/ai-video/quick/long-run";
import { getLong, publicLong, removeLong } from "@/lib/ai-video/quick/long-store";
import { ownerRoute } from "@/lib/workspace-guard";
import { currentWorkspace } from "@/lib/workspace-context";

type Ctx = { params: Promise<{ id: string }> };
const NO_STORE = { headers: { "Cache-Control": "no-store" } };
const missing = () => failure({ error: "That video was not found.", code: "not_found", status: 404 });
const answer = (m: Made) => (m.ok ? done({ project: publicLong(m.project) }, NO_STORE) : failure({ error: m.error, code: m.code, status: m.status }));

export const GET = ownerRoute(async (_request: NextRequest, { params }: Ctx) => {
  await connection();
  const { id } = await params;
  if (!getLong(id)) return missing();
  const p = await advanceLong(currentWorkspace(), id);
  return p ? done({ project: publicLong(p) }, NO_STORE) : missing();
}, ["admin", "reseller"]);

export const PATCH = ownerRoute(async (request: NextRequest, { params }: Ctx) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  return answer(editDraft((await params).id, r.body));
}, ["admin", "reseller"]);

export const POST = ownerRoute(async (request: NextRequest, { params }: Ctx) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const { id } = await params;
  if (r.body.action === "start") return answer(startLong(currentWorkspace(), id));
  if (r.body.action === "cancel") return answer(cancelLong(id));
  return failure({ error: "Choose start or cancel.", code: "invalid", status: 400 });
}, ["admin", "reseller"]);

export const DELETE = ownerRoute(async (_request: NextRequest, { params }: Ctx) => {
  await connection();
  const { id } = await params;
  const p = getLong(id);
  if (!p) return missing();
  if (p.status === "running" || p.status === "joining") return failure({ error: "Cancel it first, or wait until it has finished.", code: "running", status: 409 });
  removeLong(id);
  return done({});
}, ["admin", "reseller"]);
