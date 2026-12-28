// How the SEO tool reaches DataForSEO (server only). Two routes, the same two open-seo uses: the DataForSEO account directly (DATAFORSEO_LOGIN and DATAFORSEO_PASSWORD),
// or treg.to (TREG_API_TOKEN), which resells the same DataForSEO calls from a prepaid balance and relays the same request and answer. With both set, DataForSEO is used
// first and treg takes over when the account itself is refused (paused, wrong login, no balance), so a problem with one account does not stop the tool.
// Secrets are only ever put in request headers, never in a message.

import { dataForSeoConfigured } from "@/lib/ai-audit/dataforseo";

const DIRECT = "https://api.dataforseo.com";
const TREG = "https://treg.to/call/dataforseo";

export const tregConfigured = (env: NodeJS.ProcessEnv = process.env): boolean => !!env.TREG_API_TOKEN?.trim();
/** True when either route has what it needs. */
export const dataConfigured = (env: NodeJS.ProcessEnv = process.env): boolean => dataForSeoConfigured(env) || tregConfigured(env);

/** DataForSEO answers that mean the account (not the request) was refused: login rejected, payment required, access paused. */
export const ACCOUNT_REFUSED: ReadonlySet<number> = new Set([40101, 40200, 40201]);

/** A plain sentence for what DataForSEO said, saying what to do. Unknown answers keep DataForSEO's own words (cut short). */
export function explainRefusal(code: number | null, said: string, env: NodeJS.ProcessEnv = process.env): string {
  if (/treg/i.test(said)) return said.slice(0, 200); // treg's own words are already plain
  const alt = tregConfigured(env) ? "" : " Or add TREG_API_TOKEN to .env.local to buy the same data through treg.to.";
  if (code === 40201) return `DataForSEO has paused this account (it flagged unusual activity), so no keyword data can load. Email support@dataforseo.com to lift it.${alt}`;
  if (code === 40101) return `DataForSEO refused the login. Check DATAFORSEO_LOGIN and DATAFORSEO_PASSWORD.${alt}`;
  if (code === 40200) return `The DataForSEO balance is empty. Top it up to load keyword data.${alt}`;
  return said ? said.replace(/[^\x20-\x7E]/g, "'").slice(0, 200) : "";
}

const refusalBody = (code: number, message: string): Response =>
  new Response(JSON.stringify({ status_code: 20000, status_message: "Ok.", tasks: [{ status_code: code, status_message: message, result: null }] }), { status: 200, headers: { "content-type": "application/json" } });

export interface Send { path: string; body: unknown; timeoutMs: number; fetcher?: typeof fetch; env?: NodeJS.ProcessEnv }

async function viaTreg(s: Send, env: NodeJS.ProcessEnv, fetcher: typeof fetch): Promise<Response> {
  const res = await fetcher(`${TREG}/${s.path.replace(/^\/?v3\//, "")}`, { method: "POST", headers: { "x-treg-token": env.TREG_API_TOKEN!.trim(), "content-type": "application/json" }, body: JSON.stringify(s.body), cache: "no-store", signal: AbortSignal.timeout(s.timeoutMs) });
  // treg marks its own refusals; without the mark, the answer is DataForSEO's and passes through as it is.
  if (res.headers.get("x-treg-error") !== "1" || ![401, 402, 403, 404].includes(res.status)) return res;
  if (res.status === 402) return refusalBody(40200, "The treg balance is empty. Top it up at treg.to to keep loading data.");
  if (res.status === 404) return refusalBody(40400, "treg does not serve this kind of data yet.");
  return refusalBody(40101, "treg refused TREG_API_TOKEN. Check the token and its balance at treg.to.");
}

/** Sends one DataForSEO task by the route that is set up. Returns the answer as DataForSEO shapes it, so callers read it the same way on either route. */
export async function dfsFetch(s: Send): Promise<Response> {
  const env = s.env ?? process.env, fetcher = s.fetcher ?? fetch;
  if (!dataForSeoConfigured(env)) return viaTreg(s, env, fetcher);
  const auth = Buffer.from(`${env.DATAFORSEO_LOGIN!.trim()}:${env.DATAFORSEO_PASSWORD!.trim()}`).toString("base64");
  const res = await fetcher(`${DIRECT}${s.path}`, { method: "POST", headers: { authorization: `Basic ${auth}`, "content-type": "application/json" }, body: JSON.stringify(s.body), cache: "no-store", signal: AbortSignal.timeout(s.timeoutMs) });
  if (!tregConfigured(env)) return res;
  // The account was refused: ask treg for the same thing instead.
  let refused = res.status === 401 || res.status === 403;
  if (!refused) {
    const d = (await res.clone().json().catch(() => null)) as { status_code?: unknown; tasks?: { status_code?: unknown }[] } | null;
    const code = typeof d?.tasks?.[0]?.status_code === "number" ? d.tasks[0].status_code : typeof d?.status_code === "number" ? d.status_code : null;
    refused = code !== null && ACCOUNT_REFUSED.has(code);
  }
  return refused ? viaTreg(s, env, fetcher) : res;
}
