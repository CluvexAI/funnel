// The reseller's GitHub connection for the AI Coding Agent.
//   GET                       -> { available, connected, login }
//   GET ?repos=1              -> also { repos: [{name, private, push}], installUrl } : the repositories the reseller let the app into
//   POST {action:"connect"}    -> { url }  the GitHub sign-in address (the reseller approves on github.com)
//        {action:"disconnect"} -> forgets the stored token (this does not revoke it on GitHub)

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson } from "@/lib/auth/http";
import { aiCodingEnabled } from "@/lib/ai-coding/config";
import { authorizeUrl, disconnect, githubConfig, installUrl, listRepos, status } from "@/lib/ai-coding/github";
import { callerOf } from "@/lib/ai-coding/route-support";
import { getPolicy } from "@/lib/ruflo/policy";
import { ownerRoute } from "@/lib/workspace-guard";

const available = (): boolean => aiCodingEnabled() && getPolicy().github && githubConfig() !== null;

export const GET = ownerRoute(async (request: NextRequest) => {
  await connection();
  const base = { available: available(), ...status(), installUrl: installUrl() };
  if (request.nextUrl.searchParams.get("repos") !== "1" || !base.available || !base.connected) return done(base, { headers: { "Cache-Control": "no-store" } });
  const out = await listRepos();
  if (!out.ok) return failure({ error: out.error, code: "github", status: out.status });
  return done({ ...base, repos: out.repos }, { headers: { "Cache-Control": "no-store" } });
}, ["admin", "reseller"]);

export const POST = ownerRoute(async (request: NextRequest) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  if (r.body.action === "disconnect") { disconnect(); return done({ available: available(), ...status() }); }
  if (r.body.action !== "connect") return failure({ error: "Unknown action.", code: "invalid", status: 400 });
  if (!available()) return failure({ error: "GitHub is not switched on.", code: "unavailable", status: 503 });
  const url = authorizeUrl(callerOf(request));
  return url ? done({ url }) : failure({ error: "GitHub is not set up.", code: "unavailable", status: 503 });
}, ["admin", "reseller"]);
