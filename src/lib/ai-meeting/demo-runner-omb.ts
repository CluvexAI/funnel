// AI Meeting: the OpenMausBot demo browser as a DemoRunner (server only). It talks to the demo-browser API of an OpenMausBot server
// (OMB_DEMO_BROWSER_KEY there), one session per meeting. The key is read from the environment and is never sent to a browser.
// Addresses are checked here too, so a demo never depends on the other side alone.
import { publicHost, type DemoRunner, type PageState, type StepResult } from "./demo-runner";
import { httpsUrl } from "./demos";
import type { DemoStep } from "./types";
import { keyFromFile } from "@/lib/openmausbot/key";

type Env = Record<string, string | undefined>;
type Fetcher = typeof fetch;
const DEFAULT_URL = "http://127.0.0.1:8812";

export interface OmbConfig { base: string; key: string }
export function ombConfig(env: Env = process.env): OmbConfig | null {
  // The key the launcher saved is used only for the real environment, so a test that passes its own settings gets exactly those.
  const key = env.OPENMAUSBOT_DEMO_KEY?.trim() || (env === process.env ? keyFromFile() : "");
  if (!key) return null;
  const raw = (env.OPENMAUSBOT_DEMO_URL?.trim() || DEFAULT_URL).replace(/\/+$/, "");
  try { const u = new URL(raw); if (u.protocol !== "http:" && u.protocol !== "https:") return null; return { base: `${u.origin}/demo-browser/v1`, key }; } catch { return null; }
}

/** Is the OpenMausBot demo browser set up here, and does it answer? Never returns the key. */
export async function ombStatus(env: Env = process.env, f: Fetcher = fetch): Promise<{ configured: boolean; reachable: boolean; sessions?: number; max?: number; message: string; keyRejected?: boolean }> {
  const c = ombConfig(env);
  if (!c) return { configured: false, reachable: false, message: "The OpenMausBot browser is not set up. Set OPENMAUSBOT_DEMO_URL and OPENMAUSBOT_DEMO_KEY on the server." };
  try {
    const r = await f(`${c.base}/status`, { headers: { authorization: `Bearer ${c.key}` }, cache: "no-store", signal: AbortSignal.timeout(5000) });
    if (r.status === 401) return { configured: true, reachable: false, keyRejected: true, message: "OpenMausBot did not accept the key. Check OPENMAUSBOT_DEMO_KEY." };
    const j = (await r.json().catch(() => null)) as { ok?: boolean; sessions?: number; max?: number } | null;
    if (!r.ok || !j?.ok) return { configured: true, reachable: false, message: "OpenMausBot answered, but not as a demo browser." };
    return { configured: true, reachable: true, sessions: j.sessions, max: j.max, message: "The OpenMausBot browser is ready." };
  } catch { return { configured: true, reachable: false, message: "OpenMausBot is not running or can not be reached from this server." }; }
}

interface Cache { seq: number; bytes: Buffer | null; title: string; url: string; closed: boolean; waiters: Set<() => void>; loop: boolean }
const MAX_FRAME = 4 * 1024 * 1024;

export function createOpenMausBotRunner(env: Env = process.env, f: Fetcher = fetch, hostOk: (h: string) => Promise<boolean> = (h) => publicHost(h, env)): DemoRunner {
  const sessions = new Map<string, Cache>();
  const none = "OpenMausBot demo browser is not set up on this server.";

  async function api(path: string, init: { method?: string; body?: unknown; timeoutMs?: number } = {}): Promise<{ status: number; json: Record<string, unknown> | null; res: Response | null }> {
    const c = ombConfig(env);
    if (!c) return { status: 0, json: { ok: false, error: none }, res: null };
    try {
      const res = await f(`${c.base}${path}`, {
        method: init.method ?? "GET", cache: "no-store", signal: AbortSignal.timeout(init.timeoutMs ?? 60_000),
        headers: { authorization: `Bearer ${c.key}`, ...(init.body !== undefined ? { "content-type": "application/json" } : {}) },
        ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
      });
      if (res.status === 200 && res.headers.get("content-type")?.startsWith("image/")) return { status: 200, json: null, res };
      return { status: res.status, json: (await res.json().catch(() => null)) as Record<string, unknown> | null, res: null };
    } catch (e) {
      const timeout = e instanceof Error && /timeout|abort/i.test(e.name + e.message);
      return { status: 0, json: { ok: false, error: timeout ? "The OpenMausBot browser took too long to answer." : "OpenMausBot is not running or can not be reached from this server." }, res: null };
    }
  }
  const failText = (r: { status: number; json: Record<string, unknown> | null }, fallback: string): string => {
    if (r.status === 401) return "OpenMausBot did not accept the key. Check OPENMAUSBOT_DEMO_KEY.";
    const e = r.json?.error;
    return (typeof e === "string" && e ? e : fallback).slice(0, 220);
  };
  const stepResult = (r: { status: number; json: Record<string, unknown> | null }, fallback: string): StepResult => (r.status === 200 && r.json?.ok === true ? { ok: true } : { ok: false, error: failText(r, fallback) });

  function wake(s: Cache): void { for (const w of [...s.waiters]) w(); }
  /** Pulls a newer picture into the local copy. True when one arrived. */
  async function pull(id: string, s: Cache, waitMs: number): Promise<boolean> {
    const r = await api(`/sessions/${encodeURIComponent(id)}/frame?since=${s.seq}&wait=${waitMs}`, { timeoutMs: waitMs + 8000 });
    if (s.closed || !r.res) return false;
    const seq = Number(r.res.headers.get("x-frame-seq"));
    const bytes = Buffer.from(await r.res.arrayBuffer());
    if (!Number.isFinite(seq) || seq <= s.seq || bytes.length === 0 || bytes.length > MAX_FRAME) return false;
    s.seq = seq; s.bytes = bytes;
    try { s.url = decodeURIComponent(r.res.headers.get("x-page-url") ?? "") || s.url; s.title = decodeURIComponent(r.res.headers.get("x-page-title") ?? "") || s.title; } catch { /* keep the old values */ }
    wake(s);
    return true;
  }
  function startLoop(id: string, s: Cache): void {
    if (s.loop) return;
    s.loop = true;
    void (async () => {
      let misses = 0;
      while (!s.closed && sessions.get(id) === s) {
        const got = await pull(id, s, 2000).catch(() => false);
        if (got) misses = 0; else { misses++; await new Promise((r) => setTimeout(r, Math.min(3000, 300 * misses))); }
        if (misses > 40) break; // the other side is gone; the next step will say so
      }
      s.loop = false;
    })();
  }
  const fresh = async (id: string): Promise<void> => { const s = sessions.get(id); if (s) await pull(id, s, 0).catch(() => false); };

  return {
    async open(id, startUrl) {
      const known = sessions.get(id);
      if (known && !known.closed) {
        // Our copy says it is open. OpenMausBot may have been restarted, or have closed it by itself, since: ask before believing it.
        const alive = await api(`/sessions/${encodeURIComponent(id)}/state`, { timeoutMs: 8_000 });
        if (alive.status === 200) return { ok: true };
        known.closed = true; sessions.delete(id); wake(known);
      }
      const u = httpsUrl(startUrl, env);
      if (!u || !(await hostOk(u.hostname))) return { ok: false, error: "That start address is not allowed." };
      const r = await api("/sessions", { method: "POST", body: { id, url: u.toString() }, timeoutMs: 90_000 });
      if (!(r.status === 200 && r.json?.ok === true)) return { ok: false, error: failText(r, "The OpenMausBot browser could not open the start page.") };
      const s: Cache = { seq: 0, bytes: null, title: "", url: u.toString(), closed: false, waiters: new Set(), loop: false };
      sessions.set(id, s);
      await pull(id, s, 3000).catch(() => false);
      startLoop(id, s);
      return { ok: true };
    },
    async step(id, step: DemoStep) {
      const s = sessions.get(id);
      if (!s || s.closed) return { ok: false, error: "The demo browser is not running." };
      if (step.action === "goto") {
        const u = httpsUrl(step.value, env);
        if (!u || !(await hostOk(u.hostname))) return { ok: false, error: "That address is not allowed." };
      }
      const r = await api(`/sessions/${encodeURIComponent(id)}/step`, { method: "POST", body: { action: step.action, ...(step.target ? { target: step.target } : {}), ...(step.value ? { value: step.value } : {}) } });
      await fresh(id);
      return stepResult(r, "The step failed.");
    },
    async login(id, who) {
      if (!sessions.has(id)) return { ok: false, error: "The demo browser is not running." };
      const r = await api(`/sessions/${encodeURIComponent(id)}/login`, { method: "POST", body: { username: who.username, password: who.password } });
      await fresh(id);
      const out = stepResult(r, "The sign-in failed.");
      return out.ok ? out : { ok: false, error: out.error.split(who.password).join("***") };
    },
    async inspect(id): Promise<PageState | null> {
      if (!sessions.has(id)) return null;
      const r = await api(`/sessions/${encodeURIComponent(id)}/state`, { timeoutMs: 20_000 });
      const st = r.json?.state as PageState | undefined;
      if (r.status !== 200 || !st || typeof st.url !== "string") return null;
      return { url: st.url, title: String(st.title ?? ""), loginForm: Boolean(st.loginForm), blocker: st.blocker === "captcha" || st.blocker === "code" ? st.blocker : null, signedOutHint: Boolean(st.signedOutHint) };
    },
    async frame(id, since, waitMs) {
      const s = sessions.get(id);
      if (!s || !s.bytes) return null;
      if (s.seq > since) return { seq: s.seq, bytes: s.bytes };
      if (waitMs <= 0) return null;
      await new Promise<void>((resolve) => { const done = (): void => { clearTimeout(t); s.waiters.delete(done); resolve(); }; const t = setTimeout(done, waitMs); s.waiters.add(done); });
      return s.bytes && s.seq > since ? { seq: s.seq, bytes: s.bytes } : null;
    },
    latest(id) { const s = sessions.get(id); return s?.bytes ? { seq: s.seq, bytes: s.bytes } : null; },
    page(id) { const s = sessions.get(id); return s ? { title: s.title, url: s.url } : null; },
    has(id) { return sessions.has(id); },
    async thumb(id) { return sessions.get(id)?.bytes ?? null; },
    async close(id) {
      const s = sessions.get(id);
      if (!s) return;
      s.closed = true; sessions.delete(id); wake(s);
      await api(`/sessions/${encodeURIComponent(id)}`, { method: "DELETE", timeoutMs: 20_000 });
    },
  };
}

export const openMausBotRunner: DemoRunner = createOpenMausBotRunner();
