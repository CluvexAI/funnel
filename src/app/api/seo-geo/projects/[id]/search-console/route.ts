// Google Search Console for one project. GET: whether Google is connected and allows Search Console, the linked property and the saved readings (no tokens, ever).
// POST {days?}: reads the real clicks, impressions and positions from Google with the signed-in user's own Google grant, saves the reading on the project and adds
// the best queries to its ranking log. Throttled. Needs the Search Console read permission on the Google connection; without it the answer says what to do.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson } from "@/lib/auth/http";
import { freshAccessToken, storedRecord } from "@/lib/google/access";
import { isRealOAuth } from "@/lib/google/config";
import { GscError, hasGscScope, syncSearchConsole } from "@/lib/seo-geo/gsc";
import { getProject, rankRows } from "@/lib/seo-geo/projects";
import { ownerRoute } from "@/lib/workspace-guard";

type Ctx = { params: Promise<{ id: string }> };
const recent: number[] = [];
const MAX_PER_MINUTE = 4;

export const GET = ownerRoute(async (_request: Request, { params }: Ctx) => {
  await connection();
  const p = getProject((await params).id);
  if (!p) return failure({ error: "That project was not found.", code: "not_found", status: 404 });
  const configured = isRealOAuth();
  const record = configured ? await storedRecord() : null;
  return done({ configured, connected: !!record, allowed: !!record && hasGscScope(record.scopes), siteUrl: p.gsc?.siteUrl ?? "", snaps: p.gsc?.snaps ?? [] });
}, ["admin", "reseller"]);

export const POST = ownerRoute(async (request: NextRequest, { params }: Ctx) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const id = (await params).id;
  if (!getProject(id)) return failure({ error: "That project was not found.", code: "not_found", status: 404 });
  if (!isRealOAuth()) return failure({ error: "Google is not set up on this server yet (GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET).", code: "not_configured", status: 422 });
  const record = await storedRecord();
  if (!record) return failure({ error: "Sign in with Google first.", code: "disconnected", status: 401 });
  if (!hasGscScope(record.scopes)) return failure({ error: "The Google connection does not include Search Console yet. Reconnect Google and tick Search Console when Google asks.", code: "scope", status: 403 });
  const token = await freshAccessToken(record);
  if (!token) return failure({ error: "The Google connection has expired. Sign in with Google again.", code: "token_expired", status: 401 });

  const now = Date.now();
  while (recent.length && now - recent[0] > 60_000) recent.shift();
  if (recent.length >= MAX_PER_MINUTE) return failure({ error: "Too many Search Console readings at once. Wait a minute.", code: "throttled", status: 429 });
  recent.push(now);
  try {
    const out = await syncSearchConsole(id, token, record.scopes, { days: Number(r.body.days) || undefined, userId: record.userId });
    const p = getProject(id);
    return done({ siteUrl: out.siteUrl, snap: out.snap, imported: out.imported, rankRows: rankRows(p?.ranks ?? []) });
  } catch (e) {
    if (e instanceof GscError) return failure({ error: e.message, code: e.code, status: e.code === "no_site" ? 404 : e.code === "service" ? 502 : 403 });
    return failure({ error: "Search Console could not be read.", code: "service", status: 502 });
  }
}, ["admin", "reseller"]);
