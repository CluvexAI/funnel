// AI Video Creation: the rules for forwarding a browser request under /ai-video/studio to the Open-Higgsfield studio. Pure functions, no network.
//   - the studio has no sign-in and one shared workspace, so Cluvex is its only gate: the target is built from the server's own address, never from the request;
//   - the browser's cookies (the Cluvex session!) never reach the studio, only its language cookie;
//   - resellers cannot reach the provider settings or the calls that change provider keys and models.

import { STUDIO_BASE } from "./studio";

const SAFE = new Set(["GET", "HEAD", "OPTIONS"]);

export type Target = { ok: true; url: URL; rest: string } | { ok: false };

/** The studio URL for a browser path under /ai-video/studio, or not ok when it would leave the studio's own pages. */
export function studioTarget(pathname: string, search: string, origin: string): Target {
  let url: URL;
  try { url = new URL(`${pathname}${search}`, origin); } catch { return { ok: false }; }
  if (url.origin !== origin) return { ok: false };
  if (url.pathname !== STUDIO_BASE && !url.pathname.startsWith(`${STUDIO_BASE}/`)) return { ok: false };
  return { ok: true, url, rest: url.pathname.slice(STUDIO_BASE.length) || "/" };
}

/** Paths nobody reaches through Cluvex: the studio's own scheduler and workflow hooks. */
export const isInternal = (rest: string) => /^\/api\/internal(?:\/|$)/.test(rest) || /^\/\.well-known(?:\/|$)/.test(rest);

/** What only an admin may do: open the provider settings, read or change provider connections, change the model catalogue. */
export function adminOnly(method: string, rest: string): boolean {
  if (/^\/(?:[A-Za-z]{2,3}(?:-[A-Za-z0-9]+)?\/)?settings(?:\/|$)/.test(rest)) return true;
  if (/^\/api\/providers(?:\/|$)/.test(rest)) return true;
  if (/^\/api\/catalog(?:\/|$)/.test(rest)) return !SAFE.has(method.toUpperCase());
  return false;
}

const PASS_REQUEST = ["accept", "accept-language", "content-type", "content-length", "range", "if-none-match", "if-modified-since", "user-agent"];

/** The headers the studio gets: a short list from the browser, the private token, and its own origin as the Origin of a change (its same-origin check). */
export function forwardHeaders(incoming: Headers, token: string, studioOrigin: string): Headers {
  const out = new Headers();
  for (const name of PASS_REQUEST) { const v = incoming.get(name); if (v !== null) out.set(name, v); }
  const locale = /(?:^|;\s*)NEXT_LOCALE=([A-Za-z-]{2,8})(?:;|$)/.exec(incoming.get("cookie") ?? "");
  if (locale) out.set("cookie", `NEXT_LOCALE=${locale[1]}`);
  out.set("x-cluvex-studio-token", token);
  out.set("origin", studioOrigin);
  return out;
}

/** A browser change request must come from Cluvex's own pages (same host as the request). */
export function sameSiteChange(method: string, origin: string | null, host: string | null): boolean {
  if (SAFE.has(method.toUpperCase())) return true;
  if (!origin || !host) return false;
  try { return new URL(origin).host === host; } catch { return false; }
}

/** Providers are connected by the admin, in the admin's session. A reseller's studio pages hide every link to the provider settings (the Providers button, "Connect a provider", "Manage providers"); the server refuses the page too (adminOnly). */
export const HIDE_PROVIDERS_STYLE = '<style id="cluvex-hide-providers">a[href*="/settings"]{display:none!important}</style>';

/** The studio page with the provider links hidden: the style goes at the end of <head> (a page without a <head> is left as it is). */
export function hideProviderLinks(html: string): string {
  const at = html.search(/<\/head>/i);
  return at < 0 ? html : `${html.slice(0, at)}${HIDE_PROVIDERS_STYLE}${html.slice(at)}`;
}

const DROP_RESPONSE = new Set(["content-encoding", "content-length", "transfer-encoding", "connection", "keep-alive", "set-cookie"]);

/** The studio's answer headers for the browser (the body is already decoded by fetch). Redirects to the studio's own address point back to Cluvex's. */
export function answerHeaders(upstream: Headers, studioOrigin: string, publicOrigin: string): Headers {
  const out = new Headers();
  // The studio is a Next app: its internal x-middleware-* / x-nextjs-* headers mean something to Next, and a route handler that returns one is an error.
  upstream.forEach((value, name) => { const n = name.toLowerCase(); if (!DROP_RESPONSE.has(n) && !n.startsWith("x-middleware-") && !n.startsWith("x-nextjs-")) out.set(name, value); });
  const loc = upstream.get("location");
  if (loc) out.set("location", loc.startsWith(studioOrigin) ? `${publicOrigin}${loc.slice(studioOrigin.length)}` : loc);
  for (const c of upstream.getSetCookie?.() ?? []) out.append("set-cookie", c);
  return out;
}

/** True for a page the browser is opening (so it should get a page, not JSON). */
export function wantsPage(method: string, accept: string | null): boolean {
  return method.toUpperCase() === "GET" && /\btext\/html\b/i.test(accept ?? "");
}

/** What a person sees while the studio is starting: a plain page that looks again every few seconds, never the raw error code. No script, so no page rule can block it. */
export function startingPage(): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="refresh" content="4"><title>AI Video Creation</title>
<style>html,body{height:100%;margin:0}body{display:grid;place-items:center;background:#0b0b0f;color:#e8e8ee;font:15px/1.6 system-ui,Segoe UI,sans-serif}main{text-align:center;max-width:26rem;padding:1.5rem}.dot{width:2.2rem;height:2.2rem;margin:0 auto 1.1rem;border-radius:50%;border:3px solid rgba(255,255,255,.15);border-top-color:#ec4899;animation:s 1s linear infinite}@keyframes s{to{transform:rotate(360deg)}}h1{font-size:1.15rem;margin:0 0 .4rem}p{margin:0;color:#9a9aa8;font-size:.9rem}</style></head>
<body><main role="status" aria-live="polite"><div class="dot" aria-hidden="true"></div><h1>Getting AI Video Creation ready</h1><p>This takes a few minutes the first time. This page opens the studio by itself as soon as it is ready.</p></main></body></html>`;
}
