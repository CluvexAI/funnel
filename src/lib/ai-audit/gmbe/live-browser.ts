// The live browser of AI Audit: one per workspace that the person can watch and steer by hand, and that the AI Audit agent also uses (it signs in to GMB Everywhere in it
// and opens the Google profile it is auditing). By default it is Cluvex's own built-in browser (Playwright's Chromium, with the GMB Everywhere extension loaded), which needs
// no other program; AI_AUDIT_BROWSER=openmausbot uses the OpenMausBot demo browser through its API instead. The page only ever sees pictures and plain results, and addresses
// are checked here (https and public hosts only).

import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { currentWorkspace } from "@/lib/workspace-context";
import { stateDir } from "@/lib/openmausbot/key";
import { ombConfig, openMausBotRunner } from "@/lib/ai-meeting/demo-runner-omb";
import { hasLive, liveAct, liveApplySession, liveClearSession, liveExportSession, liveInspect, liveReadText, openLive, playwrightRunner, publicHost, touchLive, type DemoRunner } from "@/lib/ai-meeting/demo-runner";
import { loadAppSession, saveAppSession } from "./store";
import { httpsUrl } from "@/lib/ai-meeting/demos";
import { ensureOmbRunning } from "@/lib/openmausbot/supervisor";
import type { BusinessInput } from "../analyze";

type Env = Record<string, string | undefined>;
// Where a browser the person opens by hand starts: a Google Maps list of businesses, where the GMB Everywhere buttons show up at once.
export const START_PAGE = "https://www.google.com/maps/search/restaurants%20nearby";
const KEYS = ["Enter", "Tab", "Escape", "ArrowDown", "ArrowUp", "ArrowLeft", "ArrowRight", "PageDown", "PageUp", "Home", "End", "Space", "Backspace"];

export interface LiveStep { action: "goto" | "clickAt" | "typeText" | "press" | "scroll" | "back" | "reload"; value?: string }
export interface AgentNote { name: string; url: string; at: number }
export interface ExtensionInfo { installed: boolean; name: string; version: string }
export interface LiveState { open: boolean; url: string; title: string; loginForm: boolean; blocker: "captcha" | "code" | null; agent: AgentNote | null; extension: ExtensionInfo; message?: string }

/** Is the GMB Everywhere extension installed for the AI Audit browser (npm run omb:extension)? */
export function extensionInfo(env: Env = process.env): ExtensionInfo {
  const none = { installed: false, name: "GMB Everywhere", version: "" };
  try {
    const f = path.join(/*turbopackIgnore: true*/ stateDir(env), "extensions", "gmb-everywhere", ".cluvex-installed.json");
    if (!existsSync(/*turbopackIgnore: true*/ f)) return none;
    const j = JSON.parse(readFileSync(/*turbopackIgnore: true*/ f, "utf8")) as { name?: unknown; version?: unknown };
    return { installed: true, name: String(j.name ?? "GMB Everywhere"), version: String(j.version ?? "") };
  } catch { return none; }
}

/** Which browser AI Audit uses: the built-in one (default), or OpenMausBot's. */
export const isBuiltin = (env: Env = process.env): boolean => (env.AI_AUDIT_BROWSER ?? "").trim().toLowerCase() !== "openmausbot";

function extensionDir(env: Env): string | undefined {
  const d = path.join(/*turbopackIgnore: true*/ stateDir(env), "extensions", "gmb-everywhere");
  return existsSync(/*turbopackIgnore: true*/ path.join(d, "manifest.json")) ? d : undefined;
}

/** The runner the GMB Everywhere sign-in uses: the same browser the panel shows. */
export function liveRunner(env: Env = process.env): DemoRunner {
  if (!isBuiltin(env)) return openMausBotRunner;
  const t = <A extends unknown[], R>(f: (id: string, ...a: A) => R) => (id: string, ...a: A): R => { touchLive(id); return f(id, ...a); };
  return { ...playwrightRunner, open: (id, url) => openLive(id, url, { extensionDir: extensionDir(env) }, env), step: t(playwrightRunner.step), login: t(playwrightRunner.login), inspect: (id) => (hasLive(id) ? liveInspect(id) : Promise.resolve(null)), frame: t(playwrightRunner.frame) };
}

/** The session id of this workspace's visible browser. */
export const liveId = (): string => `ai-audit-${(currentWorkspace() ?? "agency").replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 40)}`;

async function api(path: string, init: { method?: string; body?: unknown; timeoutMs?: number } = {}, env: Env = process.env): Promise<{ status: number; json: Record<string, unknown> | null; res: Response | null }> {
  const c = ombConfig(env);
  if (!c) return { status: 0, json: { ok: false, error: "The OpenMausBot browser is not set up on this server." }, res: null };
  try {
    const res = await fetch(`${c.base}${path}`, {
      method: init.method ?? "GET", cache: "no-store", signal: AbortSignal.timeout(init.timeoutMs ?? 40_000),
      headers: { authorization: `Bearer ${c.key}`, ...(init.body !== undefined ? { "content-type": "application/json" } : {}) },
      ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
    });
    if (res.status === 200 && res.headers.get("content-type")?.startsWith("image/")) return { status: 200, json: null, res };
    return { status: res.status, json: (await res.json().catch(() => null)) as Record<string, unknown> | null, res: null };
  } catch { return { status: 0, json: { ok: false, error: "The OpenMausBot browser is not running or can not be reached." }, res: null }; }
}

const notes = (): Map<string, AgentNote> => ((globalThis as unknown as { __gmbeAgent?: Map<string, AgentNote> }).__gmbeAgent ??= new Map());
const wsKey = (): string => currentWorkspace() ?? "agency";

const flights = new Map<string, Promise<LiveState>>();
const lastOpen = new Map<string, { state: LiveState; at: number }>();
const BUSY_KEEP_MS = 120_000;

/** Is the browser open and what is on it. A short time limit, and one look at a time per workspace: a page that asks every few seconds must never queue up behind a browser that is not answering. */
export function liveState(env: Env = process.env): Promise<LiveState> {
  const key = wsKey();
  const running = flights.get(key);
  if (running) return running;
  const p = liveStateNow(env).finally(() => flights.delete(key));
  flights.set(key, p);
  return p;
}

async function liveStateNow(env: Env): Promise<LiveState> {
  const agent = notes().get(wsKey()) ?? null;
  const extension = extensionInfo(env);
  if (isBuiltin(env)) {
    const id = liveId();
    if (!hasLive(id)) { lastOpen.delete(wsKey()); return { open: false, url: "", title: "", loginForm: false, blocker: null, agent, extension }; }
    const st = await Promise.race([liveInspect(id), new Promise<"busy">((r) => setTimeout(() => r("busy"), 8_000))]);
    if (st === "busy" || st === null) {
      const last = lastOpen.get(wsKey());
      if (last && Date.now() - last.at < BUSY_KEEP_MS) return { ...last.state, agent, extension, message: "The browser is busy. Showing the last page it had." };
      return { open: hasLive(id), url: "", title: "", loginForm: false, blocker: null, agent, extension, message: "The browser is busy." };
    }
    const open: LiveState = { open: true, url: st.url, title: st.title, loginForm: st.loginForm, blocker: st.blocker, agent, extension };
    lastOpen.set(wsKey(), { state: open, at: Date.now() });
    return open;
  }
  // OpenMausBot answers within 8 seconds even for a browser that is stuck; a little longer than that is all we wait.
  const r = await api(`/sessions/${encodeURIComponent(liveId())}/state`, { timeoutMs: 12_000 }, env);
  const st = r.json?.state as { url?: string; title?: string; loginForm?: boolean; blocker?: string } | undefined;
  if (r.status === 200 && st && typeof st.url === "string") {
    const open: LiveState = { open: true, url: st.url, title: String(st.title ?? ""), loginForm: !!st.loginForm, blocker: st.blocker === "captcha" || st.blocker === "code" ? st.blocker : null, agent, extension };
    lastOpen.set(wsKey(), { state: open, at: Date.now() });
    return open;
  }
  // No answer at all (not an answer that says "closed"): a busy browser is not a closed one. Show what it last showed, and say so.
  const last = lastOpen.get(wsKey());
  if (r.status === 0 && last && Date.now() - last.at < BUSY_KEEP_MS) return { ...last.state, agent, extension, message: "The browser is busy. Showing the last page it had." };
  if (r.status === 404) lastOpen.delete(wsKey());
  const msg = r.status === 404 ? undefined : typeof r.json?.error === "string" ? r.json.error : undefined;
  return { open: false, url: "", title: "", loginForm: false, blocker: null, agent, extension, ...(msg ? { message: msg } : {}) };
}

/** Opens the visible browser (or keeps the one that is open). */
export async function liveOpen(url: string = START_PAGE, env: Env = process.env): Promise<{ ok: true } | { ok: false; error: string }> {
  const u = httpsUrl(url, env);
  if (!u || !(await publicHost(u.hostname, env))) return { ok: false, error: "That start address is not allowed." };
  if (isBuiltin(env)) return openLive(liveId(), u.toString(), { extensionDir: extensionDir(env) }, env);
  return openMausBotRunner.open(liveId(), u.toString());
}

export async function liveClose(env: Env = process.env): Promise<void> { notes().delete(wsKey()); await (isBuiltin(env) ? playwrightRunner : openMausBotRunner).close(liveId()); }

/** One thing the person did in the live view, checked before it reaches the browser. */
export async function cleanStep(raw: unknown, env: Env = process.env): Promise<{ ok: true; step: { action: string; value?: string } } | { ok: false; error: string }> {
  const s = (raw && typeof raw === "object" ? raw : {}) as { action?: unknown; value?: unknown };
  const value = typeof s.value === "string" ? s.value : undefined;
  switch (s.action) {
    case "goto": {
      const u = httpsUrl(value, env);
      if (!u || !(await publicHost(u.hostname, env))) return { ok: false, error: "That address is not allowed. Use a public https address." };
      return { ok: true, step: { action: "goto", value: u.toString() } };
    }
    case "clickAt": return value && /^\d{1,4},\d{1,4}$/.test(value) ? { ok: true, step: { action: "clickAt", value } } : { ok: false, error: "Click at x,y." };
    case "typeText":
      if (!value || value.length > 300 || /[\u0000-\u001f\u007f]/u.test(value)) return { ok: false, error: "Type up to 300 characters of plain text." };
      return { ok: true, step: { action: "typeText", value } };
    case "press": return value && KEYS.includes(value) ? { ok: true, step: { action: "press", value } } : { ok: false, error: "That key is not allowed." };
    case "scroll": { const n = Math.round(Number(value)); return Number.isFinite(n) && n !== 0 && Math.abs(n) <= 5000 ? { ok: true, step: { action: "scroll", value: String(n) } } : { ok: false, error: "Scroll by 1 to 5000 pixels." }; }
    case "back": case "reload": return { ok: true, step: { action: s.action } };
    default: return { ok: false, error: "That action is not allowed." };
  }
}

export async function liveStep(raw: unknown, env: Env = process.env): Promise<{ ok: true } | { ok: false; error: string }> {
  const c = await cleanStep(raw, env);
  if (!c.ok) return c;
  if (isBuiltin(env)) return builtinStep(c.step);
  const r = await api(`/sessions/${encodeURIComponent(liveId())}/step`, { method: "POST", body: c.step, timeoutMs: 60_000 }, env);
  if (r.status === 200 && r.json?.ok === true) return { ok: true };
  if (r.status === 404) return { ok: false, error: "The browser is closed. Open it again." };
  return { ok: false, error: (typeof r.json?.error === "string" && r.json.error ? r.json.error : "The step failed.").slice(0, 200) };
}

/**
 * Makes the visible browser answer for the page a sign-in sends it back to (Cluvex's own /gmb-everywhere/done), without loading it. OpenMausBot's network gate does not let
 * its browser reach an app on this computer, and the page would only show an error; answered from inside the browser, the address with the sign-in code in it just stays
 * in the address bar for the server to read. Server-only: never reachable from the page's own controls.
 */
export async function liveMock(url: string, env: Env = process.env): Promise<{ ok: true } | { ok: false; error: string }> {
  if (isBuiltin(env)) {
    const pattern = mockPattern(url);
    if (!pattern) return { ok: false, error: "That return address can not be answered for." };
    const r = await liveAct(liveId(), { kind: "mock", pattern });
    return r.ok ? r : { ok: false, error: r.error.slice(0, 200) };
  }
  const r = await api(`/sessions/${encodeURIComponent(liveId())}/step`, { method: "POST", body: { action: "mockPage", value: url }, timeoutMs: 30_000 }, env);
  if (r.status === 200 && r.json?.ok === true) return { ok: true };
  const why = typeof r.json?.error === "string" ? r.json.error : "";
  return { ok: false, error: r.status === 422 && /not valid/i.test(why) ? "The OpenMausBot browser is out of date and can not take the sign-in back. Restart OpenMausBot." : (why || "The OpenMausBot browser did not answer.").slice(0, 200) };
}

/** The words on the page the visible browser is showing (what a tool's results say), up to `max` characters. Server-only. */
export async function liveText(max = 12_000, env: Env = process.env): Promise<{ ok: true; text: string; url: string; title: string } | { ok: false; error: string }> {
  if (isBuiltin(env)) return liveReadText(liveId(), max);
  const r = await api(`/sessions/${encodeURIComponent(liveId())}/text?max=${Math.max(200, Math.min(20_000, Math.round(max)))}`, { timeoutMs: 20_000 }, env);
  if (r.status === 200 && r.json?.ok === true && typeof r.json.text === "string") return { ok: true, text: r.json.text, url: String(r.json.url ?? ""), title: String(r.json.title ?? "") };
  return { ok: false, error: r.status === 404 ? "The browser is closed." : (typeof r.json?.error === "string" && r.json.error ? r.json.error : "The page could not be read.").slice(0, 200) };
}

export const APP_HOST = "gmbeverywhere.com";

/** After the admin signed in to the GMB Everywhere web app in this browser: save that sign-in (encrypted) for every workspace. false when there is nothing to save (or it is OpenMausBot's browser). */
export async function liveSaveAppSession(env: Env = process.env, host: string = APP_HOST): Promise<boolean> {
  if (!isBuiltin(env)) return false;
  const st = await liveExportSession(liveId(), host);
  if (!st || (st.cookies.length === 0 && st.origins.every((o) => o.localStorage.length === 0))) return false;
  saveAppSession(st);
  return true;
}

/**
 * Runs `fn` with the saved GMB Everywhere web-app sign-in in the live browser, and takes it out again afterwards when this is a reseller's browser (they steer their browser by
 * hand, and must not be able to use the agency's account). The agency's own browser keeps it. With nothing saved, `fn` simply runs.
 */
export async function liveWithAppSession<T>(fn: () => Promise<T>, env: Env = process.env, host: string = APP_HOST): Promise<T> {
  const saved = isBuiltin(env) && hasLive(liveId()) ? loadAppSession() : null;
  if (!saved) return fn();
  await liveApplySession(liveId(), saved, host);
  try { return await fn(); } finally { if (wsKey() !== "agency") await liveClearSession(liveId(), host); }
}

/** The page a sign-in sends the browser back to, without its query: http or https, a real path, no sign-in details, no wildcards. */
function mockPattern(raw: string): string | null {
  try {
    const u = new URL(raw.trim());
    if ((u.protocol !== "http:" && u.protocol !== "https:") || u.username || u.password || u.pathname.length < 2 || /[*\s]/.test(u.pathname)) return null;
    return `${u.origin}${u.pathname}`;
  } catch { return null; }
}

/** One checked step of the person, done in the built-in browser. */
async function builtinStep(step: { action: string; value?: string }): Promise<{ ok: true } | { ok: false; error: string }> {
  const id = liveId();
  touchLive(id);
  if (!hasLive(id)) return { ok: false, error: "The browser is closed. Open it again." };
  const v = step.value ?? "";
  switch (step.action) {
    case "clickAt": { const m = /^(\d+),(\d+)$/.exec(v); return m ? liveAct(id, { kind: "clickAt", x: Number(m[1]), y: Number(m[2]) }) : { ok: false, error: "Click at x,y." }; }
    case "typeText": return liveAct(id, { kind: "typeText", text: v });
    case "back": return liveAct(id, { kind: "back" });
    case "reload": return liveAct(id, { kind: "reload" });
    default: return playwrightRunner.step(id, { id: "ui", action: step.action as "goto" | "press" | "scroll", value: v });
  }
}

/** The newest picture after `since` (waits up to `waitMs` for one). null: nothing new. closed: the browser is gone. */
export async function liveFrame(since: number, waitMs: number, env: Env = process.env): Promise<{ kind: "frame"; res: Response } | { kind: "none" } | { kind: "closed" }> {
  const w = Math.max(0, Math.min(15_000, Math.round(waitMs)));
  if (isBuiltin(env)) {
    const id = liveId();
    if (!hasLive(id)) return { kind: "closed" };
    touchLive(id);
    const f = await playwrightRunner.frame(id, Math.max(0, Math.round(since)), w);
    if (!f) return { kind: "none" };
    const at = playwrightRunner.page(id);
    return { kind: "frame", res: new Response(new Uint8Array(f.bytes), { status: 200, headers: { "content-type": "image/jpeg", "x-frame-seq": String(f.seq), "x-page-url": encodeURIComponent(at?.url ?? ""), "x-page-title": encodeURIComponent(at?.title ?? "") } }) };
  }
  const r = await api(`/sessions/${encodeURIComponent(liveId())}/frame?since=${Math.max(0, Math.round(since))}&wait=${w}`, { timeoutMs: w + 10_000 }, env);
  if (r.res) return { kind: "frame", res: r.res };
  return r.status === 404 ? { kind: "closed" } : { kind: "none" };
}

/** The Google profile link the AI Audit agent looks at for a business: its Maps link, else Google's link for that exact place (its place id), else a Maps search for its name and city. */
export function profileUrl(biz: Pick<BusinessInput, "name" | "city" | "mapsUrl" | "placeId">): string {
  if (biz.mapsUrl && /^https:\/\//i.test(biz.mapsUrl)) return biz.mapsUrl;
  // Only a real Google place id ("ChIJ…"): any other id (the scraper's own, a hex feature id) makes Maps show an empty place instead of searching the name.
  const place = biz.placeId && /^ChIJ[A-Za-z0-9_-]{16,}$/.test(biz.placeId) ? `&query_place_id=${encodeURIComponent(biz.placeId)}` : "";
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([biz.name, biz.city].filter(Boolean).join(" "))}${place}`;
}

/**
 * The AI Audit agent shows the Google profile it is auditing in the visible browser, from the first moment of the audit: it goes there if the browser is open, and opens
 * the browser itself when OpenMausBot is up (it does not wait for a browser that is still starting: the audit goes on without it). The person can change the page by hand.
 */
export async function agentOpenProfile(biz: Pick<BusinessInput, "name" | "city" | "mapsUrl" | "placeId">, env: Env = process.env): Promise<void> {
  try {
    if (!isBuiltin(env) && !ombConfig(env)) return;
    const url = profileUrl(biz);
    let ok = false;
    if ((await liveState(env)).open) ok = (await liveStep({ action: "goto", value: url }, env)).ok;
    else if (isBuiltin(env) || (await ensureOmbRunning(env)).state === "up") ok = (await liveOpen(url, env)).ok;
    if (ok) notes().set(wsKey(), { name: biz.name, url, at: Date.now() });
  } catch { /* the audit goes on without it */ }
}
