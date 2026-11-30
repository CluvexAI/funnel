import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson, str } from "@/lib/auth/http";
import { normalizePublicUrl, safeFetchText } from "@/lib/net/safe-fetch";
import { normHost, updateStep } from "@/lib/seo-geo/playbook/store";
import { stepById } from "@/lib/seo-geo/playbook/steps";
import { ownerRoute } from "@/lib/workspace-guard";

const recent: number[] = [];

// {host, id, url}: checks that the pasted page loads and mentions the website's domain, and keeps the result as evidence for the step.
export const POST = ownerRoute(async (request: NextRequest) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const host = normHost(str(r.body.host));
  const step = stepById(str(r.body.id));
  if (!host || !step) return failure({ error: "Choose a website and a step.", code: "invalid", status: 400 });
  if (!step.evidence) return failure({ error: "This step does not take a link.", code: "invalid", status: 400 });
  const now = Date.now();
  while (recent.length && now - recent[0] > 60_000) recent.shift();
  if (recent.length >= 12) return failure({ error: "Too many checks at once. Wait a minute.", code: "throttled", status: 429 });
  recent.push(now);
  let url: string;
  try { url = normalizePublicUrl(str(r.body.url)).toString(); } catch { return failure({ error: "Paste a full public web address.", code: "invalid", status: 400 }); }
  let ok = false;
  let why = "";
  try {
    const res = await safeFetchText(url, { timeoutMs: 8000, maxBytes: 800_000 });
    if (res.status >= 400) why = `The page answered with an error (${res.status}).`;
    else if (!res.body.toLowerCase().includes(host)) why = `The page loads but does not mention ${host}.`;
    else ok = true;
  } catch { why = "The page could not be opened."; }
  const pb = updateStep(host, step.id, { evidence: [{ url, ok }] });
  return done({ ok, why, recorded: pb?.steps[step.id] });
}, ["admin", "reseller"]);
