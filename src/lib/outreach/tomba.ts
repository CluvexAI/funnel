// Tomba (tomba.io) email finder, used only when the built-in finder could not confirm an address: it looks a person up by name and company
// website in Tomba's own index of public sources. The key and secret come from TOMBA_API_KEY and TOMBA_API_SECRET in .env.local (never from
// code, never logged, never sent anywhere but api.tomba.io). Each call costs one Tomba credit, so callers cap how many they make per run.
//
// What Tomba returns is an address found on public pages, not a mailbox this server has confirmed. It is saved as "guessed" unless this
// server's own mailbox check (when it is allowed to run one) accepts it; one the mail server refuses is thrown away.

import type { EmailStatus } from "./model";
import { verifyDeep, type MxLookup, type ProbeFn } from "./verify";

const BASE = "https://api.tomba.io/v1";
const TIMEOUT_MS = 15_000;
/** A Tomba score below this is too weak to replace even a pattern guess. */
export const MIN_SCORE = 50;

export function tombaConfig(env: NodeJS.ProcessEnv = process.env): { key: string; secret: string } | null {
  const key = (env.TOMBA_API_KEY ?? "").trim();
  const secret = (env.TOMBA_API_SECRET ?? "").trim();
  return key && secret ? { key, secret } : null;
}

export interface TombaHit { email: string; score: number; acceptAll: boolean; sources: number }
export type TombaResult = { ok: true; hit: TombaHit | null } | { ok: false; error: string; stop: boolean };

const clean = (s: string) => s.replace(/\s+/g, " ").trim().slice(0, 80);

/** One name + website lookup. `stop` means no further call will work this run (refused key, no credit, rate limit). Never throws. */
export async function tombaFind(first: string, last: string, domain: string, deps: { env?: NodeJS.ProcessEnv; fetchImpl?: typeof fetch } = {}): Promise<TombaResult> {
  const cfg = tombaConfig(deps.env);
  if (!cfg) return { ok: false, error: "Tomba isn't set up.", stop: true };
  const url = new URL(`${BASE}/email-finder`);
  url.searchParams.set("domain", domain.trim().toLowerCase());
  url.searchParams.set("first_name", clean(first));
  if (last.trim()) url.searchParams.set("last_name", clean(last));
  try {
    const res = await (deps.fetchImpl ?? fetch)(url, { headers: { "X-Tomba-Key": cfg.key, "X-Tomba-Secret": cfg.secret }, signal: AbortSignal.timeout(TIMEOUT_MS), cache: "no-store" });
    if (res.status === 401 || res.status === 403) return { ok: false, error: "Tomba refused the API key or secret.", stop: true };
    if (res.status === 402) return { ok: false, error: "Tomba has no credits left.", stop: true };
    if (res.status === 429) return { ok: false, error: "Tomba's rate limit was reached. Try again in a minute.", stop: true };
    if (res.status === 404) return { ok: true, hit: null };
    if (!res.ok) return { ok: false, error: `Tomba answered HTTP ${res.status}.`, stop: false };
    const j = (await res.json().catch(() => null)) as { data?: { email?: unknown; score?: unknown; accept_all?: unknown; sources?: unknown } } | null;
    const d = j?.data;
    const email = typeof d?.email === "string" ? d.email.trim().toLowerCase() : "";
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) return { ok: true, hit: null };
    return { ok: true, hit: { email, score: Math.max(0, Math.min(100, Number(d?.score) || 0)), acceptAll: d?.accept_all === true, sources: Array.isArray(d?.sources) ? d.sources.length : 0 } };
  } catch (e) {
    return { ok: false, error: `Tomba could not be reached${e instanceof Error && e.name === "TimeoutError" ? " (it did not answer in time)" : ""}.`, stop: false };
  }
}

export interface TombaFound { email: string; status: EmailStatus; note: string }

/**
 * Tomba as the fallback finder. Returns the address to save, or null when Tomba found nothing worth saving. `stop` tells the caller to make
 * no more calls this run. The status comes from this server's own mailbox check when it may run one; otherwise it stays "guessed".
 */
export async function tombaFallback(first: string, last: string, domain: string, deps: { mx?: MxLookup; probe?: ProbeFn; env?: NodeJS.ProcessEnv; fetchImpl?: typeof fetch } = {}): Promise<{ found: TombaFound | null; error: string; stop: boolean }> {
  const r = await tombaFind(first, last, domain, deps);
  if (!r.ok) return { found: null, error: r.error, stop: r.stop };
  const hit = r.hit;
  if (!hit || hit.score < MIN_SCORE) return { found: null, error: "", stop: false };
  const where = `Tomba found it on ${hit.sources || "public"} source${hit.sources === 1 ? "" : "s"} (score ${hit.score}).`;
  if (deps.probe) {
    const v = await verifyDeep(hit.email, { mx: deps.mx, probe: deps.probe });
    if (v.status === "invalid") return { found: null, error: "", stop: false }; // the mail server refused it: not worth saving
    if (v.status === "valid") return { found: { email: hit.email, status: "valid", note: `${where} The mail server accepted this mailbox.` }, error: "", stop: false };
    if (v.status === "catch_all") return { found: { email: hit.email, status: "catch_all", note: `${where} The domain accepts mail for any address, so this mailbox can't be confirmed.` }, error: "", stop: false };
  }
  return { found: { email: hit.email, status: hit.acceptAll ? "catch_all" : "guessed", note: `${where} Not confirmed by this server: run Verify emails.` }, error: "", stop: false };
}
