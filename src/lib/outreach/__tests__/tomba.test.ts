// Tomba as the fallback email finder. No network and no credits: fetch, DNS and the mail server are stubbed.
import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const dir = mkdtempSync(path.join(os.tmpdir(), "outreach-tomba-"));
process.env.OUTREACH_STORE_PATH = path.join(dir, "o.json");

const T = await import("../tomba");
const S = await import("../service");
const { load } = await import("../store");

const ENV = { TOMBA_API_KEY: "ta_test_key", TOMBA_API_SECRET: "ts_test_secret" } as unknown as NodeJS.ProcessEnv;
const reply = (status: number, body: unknown = {}) => (async () => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } })) as unknown as typeof fetch;
const found = (email: string, score = 90, extra: Record<string, unknown> = {}) => reply(200, { data: { email, score, accept_all: false, sources: [{}, {}], ...extra } });
const mx = async () => true as boolean | null;

describe("tombaConfig", () => {
  it("needs both the key and the secret", () => {
    expect(T.tombaConfig({} as NodeJS.ProcessEnv)).toBeNull();
    expect(T.tombaConfig({ TOMBA_API_KEY: "k" } as unknown as NodeJS.ProcessEnv)).toBeNull();
    expect(T.tombaConfig(ENV)).toEqual({ key: "ta_test_key", secret: "ts_test_secret" });
  });
});

describe("tombaFind", () => {
  it("sends the key and secret as headers (never in the address) with the name and website", async () => {
    let seen: { url: string; headers: Record<string, string> } | null = null;
    const spy = (async (u: URL, init: RequestInit) => { seen = { url: String(u), headers: init.headers as Record<string, string> }; return new Response(JSON.stringify({ data: { email: "asha.rao@optym.com", score: 92 } })); }) as unknown as typeof fetch;
    const r = await T.tombaFind("Asha", "Rao", "Optym.com", { env: ENV, fetchImpl: spy });
    expect(r).toEqual({ ok: true, hit: { email: "asha.rao@optym.com", score: 92, acceptAll: false, sources: 0 } });
    expect(seen!.url).toContain("https://api.tomba.io/v1/email-finder?");
    expect(seen!.url).toContain("domain=optym.com");
    expect(seen!.url).toContain("first_name=Asha");
    expect(seen!.url).toContain("last_name=Rao");
    expect(seen!.url).not.toContain("ta_test_key");
    expect(seen!.url).not.toContain("ts_test_secret");
    expect(seen!.headers).toMatchObject({ "X-Tomba-Key": "ta_test_key", "X-Tomba-Secret": "ts_test_secret" });
  });

  it("treats an empty answer as nothing found, not an error", async () => {
    expect(await T.tombaFind("A", "B", "x.com", { env: ENV, fetchImpl: reply(200, { data: { email: null, score: 0 } }) })).toEqual({ ok: true, hit: null });
    expect(await T.tombaFind("A", "B", "x.com", { env: ENV, fetchImpl: reply(404) })).toEqual({ ok: true, hit: null });
    expect(await T.tombaFind("A", "B", "x.com", { env: ENV, fetchImpl: reply(200, { data: { email: "not-an-address", score: 99 } }) })).toEqual({ ok: true, hit: null });
  });

  it("says plainly when the key is refused, credits run out or the rate limit is hit, and tells the caller to stop", async () => {
    const stop = async (status: number) => T.tombaFind("A", "B", "x.com", { env: ENV, fetchImpl: reply(status) });
    expect(await stop(401)).toMatchObject({ ok: false, stop: true, error: "Tomba refused the API key or secret." });
    expect(await stop(403)).toMatchObject({ ok: false, stop: true });
    expect(await stop(402)).toMatchObject({ ok: false, stop: true, error: "Tomba has no credits left." });
    expect(await stop(429)).toMatchObject({ ok: false, stop: true });
    expect(await stop(500)).toMatchObject({ ok: false, stop: false });
  });

  it("never throws or leaks the key when the network fails", async () => {
    const boom = (async () => { throw new Error("connect ECONNREFUSED ta_test_key"); }) as unknown as typeof fetch;
    const r = await T.tombaFind("A", "B", "x.com", { env: ENV, fetchImpl: boom });
    expect(r).toMatchObject({ ok: false, stop: false });
    expect(JSON.stringify(r)).not.toContain("ta_test_key");
  });

  it("is a quiet no-op when Tomba is not set up", async () => {
    expect(await T.tombaFind("A", "B", "x.com", { env: {} as NodeJS.ProcessEnv, fetchImpl: reply(200) })).toMatchObject({ ok: false, stop: true });
  });
});

describe("tombaFallback", () => {
  it("saves a Tomba address as guessed when this server cannot run a mailbox check", async () => {
    const r = await T.tombaFallback("Asha", "Rao", "optym.com", { env: ENV, fetchImpl: found("asha@optym.com", 88) });
    expect(r.found).toMatchObject({ email: "asha@optym.com", status: "guessed" });
    expect(r.found!.note).toContain("score 88");
    expect(r.found!.note).toContain("Verify emails");
  });

  it("ignores a weak match", async () => {
    expect((await T.tombaFallback("A", "B", "x.com", { env: ENV, fetchImpl: found("a@x.com", 20) })).found).toBeNull();
  });

  it("marks an accept-all domain as catch-all", async () => {
    expect((await T.tombaFallback("A", "B", "x.com", { env: ENV, fetchImpl: found("a@x.com", 90, { accept_all: true }) })).found?.status).toBe("catch_all");
  });

  it("uses the mailbox check when allowed: accepted is valid, refused is dropped", async () => {
    const accept = async (_d: string, rcpt: string) => (rcpt.startsWith("zz") ? "reject" : "accept") as "accept" | "reject";
    const refuse = async () => "reject" as const;
    expect((await T.tombaFallback("A", "B", "x.com", { env: ENV, fetchImpl: found("a@x.com"), mx, probe: accept })).found?.status).toBe("valid");
    expect((await T.tombaFallback("A", "B", "x.com", { env: ENV, fetchImpl: found("a@x.com"), mx, probe: refuse })).found).toBeNull();
  });

  it("passes the stop signal and reason up", async () => {
    expect(await T.tombaFallback("A", "B", "x.com", { env: ENV, fetchImpl: reply(402) })).toEqual({ found: null, error: "Tomba has no credits left.", stop: true });
  });
});

describe("findEmails asks Tomba only when nothing was confirmed", () => {
  const listId = (S.createList("From LinkedIn") as { id: string }).id;
  S.importProspects({
    listId,
    csv: "first name,last name,company,linkedin\nAsha,Rao,Optym,https://www.linkedin.com/in/asha\nVik,Shah,Zed,https://www.linkedin.com/in/vik\nMeera,Das,Qux,https://www.linkedin.com/in/meera\n",
    basis: "consent",
  });
  for (const p of load().prospects.filter((x) => x.listId === listId)) {
    p.domain = { Optym: "optym.com", Zed: "zed.com", Qux: "qux.com" }[p.company]!;
  }
  const mine = () => load().prospects.filter((x) => x.listId === listId);

  it("fills in the people the built-in finder could only guess, and counts them", async () => {
    const asked: string[] = [];
    const tomba = (async (first: string) => { asked.push(first); return first === "Asha" ? { found: { email: "asha.rao@optym.com", status: "guessed" as const, note: "Tomba found it." }, error: "", stop: false } : { found: null, error: "", stop: false }; }) as unknown as typeof T.tombaFallback;
    // "tried" is read from the store, so write the domains the test set into it first.
    const { mutate } = await import("../store");
    mutate((db) => { for (const p of db.prospects.filter((x) => x.listId === listId)) p.domain = { Optym: "optym.com", Zed: "zed.com", Qux: "qux.com" }[p.company]!; });
    const r = await S.findEmails(mine().map((p) => p.id), mx, undefined, async () => ({ site: null, searched: true, why: "" }), tomba);
    expect(asked.sort()).toEqual(["Asha", "Meera", "Vik"]); // no mailbox check here, so none was "valid": Tomba is asked for all three
    expect(r.viaTomba).toBe(1);
    expect(mine().find((p) => p.firstName === "Asha")!.emailNote).toBe("Tomba found it.");
  });

  it("stops asking once Tomba refuses the key, and says why", async () => {
    const { mutate } = await import("../store");
    mutate((db) => { for (const p of db.prospects.filter((x) => x.listId === listId)) { p.email = ""; p.emailStatus = "unknown"; } });
    let calls = 0;
    const tomba = (async () => { calls++; return { found: null, error: "Tomba refused the API key or secret.", stop: true }; }) as unknown as typeof T.tombaFallback;
    const r = await S.findEmails(mine().map((p) => p.id), mx, undefined, async () => ({ site: null, searched: true, why: "" }), tomba);
    expect(calls).toBe(1);
    expect(r.tombaNote).toBe("Tomba refused the API key or secret.");
  });

  it("makes no Tomba call at all when it is not set up", async () => {
    const { mutate } = await import("../store");
    mutate((db) => { for (const p of db.prospects.filter((x) => x.listId === listId)) { p.email = ""; p.emailStatus = "unknown"; } });
    const r = await S.findEmails(mine().map((p) => p.id), mx, undefined, async () => ({ site: null, searched: true, why: "" }), null);
    expect(r).toMatchObject({ viaTomba: 0, tombaNote: "" });
  });
});
