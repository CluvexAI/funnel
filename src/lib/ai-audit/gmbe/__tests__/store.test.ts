// The stored GMB Everywhere connection: the sign-in handshake, one-time state, encrypted tokens, refresh and disconnect.

import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const meta = { authorization_endpoint: "https://mcp.gmbeverywhere.com/oauth/authorize", token_endpoint: "https://mcp.gmbeverywhere.com/oauth/token", registration_endpoint: "https://mcp.gmbeverywhere.com/oauth/register" };
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json" } });
const REDIRECT = "http://localhost:3000/api/ai-audit/gmb-everywhere/callback";

// Loading the module fresh is slow on a busy machine; the default 10 seconds for a setup hook is not always enough.
vi.setConfig({ hookTimeout: 120_000, testTimeout: 120_000 });

let file = "";
async function fresh() {
  vi.resetModules();
  file = join(mkdtempSync(join(tmpdir(), "gmbe-")), "store.json");
  process.env.GMB_EVERYWHERE_STORE_PATH = file;
  return import("../store");
}
function server(tokenAnswer: () => Response = () => json({ access_token: "ACCESS1", refresh_token: "REFRESH1", expires_in: 3600 })) {
  const calls: string[] = [];
  const f = (async (url: string) => {
    const u = String(url); calls.push(u.replace("https://mcp.gmbeverywhere.com", ""));
    if (u.includes("/.well-known/")) return json(meta);
    if (u.endsWith("/register")) return json({ client_id: "client-1" });
    return tokenAnswer();
  }) as typeof fetch;
  return { f, calls };
}

describe("GMB Everywhere connection", () => {
  let m: Awaited<ReturnType<typeof fresh>>;
  beforeEach(async () => { m = await fresh(); });

  it("starts not connected", async () => {
    expect(m.status()).toMatchObject({ connected: false, tools: [] });
    expect(await m.accessToken(server().f)).toBeNull();
  });

  it("connects with the state it started, encrypts the tokens, and a state works once", async () => {
    const { f, calls } = server();
    const url = new URL(await m.beginConnect(REDIRECT, f, 1000));
    const state = url.searchParams.get("state")!;
    expect(calls).toContain("/oauth/register");
    expect(await m.finishConnect("wrong", "code", f, 2000)).toMatchObject({ ok: false });
    expect(await m.finishConnect(state, "code", f, 2000)).toEqual({ ok: true });
    expect(await m.finishConnect(state, "code", f, 3000)).toMatchObject({ ok: false });
    expect(m.status().connected).toBe(true);
    expect(await m.accessToken(f, 3000)).toBe("ACCESS1");
    expect(readFileSync(file, "utf8")).not.toContain("ACCESS1");
    expect(JSON.stringify(m.status())).not.toMatch(/ACCESS1|REFRESH1/);
  });

  it("refuses a sign-in that took longer than ten minutes", async () => {
    const { f } = server();
    const state = new URL(await m.beginConnect(REDIRECT, f, 0)).searchParams.get("state")!;
    expect(await m.finishConnect(state, "code", f, 11 * 60_000)).toMatchObject({ ok: false });
  });

  it("registers the app only once per redirect address", async () => {
    const { f, calls } = server();
    await m.beginConnect(REDIRECT, f, 1);
    await m.beginConnect(REDIRECT, f, 2);
    expect(calls.filter((c) => c === "/oauth/register")).toHaveLength(1);
    await m.beginConnect("https://app.example.com/api/ai-audit/gmb-everywhere/callback", f, 3);
    expect(calls.filter((c) => c === "/oauth/register")).toHaveLength(2);
  });

  it("refreshes an expiring token, and forgets the connection when the refresh is refused for good", async () => {
    let answer: () => Response = () => json({ access_token: "ACCESS1", refresh_token: "REFRESH1", expires_in: 100 });
    const { f } = server(() => answer());
    const state = new URL(await m.beginConnect(REDIRECT, f, 0)).searchParams.get("state")!;
    await m.finishConnect(state, "code", f, 0);
    answer = () => json({ access_token: "ACCESS2", expires_in: 3600 });
    expect(await m.accessToken(f, 200_000)).toBe("ACCESS2");
    expect(await m.accessToken(f, 210_000)).toBe("ACCESS2");
    answer = () => json({ error: "invalid_grant" }, 400);
    expect(await m.accessToken(f, 10_000_000)).toBeNull();
    expect(m.status().connected).toBe(false);
  });

  it("keeps the connection when GMB Everywhere is only unreachable for a moment", async () => {
    let answer: () => Response = () => json({ access_token: "ACCESS1", refresh_token: "REFRESH1", expires_in: 100 });
    const { f } = server(() => answer());
    const state = new URL(await m.beginConnect(REDIRECT, f, 0)).searchParams.get("state")!;
    await m.finishConnect(state, "code", f, 0);
    answer = () => json({}, 503);
    expect(await m.accessToken(f, 200_000)).toBeNull();
    expect(m.status().connected).toBe(true);
  });

  it("is one connection for the whole platform: what the admin saved is what a reseller's audits use", async () => {
    const wc = await import("@/lib/workspace-context");
    const { f } = server();
    const state = new URL(await m.beginConnect(REDIRECT, f, 0)).searchParams.get("state")!;
    await m.finishConnect(state, "code", f, 0); // the admin signs in, in the agency's workspace
    const seen = await wc.runInWorkspace("rs-1", async () => ({ status: m.status(), token: await m.accessToken(f, 1000) }));
    expect(seen.status.connected).toBe(true);
    expect(seen.token).toBe("ACCESS1");
    const other = await wc.runInWorkspace("rs-2", async () => m.status());
    expect(other.connected).toBe(true);
  });

  it("keeps the browser's web-app sign-in encrypted, for every workspace, until the connection is removed", async () => {
    const wc = await import("@/lib/workspace-context");
    const session = { cookies: [{ name: "sid", value: "SECRET-COOKIE-VALUE", domain: ".gmbeverywhere.com", path: "/", expires: -1, httpOnly: true, secure: true, sameSite: "Lax" as const }], origins: [{ origin: "https://app.gmbeverywhere.com", localStorage: [{ name: "token", value: "SECRET-LOCAL-VALUE" }] }] };
    expect(m.status().appSignedIn).toBe(false);
    expect(m.loadAppSession()).toBeNull();
    m.saveAppSession(session);
    const raw = readFileSync(file, "utf8");
    expect(raw).not.toContain("SECRET-COOKIE-VALUE");
    expect(raw).not.toContain("SECRET-LOCAL-VALUE");
    expect(m.status().appSignedIn).toBe(true);
    expect(JSON.stringify(m.status())).not.toContain("SECRET");
    expect(await wc.runInWorkspace("rs-1", async () => m.loadAppSession())).toEqual(session);
    m.disconnect();
    expect(m.loadAppSession()).toBeNull();
    expect(m.status().appSignedIn).toBe(false);
  });

  it("disconnects and forgets the tools", async () => {
    const { f } = server();
    const state = new URL(await m.beginConnect(REDIRECT, f, 0)).searchParams.get("state")!;
    await m.finishConnect(state, "code", f, 0);
    m.saveTools([{ name: "audit", description: "d", readOnly: true, required: [], schema: {} }]);
    expect(m.status().tools).toHaveLength(1);
    m.disconnect();
    expect(m.status()).toMatchObject({ connected: false, tools: [] });
  });
});
