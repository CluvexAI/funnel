// Full site crawl. POST {url, maxPages?: 10-300} starts one (10 credits, refunded if it cannot start); GET ?id= gives its progress (and carries it a few pages
// further if it is running, so it moves while someone watches and the cron tick finishes it when no one does); GET with no id lists recent crawls; DELETE ?id= removes one.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson, str } from "@/lib/auth/http";
import { metered } from "@/lib/credits/meter";
import { deleteCrawl, listCrawls, readCrawl, startCrawl, stepCrawl, summary } from "@/lib/seo-geo/crawl";
import { currentWorkspace } from "@/lib/workspace-context";
import { ownerRoute } from "@/lib/workspace-guard";

const recent: number[] = [];
const MAX_PER_MINUTE = 3;

export const GET = ownerRoute(async (request: NextRequest) => {
  await connection();
  const id = new URL(request.url).searchParams.get("id");
  if (!id) return done({ crawls: listCrawls().map((c) => ({ ...summary(c), pages: [] })) });
  const stepped = await stepCrawl(id, { budgetMs: 8_000, maxFetches: 15 });
  const c = stepped ?? readCrawl(id);
  return c ? done({ crawl: summary(c) }) : failure({ error: "That crawl was not found.", code: "not_found", status: 404 });
}, ["admin", "reseller"]);

export const POST = ownerRoute(async (request: NextRequest) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const now = Date.now();
  while (recent.length && now - recent[0] > 60_000) recent.shift();
  if (recent.length >= MAX_PER_MINUTE) return failure({ error: "Too many crawls started at once. Wait a minute.", code: "throttled", status: 429 });
  recent.push(now);
  const out = await metered(currentWorkspace(), "seo-geo-crawl", async () => {
    const s = startCrawl(str(r.body.url), r.body.maxPages);
    if (!s.ok) throw new Error(s.error);
    return s.crawl;
  }).catch((e: unknown) => ({ ok: false as const, status: 400 as const, code: "invalid" as const, error: e instanceof Error ? e.message : "The crawl could not be started." }));
  if (!out.ok) return failure({ error: out.error, code: out.code, status: out.status });
  return done({ crawl: summary(out.value) }, { status: 201 });
}, ["admin", "reseller"]);

export const DELETE = ownerRoute(async (request: NextRequest) => {
  await connection();
  return deleteCrawl(new URL(request.url).searchParams.get("id") ?? "") ? done({ deleted: true }) : failure({ error: "That crawl was not found.", code: "not_found", status: 404 });
}, ["admin", "reseller"]);
