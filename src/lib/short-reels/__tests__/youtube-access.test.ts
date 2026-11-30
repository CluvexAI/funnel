// Short Video Reels: the YouTube cookies an admin adds so this server gets past YouTube's robot check. Files go to a temp folder.
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { accessStatus, checkCookies, removeCookies, saveCookies } from "../youtube-access";
import { accessArgs } from "../youtube";

const dir = mkdtempSync(path.join(tmpdir(), "sr-ytc-"));
const env = { YT_COOKIES_FILE: path.join(dir, "tools", "youtube-cookies.txt") };
const future = Math.floor(Date.now() / 1000) + 365 * 86400;
const line = (domain: string, name: string, expires = future) => [domain, "TRUE", "/", "TRUE", String(expires), name, "value-123"].join("\t");
const FILE = ["# Netscape HTTP Cookie File", line(".youtube.com", "VISITOR_INFO1_LIVE"), `#HttpOnly_${line(".youtube.com", "__Secure-3PSID")}`, line(".youtube.com", "LOGIN_INFO"), line(".google.com", "SID"), line(".bank.example", "session"), line(".youtube.com", "OLD", 1000)].join("\n");

describe("checking a cookies.txt", () => {
  it("keeps the YouTube and Google cookies only, drops expired ones, and sees a signed-in session", () => {
    const c = checkCookies(FILE);
    expect(c).toMatchObject({ ok: true, count: 4, signedIn: true });
    if (!c.ok) return;
    expect(c.text).not.toContain("bank.example");
    expect(c.text).not.toContain("OLD");
    expect(c.text).toContain("#HttpOnly_.youtube.com");
    expect(c.text.startsWith("# Netscape HTTP Cookie File")).toBe(true);
  });

  it("says what is wrong with anything else", () => {
    expect(checkCookies("")).toMatchObject({ ok: false, error: expect.stringContaining("Choose") });
    expect(checkCookies('[{"domain":".youtube.com","name":"SID"}]')).toMatchObject({ ok: false, error: expect.stringContaining("Netscape") });
    expect(checkCookies(line(".google.com", "SID"))).toMatchObject({ ok: false, error: expect.stringContaining("no YouTube cookies") });
    expect(checkCookies(line(".youtube.com", "SID", 1000))).toMatchObject({ ok: false, error: expect.stringContaining("expired") });
    expect(checkCookies("x".repeat(1_000_001))).toMatchObject({ ok: false, error: expect.stringContaining("too large") });
    expect(checkCookies(line(".youtube.com", "PREF"))).toMatchObject({ ok: true, signedIn: false });
  });
});

describe("saving and removing the server's YouTube cookies", () => {
  it("saves them where yt-dlp reads them, reports the status without the cookies, and removes them", async () => {
    expect(await accessStatus(env)).toMatchObject({ cookies: false, signedIn: false, savedAt: null });
    expect(await saveCookies(FILE, env)).toMatchObject({ ok: true, signedIn: true });
    expect(readFileSync(env.YT_COOKIES_FILE, "utf8")).toContain("LOGIN_INFO");
    expect(accessArgs(env)).toEqual(["--cookies", env.YT_COOKIES_FILE]);
    const st = await accessStatus(env);
    expect(st).toMatchObject({ cookies: true, signedIn: true });
    expect(JSON.stringify(st)).not.toContain("value-123");
    await removeCookies(env);
    expect(existsSync(env.YT_COOKIES_FILE)).toBe(false);
    expect(accessArgs(env)).toEqual([]);
  });

  it("keeps the file it had when a bad one is given", async () => {
    await saveCookies(FILE, env);
    expect(await saveCookies("not cookies", env)).toMatchObject({ ok: false });
    expect(readFileSync(env.YT_COOKIES_FILE, "utf8")).toContain("LOGIN_INFO");
  });
});
