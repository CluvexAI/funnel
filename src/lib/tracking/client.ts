// Browser side of lead tracking: remembers where a visitor came from (click ids, UTMs, ad macros) across page hops, sends the
// lead to the server with ONE event id, keeps a durable outbox so a failed request is retried, and fires the browser pixels
// with that same id so each platform counts the conversion once (browser + server dedupe on the id).
import { TOUCH_KEYS, type Attribution, type Touch } from "./types";

const FIRST = "cx_ft", LAST = "cx_lt", OUTBOX = "cx_outbox", LAST_EVENT = "cx_last_event";
const PAID_KEYS: (keyof Touch)[] = ["fbclid", "gclid", "gbraid", "wbraid", "ttclid", "epik", "ScCid", "utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content", "cx_cid", "cx_adset", "cx_ad", "cx_kw", "cx_mt", "cx_plc"];

const ls = (): Storage | null => { try { return typeof window !== "undefined" ? window.localStorage : null; } catch { return null; } };
const readJson = <T,>(k: string): T | null => { try { const v = ls()?.getItem(k); return v ? (JSON.parse(v) as T) : null; } catch { return null; } };
const writeJson = (k: string, v: unknown) => { try { ls()?.setItem(k, JSON.stringify(v)); } catch { /* storage full or blocked: tracking is best-effort here, the server copy is the record */ } };

export function cookie(name: string): string | undefined {
  if (typeof document === "undefined") return undefined;
  const m = document.cookie.split("; ").find((c) => c.startsWith(`${name}=`));
  return m ? decodeURIComponent(m.slice(name.length + 1)) : undefined;
}

/** The touch described by the current URL and the ad-platform cookies (empty when there is nothing to record). */
export function readTouch(): Touch {
  const t: Touch = {};
  if (typeof window === "undefined") return t;
  const p = new URLSearchParams(window.location.search);
  for (const k of TOUCH_KEYS) { const v = p.get(k) ?? (k === "ScCid" ? p.get("sc_click_id") : null); if (v) (t as Record<string, unknown>)[k] = v.slice(0, 200); }
  const fbp = cookie("_fbp"), fbc = cookie("_fbc"), ttp = cookie("_ttp"), ga = cookie("_ga");
  if (fbp) t.fbp = fbp;
  if (fbc) t.fbc = fbc; else if (t.fbclid) t.fbc = `fb.1.${Date.now()}.${t.fbclid}`;
  if (ttp) t.ttp = ttp;
  if (ga) t.ga = ga;
  t.landing = window.location.href.split("#")[0].slice(0, 500);
  if (document.referrer) t.referrer = document.referrer.slice(0, 500);
  t.at = Date.now();
  return t;
}

const hasSignal = (t: Touch) => PAID_KEYS.some((k) => !!t[k]);

/** Record this page view's touch: first touch is never overwritten, last touch is replaced on a new paid click / UTM. Returns both. */
export function captureTouch(force = true): Attribution {
  const now = readTouch();
  let first = readJson<Touch>(FIRST), last = readJson<Touch>(LAST);
  // Pages that are not funnel pages (the signed-in console) only record a real ad click, never an organic visit.
  if (!force && !hasSignal(now)) return { firstTouch: first ?? undefined, lastTouch: last ?? undefined };
  if (!first) { first = now; writeJson(FIRST, first); }
  if (hasSignal(now) || !last) { last = now; writeJson(LAST, last); }
  else if (last) { // refresh the browser ids (the pixel may have set _fbp after the first view) without losing the click
    last = { ...last, fbp: now.fbp ?? last.fbp, fbc: now.fbc ?? last.fbc, ttp: now.ttp ?? last.ttp, ga: now.ga ?? last.ga };
    writeJson(LAST, last);
  }
  return { firstTouch: first, lastTouch: last };
}

export const newEventId = (): string => {
  const a = new Uint8Array(16);
  if (typeof crypto !== "undefined" && crypto.getRandomValues) crypto.getRandomValues(a); else for (let i = 0; i < 16; i++) a[i] = Math.floor(Math.random() * 256);
  return "ev_" + Array.from(a, (b) => b.toString(16).padStart(2, "0")).join("");
};

interface Queued { eventId: string; payload: Record<string, unknown>; at: number }
const readOutbox = (): Queued[] => readJson<Queued[]>(OUTBOX) ?? [];
const setOutbox = (q: Queued[]) => writeJson(OUTBOX, q.slice(-20));

async function postLead(item: Queued, timeoutMs: number): Promise<boolean> {
  const ctl = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = ctl ? setTimeout(() => ctl.abort(), timeoutMs) : null;
  try {
    const res = await fetch("/api/t/lead", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...item.payload, eventId: item.eventId }), keepalive: true, signal: ctl?.signal });
    if (res.ok) return true;
    return res.status >= 400 && res.status < 500 && res.status !== 429 && res.status !== 408; // a rejected submission will never succeed: drop it
  } catch { return false; } finally { if (timer) clearTimeout(timer); }
}

/** Send a lead. It is written to the outbox first; it leaves the outbox only once the server confirmed it. */
export async function sendLead(payload: Record<string, unknown>, eventId: string = newEventId()): Promise<{ eventId: string; confirmed: boolean }> {
  const meta = (payload.sourceMeta ?? {}) as Record<string, unknown>;
  const adsAllowed = typeof window !== "undefined" && (window as unknown as { cxAdsAllowed?: boolean }).cxAdsAllowed === true;
  const item: Queued = { eventId, at: Date.now(), payload: { ...payload, sourceMeta: { ...meta, attribution: captureTouch(), eventId, adsAllowed } } };
  setOutbox([...readOutbox().filter((q) => q.eventId !== eventId), item]);
  try { sessionStorage.setItem(LAST_EVENT, eventId); } catch { /* private mode */ }
  // Before waiting: the form may move to the next page while this is still sending.
  try { window.dispatchEvent(new CustomEvent("cx:lead-sent", { detail: eventId })); } catch { /* not in a browser */ }
  let ok = await postLead(item, 8000);
  if (!ok) { await new Promise((r) => setTimeout(r, 800)); ok = await postLead(item, 8000); }
  if (ok) setOutbox(readOutbox().filter((q) => q.eventId !== eventId));
  return { eventId, confirmed: ok };
}

/** Re-send anything a previous page could not deliver (called on every page load, when the network returns, and on pagehide). */
export async function flushOutbox(): Promise<void> {
  const q = readOutbox().filter((x) => Date.now() - x.at < 7 * 86_400_000);
  if (q.length !== readOutbox().length) setOutbox(q);
  for (const item of q) if (await postLead(item, 8000)) setOutbox(readOutbox().filter((x) => x.eventId !== item.eventId));
}
export function beaconOutbox(): void {
  if (typeof navigator === "undefined" || !navigator.sendBeacon) return;
  for (const item of readOutbox()) navigator.sendBeacon("/api/t/lead", new Blob([JSON.stringify({ ...item.payload, eventId: item.eventId })], { type: "application/json" }));
}

export const lastEventId = (): string | null => { try { return sessionStorage.getItem(LAST_EVENT); } catch { return null; } };

/** Meta's standard base code for the given pixel ids: load fbevents.js once, init each pixel, one PageView. Only numeric ids are accepted. */
export function metaPixelSnippet(ids: string[]): string | null {
  const ok = ids.filter((id) => /^\d{5,20}$/.test(id));
  if (!ok.length) return null;
  const base = "!function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');";
  return base + ok.map((id) => "fbq('init','" + id + "');").join("") + "fbq('track','PageView');";
}

/** Load the Meta pixel(s) the admin enabled, unless the page already has one (the owner pasted base code in the Tracking tab). */
export async function installMetaPixels(): Promise<void> {
  const has = () => typeof (window as unknown as { fbq?: unknown }).fbq === "function";
  if (typeof window === "undefined" || has()) return;
  try {
    const r = await fetch(`/api/t/pixels?page=${encodeURIComponent(window.location.pathname)}`, { cache: "no-store" });
    const ids: string[] = r.ok ? ((await r.json()) as { meta?: string[] }).meta ?? [] : [];
    if (has()) return; // the page installed its own while we asked
    const code = metaPixelSnippet(ids);
    if (!code) return;
    const s = document.createElement("script");
    s.textContent = code;
    document.head.appendChild(s);
  } catch { /* no pixel: server-side events still go out */ }
}

type Fn = (...a: unknown[]) => void;
/** Fire whichever browser pixels are on the page with the lead's event id (server-side CAPI uses the same id, so each platform dedupes). */
export function firePixels(eventId: string): string[] {
  const w = window as unknown as Record<string, unknown>;
  const fired: string[] = [];
  try { if (typeof w.fbq === "function") { (w.fbq as Fn)("track", "Lead", {}, { eventID: eventId }); fired.push("meta"); } } catch { /* pixel blocked */ }
  try { const tt = w.ttq as { track?: Fn } | undefined; if (tt?.track) { tt.track("SubmitForm", {}, { event_id: eventId }); fired.push("tiktok"); } } catch { /* blocked */ }
  try { if (typeof w.snaptr === "function") { (w.snaptr as Fn)("track", "SIGN_UP", { client_dedup_id: eventId }); fired.push("snapchat"); } } catch { /* blocked */ }
  try { if (typeof w.pintrk === "function") { (w.pintrk as Fn)("track", "lead", { event_id: eventId }); fired.push("pinterest"); } } catch { /* blocked */ }
  try { const dl = (w.dataLayer = (w.dataLayer as unknown[]) ?? []) as unknown[]; dl.push({ event: "cluvex_lead", event_id: eventId }); } catch { /* ignore */ }
  w.cx = { ...((w.cx as object) ?? {}), lastEventId: eventId };
  return fired;
}

/** Give a pasted Meta "track" call the lead's event id so the browser event and the server event count once.
 *  fbq('track','Lead') -> fbq('track','Lead',{},{eventID:"…"}). PageView and calls that already set eventID are left alone. */
export function addEventIdToFbq(code: string, eventId: string): string {
  if (!/^[A-Za-z0-9_-]{8,80}$/.test(eventId)) return code;
  return code.replace(/fbq\(\s*(['"])track\1\s*,\s*(['"])(?!PageView)([A-Za-z]+)\2\s*(?:,\s*(\{[^{}]*\})\s*)?\)/g, (m, _q1, q2, name: string, data?: string) =>
    /eventID/.test(m) ? m : `fbq('track',${q2}${name}${q2},${data ?? "{}"},{eventID:'${eventId}'})`);
}

const TY = "cx_thankyou";
/** Keep the visitor's name / email for the thank-you page in this tab only, instead of putting them in the page URL. */
export function saveThankYou(v: { name: string; email?: string }): void { try { sessionStorage.setItem(TY, JSON.stringify(v)); } catch { /* private mode */ } }
export function readThankYou(): { name: string; email: string } | null {
  try { const v = JSON.parse(sessionStorage.getItem(TY) ?? "null") as { name?: string; email?: string } | null; return v ? { name: String(v.name ?? ""), email: String(v.email ?? "") } : null; } catch { return null; }
}

// ─── Embedded form (iframe) bridge: see public/t/embed.js ────────────────────
export const inIframe = (): boolean => { try { return typeof window !== "undefined" && window.parent !== window; } catch { return true; } };

/** The embedding page told us its URL / UTMs / click ids / pixel cookies: they describe the visit, not this iframe. */
export function applyParentContext(ctx: unknown): void {
  const c = (ctx ?? {}) as { url?: unknown; referrer?: unknown; params?: unknown; fbp?: unknown; fbc?: unknown; ttp?: unknown; ga?: unknown };
  const p = (c.params ?? {}) as Record<string, unknown>;
  const t: Touch = {};
  for (const k of TOUCH_KEYS) { const v = k === "ScCid" ? p.ScCid ?? p.sc_click_id : p[k]; if (typeof v === "string" && v) (t as Record<string, unknown>)[k] = v.slice(0, 200); }
  for (const k of ["fbp", "fbc", "ttp", "ga"] as const) if (typeof c[k] === "string" && c[k]) t[k] = (c[k] as string).slice(0, 200);
  if (!t.fbc && t.fbclid) t.fbc = `fb.1.${Date.now()}.${t.fbclid}`;
  if (typeof c.url === "string") t.landing = c.url.slice(0, 500);
  if (typeof c.referrer === "string" && c.referrer) t.referrer = c.referrer.slice(0, 500);
  t.at = Date.now();
  writeJson(LAST, hasSignal(t) || !readJson<Touch>(LAST) ? t : { ...readJson<Touch>(LAST), fbp: t.fbp, fbc: t.fbc, ttp: t.ttp, ga: t.ga, landing: t.landing });
  if (!readJson<Touch>(FIRST)) writeJson(FIRST, t);
}

/** Tell the embedding page the lead is saved (it fires its own pixels / dataLayer with this id). */
export function notifyParentLead(eventId: string): void {
  if (!inIframe()) return;
  try { window.parent.postMessage({ type: "cx:lead", eventId }, "*"); } catch { /* parent gone */ }
}
