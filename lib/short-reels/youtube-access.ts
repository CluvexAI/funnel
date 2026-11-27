// Short Video Reels: the YouTube cookies this server signs in with, so YouTube stops asking it to prove it is not a robot (see accessArgs in youtube.ts). One file for the whole server, managed by an admin
// only (it is a YouTube account's session): .data/tools/youtube-cookies.txt, or the file YT_COOKIES_FILE names. Only a real Netscape cookies.txt with YouTube cookies is accepted, and only the YouTube and
// Google cookies in it are kept (never another site's session). The file is never sent back to a browser.

import { existsSync } from "node:fs";
import { mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";

type Env = Record<string, string | undefined>;

/** Where the cookies are saved: YT_COOKIES_FILE when set, else .data/tools/youtube-cookies.txt. */
export const cookiesTarget = (env: Env = process.env): string => (env.YT_COOKIES_FILE ?? "").trim() || path.join(/*turbopackIgnore: true*/ process.cwd(), ".data", "tools", "youtube-cookies.txt");

const KEEP = /(^|\.)(youtube\.com|google\.com)$/i;
/** Cookies only a signed-in session has. */
const SIGNED_IN = /^(SID|HSID|SSID|APISID|SAPISID|LOGIN_INFO|__Secure-1PSID|__Secure-3PSID|__Secure-1PAPISID|__Secure-3PAPISID)$/;
export const MAX_BYTES = 1_000_000;

export type Checked = { ok: true; text: string; count: number; signedIn: boolean } | { ok: false; error: string };

/** Reads a cookies.txt the admin gave: Netscape format (seven tab-separated fields per cookie). Keeps the YouTube and Google cookies only. */
export function checkCookies(raw: unknown, now = Date.now()): Checked {
  if (typeof raw !== "string" || !raw.trim()) return { ok: false, error: "Choose the cookies.txt file you exported." };
  if (raw.length > MAX_BYTES) return { ok: false, error: "That file is too large to be a cookies.txt file." };
  const kept: string[] = [];
  let signedIn = false, expired = 0;
  for (const line0 of raw.replace(/^﻿/, "").split(/\r?\n/)) {
    const line = line0.startsWith("#HttpOnly_") ? line0.slice(10) : line0;
    if (!line.trim() || line.startsWith("#")) continue;
    const f = line.split("\t");
    if (f.length < 7) continue;
    const [domain, sub, , secure, expires, name] = f;
    if (!KEEP.test(domain.replace(/^\./, "")) || !/^(TRUE|FALSE)$/i.test(sub) || !/^(TRUE|FALSE)$/i.test(secure) || !/^\d+$/.test(expires) || !name || /[\r\n]/.test(line)) continue;
    const exp = Number(expires);
    if (exp !== 0 && exp * 1000 < now) { expired++; continue; }
    kept.push(line0);
    if (/(^|\.)youtube\.com$/i.test(domain.replace(/^\./, "")) && SIGNED_IN.test(name)) signedIn = true;
  }
  if (!kept.some((l) => /youtube\.com\t/i.test(l))) {
    if (/^\s*[[{]/.test(raw)) return { ok: false, error: "That is a JSON export. Export the cookies in Netscape format (cookies.txt) instead." };
    return { ok: false, error: expired ? "Every YouTube cookie in that file has expired. Export them again." : "That file has no YouTube cookies. Open youtube.com while signed in, then export cookies.txt from that tab." };
  }
  return { ok: true, text: `# Netscape HTTP Cookie File\n# Saved by Short Video Reels for yt-dlp. YouTube and Google cookies only.\n${kept.join("\n")}\n`, count: kept.length, signedIn };
}

export interface AccessStatus { cookies: boolean; signedIn: boolean; savedAt: number | null; proxy: boolean; browser: string }

export async function accessStatus(env: Env = process.env): Promise<AccessStatus> {
  const file = cookiesTarget(env);
  let savedAt: number | null = null, signedIn = false;
  if (existsSync(/*turbopackIgnore: true*/ file)) {
    savedAt = (await stat(/*turbopackIgnore: true*/ file)).mtimeMs;
    signedIn = (await readFile(/*turbopackIgnore: true*/ file, "utf8").catch(() => "")).split(/\r?\n/).some((l) => { const f = l.replace(/^#HttpOnly_/, "").split("\t"); return f.length >= 7 && /youtube\.com$/i.test(f[0]) && SIGNED_IN.test(f[5]); });
  }
  return { cookies: savedAt !== null, signedIn, savedAt, proxy: !!(env.YT_PROXY ?? "").trim(), browser: (env.YT_COOKIES_FROM_BROWSER ?? "").trim() };
}

export async function saveCookies(raw: unknown, env: Env = process.env): Promise<Checked> {
  const c = checkCookies(raw);
  if (!c.ok) return c;
  const file = cookiesTarget(env);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(/*turbopackIgnore: true*/ file, c.text, { encoding: "utf8", mode: 0o600 });
  return c;
}

export async function removeCookies(env: Env = process.env): Promise<void> {
  await rm(/*turbopackIgnore: true*/ cookiesTarget(env), { force: true });
}
