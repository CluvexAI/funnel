// Live preview on its OWN origin. The page's scripts run for real (links, fetch, cookies of the preview origin), so the
// preview must never share an origin with the console: a project's script could then act as the signed-in reseller.
//   AI_CODING_PREVIEW_ORIGIN=https://preview.example.com   a second hostname that reaches this same server
// The proxy answers that hostname with /ai-preview/ only, and the route refuses any other hostname. A preview link holds
// no login: it is a signed, short-lived token for one project, valid only while the project still exists and the admin
// has the live preview switched on.

import { createHmac, timingSafeEqual } from "node:crypto";
import { runnerConfig } from "./config";

export const PREVIEW_PREFIX = "/ai-preview/";
export const LINK_TTL_MS = 60 * 60_000;
const ID = /^[A-Za-z0-9_-]{1,64}$/;

/** The preview origin from the environment, or null when it is missing or not a plain http(s) origin. */
export function previewOrigin(env: NodeJS.ProcessEnv = process.env): { origin: string; host: string } | null {
  const raw = (env.AI_CODING_PREVIEW_ORIGIN ?? "").trim().replace(/\/+$/, "");
  try {
    const u = new URL(raw);
    if (!/^https?:$/.test(u.protocol) || u.pathname !== "/" || u.search || u.hash || u.username || u.password) return null;
    return { origin: u.origin, host: u.host.toLowerCase() };
  } catch {
    return null;
  }
}

const b64 = (s: string | Buffer) => Buffer.from(s).toString("base64url");
const key = (secret: string) => createHmac("sha256", secret).update("ai-coding-live-preview").digest();
const mac = (body: string, secret: string) => createHmac("sha256", key(secret)).update(body).digest();

export interface PreviewClaims { ws: string; projectId: string; exp: number }

export function signPreview(claims: Omit<PreviewClaims, "exp">, now = Date.now(), ttlMs = LINK_TTL_MS): string | null {
  const cfg = runnerConfig();
  if (!cfg || !ID.test(claims.ws) || !ID.test(claims.projectId)) return null;
  const body = b64(JSON.stringify({ ...claims, exp: now + ttlMs }));
  return `${body}.${b64(mac(body, cfg.secret))}`;
}

export function verifyPreview(token: string, now = Date.now()): PreviewClaims | null {
  const cfg = runnerConfig();
  if (!cfg || typeof token !== "string" || token.length > 400) return null;
  const [body, sig, extra] = token.split(".");
  if (!body || !sig || extra !== undefined) return null;
  const want = mac(body, cfg.secret);
  let got: Buffer;
  try { got = Buffer.from(sig, "base64url"); } catch { return null; }
  if (got.length !== want.length || !timingSafeEqual(got, want)) return null;
  try {
    const c = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as Partial<PreviewClaims>;
    if (typeof c.ws !== "string" || typeof c.projectId !== "string" || typeof c.exp !== "number") return null;
    if (!ID.test(c.ws) || !ID.test(c.projectId) || c.exp < now || c.exp > now + LINK_TTL_MS + 60_000) return null;
    return { ws: c.ws, projectId: c.projectId, exp: c.exp };
  } catch {
    return null;
  }
}

/** The file to serve for a URL path under the token: "" and folders give index.html. Null for anything unsafe. */
export function previewFile(parts: string[] | undefined): string | null {
  const segs = (parts ?? []).filter((p) => p !== "");
  if (segs.some((p) => p === "." || p === ".." || p.includes("\\") || p.includes("\0") || p.startsWith(".") || p.length > 120)) return null;
  const path = segs.join("/");
  if (path.length > 300) return null;
  return !path ? "index.html" : /\.[A-Za-z0-9]{1,8}$/.test(segs[segs.length - 1]) ? path : `${path}/index.html`;
}

const TYPES: Record<string, string> = {
  html: "text/html", htm: "text/html", css: "text/css", js: "text/javascript", mjs: "text/javascript", json: "application/json",
  txt: "text/plain", svg: "image/svg+xml", xml: "application/xml", md: "text/plain", map: "application/json", webmanifest: "application/manifest+json",
};
/** Images, fonts, audio and video a page may use. Read from the runner as bytes (up to 5 MB each). */
const BINARY: Record<string, string> = {
  png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", avif: "image/avif", ico: "image/x-icon",
  woff: "font/woff", woff2: "font/woff2", ttf: "font/ttf", otf: "font/otf", mp3: "audio/mpeg", wav: "audio/wav", ogg: "audio/ogg", mp4: "video/mp4", webm: "video/webm", pdf: "application/pdf",
};
const ext = (path: string): string => (path.split(".").pop() ?? "").toLowerCase();
/** The Content-Type to serve a file as, or null when it is not a type previews serve. */
export const typeFor = (path: string): string | null => {
  const e = ext(path);
  return TYPES[e] ? `${TYPES[e]}; charset=utf-8` : BINARY[e] ?? null;
};
export const isBinary = (path: string): boolean => Object.hasOwn(BINARY, ext(path));

export const LIVE_CSP =
  "default-src 'none'; img-src 'self' data: blob: https:; media-src 'self' data: blob: https:; style-src 'self' 'unsafe-inline' https:; " +
  "font-src 'self' data: https:; script-src 'self' 'unsafe-inline' https:; connect-src 'self' https:; frame-src 'none'; " +
  "form-action 'self'; base-uri 'none'; frame-ancestors 'none'";
