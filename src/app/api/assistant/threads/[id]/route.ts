// Cluvex AI Assistant: one saved chat. GET opens it, PATCH {title} renames it, DELETE removes it with its messages.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson } from "@/lib/auth/http";
import { deleteThread, getThread, renameThread } from "@/lib/assistant/store";
import { whoOf } from "@/lib/assistant/who";
import { ownerRoute } from "@/lib/workspace-guard";

type Ctx = { params: Promise<{ id: string }> };
const notFound = () => failure({ error: "That chat was not found.", code: "not_found", status: 404 });

export const GET = ownerRoute(async (request: NextRequest, ctx: Ctx) => {
  await connection();
  const who = whoOf(request);
  if (!who.ok) return failure({ error: who.error, code: "forbidden", status: who.status });
  const found = getThread((await ctx.params).id, who.user);
  return found ? done({ thread: { id: found.thread.id, title: found.thread.title, language: found.thread.language }, messages: found.messages }) : notFound();
}, ["admin", "reseller"]);

export const PATCH = ownerRoute(async (request: NextRequest, ctx: Ctx) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const who = whoOf(request);
  if (!who.ok) return failure({ error: who.error, code: "forbidden", status: who.status });
  const title = typeof (r.body as { title?: unknown })?.title === "string" ? (r.body as { title: string }).title : "";
  if (!title.trim()) return failure({ error: "Enter a name for the chat.", code: "invalid", status: 400 });
  return renameThread((await ctx.params).id, who.user, title) ? done({}) : notFound();
}, ["admin", "reseller"]);

export const DELETE = ownerRoute(async (request: NextRequest, ctx: Ctx) => {
  await connection();
  const who = whoOf(request);
  if (!who.ok) return failure({ error: who.error, code: "forbidden", status: who.status });
  return deleteThread((await ctx.params).id, who.user) ? done({}) : notFound();
}, ["admin", "reseller"]);
