import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson } from "@/lib/auth/http";
import { cleanDraft } from "@/lib/seo-geo/content/clean";
import { deleteContent, getContent, updateContent } from "@/lib/seo-geo/content/store";
import { ownerRoute } from "@/lib/workspace-guard";

type Ctx = { params: Promise<{ id: string }> };
const missing = () => failure({ error: "Content not found.", code: "not_found", status: 404 });

export const GET = ownerRoute(async (_request: NextRequest, { params }: Ctx) => {
  await connection();
  const c = getContent((await params).id);
  return c ? done({ item: c }) : missing();
}, ["admin", "reseller"]);

// {draft}: saves the owner's edits (the draft is rebuilt from known parts: plain text, clamped lengths)
export const PUT = ownerRoute(async (request: NextRequest, { params }: Ctx) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const draft = cleanDraft(r.body.draft);
  if (!draft) return failure({ error: "That is not a page: it needs a main heading and at least one section.", code: "invalid", status: 400 });
  const c = updateContent((await params).id, { draft });
  return c ? done({ item: c }) : missing();
}, ["admin", "reseller"]);

export const DELETE = ownerRoute(async (_request: NextRequest, { params }: Ctx) => {
  await connection();
  return deleteContent((await params).id) ? done({}) : missing();
}, ["admin", "reseller"]);
