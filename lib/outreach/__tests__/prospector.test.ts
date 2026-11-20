// The Snov-style prospector pieces: the email finder (patterns, MX, SMTP probe, catch-all), the phone provider, reveal with credits,
// the daily AI-search counter, opt-out that erases, and CSV export. A local fake mail server stands in for port 25; no real network.
import { mkdtempSync } from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";

const dir = mkdtempSync(path.join(os.tmpdir(), "outreach-p-"));
process.env.OUTREACH_STORE_PATH = path.join(dir, "o.json");
process.env.OUTREACH_STORE_PATH_RS_1 = path.join(dir, "o1.json");
process.env.OUTREACH_STORE_PATH_RS_2 = path.join(dir, "o2.json");
process.env.OUTREACH_AI_SEARCHES_PER_DAY = "1";

const asked = { json: null as Record<string, unknown> | null };
vi.mock("../lmstudio", async (orig) => ({ ...(await orig<typeof import("../lmstudio")>()), askLmStudio: async () => ({ json: asked.json, engine: asked.json ? "lmstudio" : "builtin", why: "LM Studio is off." }) }));

const V = await import("../verify");
const P = await import("../smtp-probe");
const Ph = await import("../phone");
const LI = await import("../linkedin");
const L = await import("../linkedin-db");
const X = await import("../extras");
const S = await import("../service");
const { runInWorkspace } = await import("@/lib/workspace-context");

// ── a tiny SMTP server: addresses starting "ok" are accepted, "no" refused, "slow" greylisted, and "anyone@catchall.test" style domains accept all
const servers: net.Server[] = [];
function fakeSmtp(rule: (rcpt: string) => number, opts: { multiline?: boolean; badGreeting?: boolean } = {}): Promise<number> {
  return new Promise((resolve) => {
    const srv = net.createServer((sock) => {
      sock.write(opts.badGreeting ? "554 go away\r\n" : "220 fake ESMTP\r\n");
      let buf = "";
      sock.on("data", (d) => {
        buf += d.toString();
        for (;;) {
          const i = buf.indexOf("\r\n");
          if (i < 0) return;
          const line = buf.slice(0, i); buf = buf.slice(i + 2);
          if (/^EHLO/i.test(line)) sock.write(opts.multiline ? "250-fake\r\n250-PIPELINING\r\n250 SIZE 100\r\n" : "250 fake\r\n");
          else if (/^MAIL FROM/i.test(line)) sock.write("250 ok\r\n");
          else if (/^RCPT TO:<(.+)>/i.test(line)) sock.write(`${rule(/^RCPT TO:<(.+)>/i.exec(line)![1])} reply\r\n`);
          else if (/^QUIT/i.test(line)) { sock.end("221 bye\r\n"); }
        }
      });
      sock.on("error", () => undefined);
    });
    servers.push(srv);
    srv.listen(0, "127.0.0.1", () => resolve((srv.address() as net.AddressInfo).port));
  });
}
afterAll(() => { for (const s of servers) s.close(); });

describe("address patterns", () => {
  it("follow the plan's order and strip accents and punctuation", () => {
    expect(V.guessEmails("Ann", "Lee", "co.test")).toEqual(["ann.lee@co.test", "annlee@co.test", "alee@co.test", "ann@co.test", "ann_lee@co.test", "lee.ann@co.test", "a.lee@co.test", "annl@co.test", "leea@co.test", "lee@co.test"]);
    expect(V.guessEmails("José", "O'Neil-Smith", "co.test")[0]).toBe("jose.oneilsmith@co.test");
    expect(V.guessEmails("Cher", "", "co.test")).toEqual(["cher@co.test"]);
    expect(V.guessEmails("", "Lee", "co.test")).toEqual([]);
  });
});

describe("the SMTP probe", () => {
  const rule = (r: string) => (r.startsWith("ok") ? 250 : r.startsWith("no") ? 550 : r.startsWith("slow") ? 451 : 550);
  it("accepts, refuses, greylists, and copes with a multi-line greeting", async () => {
    const port = await fakeSmtp(rule, { multiline: true });
    expect(await P.rcptConversation("127.0.0.1", port, "ok@x.test")).toBe("accept");
    expect(await P.rcptConversation("127.0.0.1", port, "no@x.test")).toBe("reject");
    expect(await P.rcptConversation("127.0.0.1", port, "slow@x.test")).toBe("unknown");
  });
  it("says unknown when the server is closed, unfriendly or silent", async () => {
    expect(await P.rcptConversation("127.0.0.1", 1, "ok@x.test", { timeoutMs: 500 })).toBe("unknown");
    expect(await P.rcptConversation("127.0.0.1", await fakeSmtp(rule, { badGreeting: true }), "ok@x.test")).toBe("unknown");
    const silent = await new Promise<number>((r) => { const s = net.createServer(() => undefined); servers.push(s); s.listen(0, "127.0.0.1", () => r((s.address() as net.AddressInfo).port)); });
    expect(await P.rcptConversation("127.0.0.1", silent, "ok@x.test", { timeoutMs: 300 })).toBe("unknown");
  });
  it("is off unless switched on", async () => {
    expect(P.probeEnabled()).toBe(false);
    expect(await P.mxProbe("example.com", "a@example.com")).toBe("unknown");
  });
});

describe("the email finder", () => {
  const mx = async () => true as boolean | null;
  const accept = (ok: string[]): import("../verify").ProbeFn => async (_d, rcpt) => (rcpt.startsWith("zz") ? "reject" : ok.includes(rcpt) ? "accept" : "reject");

  it("returns the first candidate the mail server accepts, as valid", async () => {
    const r = await V.findVerified("Ann", "Lee", "co.test", { mx, probe: accept(["alee@co.test"]) });
    expect(r.found).toMatchObject({ email: "alee@co.test", status: "valid" });
    expect(r.found!.alternatives).not.toContain("alee@co.test");
  });
  it("calls a domain that accepts a random address catch-all, and says so", async () => {
    const r = await V.findVerified("Ann", "Lee", "co.test", { mx, probe: async () => "accept" });
    expect(r.found).toMatchObject({ email: "ann.lee@co.test", status: "catch_all" });
  });
  it("is honest when the server can't be asked, and when it refuses every pattern", async () => {
    expect((await V.findVerified("Ann", "Lee", "co.test", { mx, probe: async () => "unknown" })).found).toMatchObject({ status: "unknown" });
    const none = await V.findVerified("Ann", "Lee", "co.test", { mx, probe: accept([]) });
    expect(none.found).toBeNull();
    expect(none.note).toMatch(/None of the common/);
    const some = await V.findVerified("Ann", "Lee", "co.test", { mx, probe: async (_d, r) => (r.startsWith("zz") ? "reject" : r.startsWith("ann.lee") ? "unknown" : "reject") });
    expect(some.found).toMatchObject({ status: "unknown" });
  });
  it("without a probe it only guesses; with no mail servers or no name it finds nothing", async () => {
    expect((await V.findVerified("Ann", "Lee", "co.test", { mx })).found).toMatchObject({ status: "guessed", email: "ann.lee@co.test" });
    expect((await V.findVerified("Ann", "Lee", "gone.test", { mx: async () => false })).found).toBeNull();
    expect((await V.findVerified("", "Lee", "co.test", { mx })).found).toBeNull();
    expect((await V.findVerified("Ann", "Lee", "https://www.co.test/about", { mx })).found!.email).toBe("ann.lee@co.test");
  });
  it("talks to a real (fake) mail server end to end", async () => {
    const port = await fakeSmtp((r) => (r.startsWith("zz") ? 550 : r === "alee@fake.test" ? 250 : 550));
    const probe: import("../verify").ProbeFn = (_d, rcpt) => P.rcptConversation("127.0.0.1", port, rcpt);
    expect((await V.findVerified("Ann", "Lee", "fake.test", { mx, probe })).found).toMatchObject({ email: "alee@fake.test", status: "valid" });
  });
});

describe("the phone provider", () => {
  const env = { PHONE_PROVIDER_URL: "https://phones.test/lookup", PHONE_PROVIDER_KEY: "secret" } as unknown as NodeJS.ProcessEnv;
  const q = { linkedin_url: "https://www.linkedin.com/in/a", email: "a@b.test", full_name: "A B", company: "C" };
  const reply = (body: unknown, ok = true, status = 200): import("../phone").Fetcher => async () => ({ ok, status, json: async () => body });
  it("only keeps something that looks like a phone number", () => {
    expect([Ph.cleanPhone("+91 98310-12129"), Ph.cleanPhone("(020) 5555 0101"), Ph.cleanPhone("12"), Ph.cleanPhone("call me"), Ph.cleanPhone(9831012129)]).toEqual(["+919831012129", "02055550101", "", "", "9831012129"]);
  });
  it("does nothing without a provider and never invents a number", async () => {
    expect(Ph.phoneConfigured({} as NodeJS.ProcessEnv)).toBe(false);
    expect((await Ph.lookupPhone(q, { env: {} as NodeJS.ProcessEnv })).phone).toBeNull();
    expect(Ph.phoneConfigured({ PHONE_PROVIDER_URL: "http://insecure.test", PHONE_PROVIDER_KEY: "k" } as unknown as NodeJS.ProcessEnv)).toBe(false);
  });
  it("posts the person to the provider with the key and reads the phone from the answer", async () => {
    let seen: { url: string; headers: Record<string, string>; body: string } | null = null;
    const fetcher: import("../phone").Fetcher = async (url, init) => { seen = { url, headers: init.headers, body: init.body }; return { ok: true, status: 200, json: async () => ({ phone: "+1 555 010 9999" }) }; };
    expect(await Ph.lookupPhone(q, { env, fetcher })).toEqual({ phone: "+15550109999", why: "" });
    expect(seen!.headers.Authorization).toBe("Bearer secret");
    expect(JSON.parse(seen!.body)).toEqual(q);
    expect((await Ph.lookupPhone(q, { env: { ...env, PHONE_PROVIDER_HEADER: "X-API-Key" } as unknown as NodeJS.ProcessEnv, fetcher })).phone).toBe("+15550109999");
  });
  it("says why when the provider has nothing, errors, or can't be reached", async () => {
    expect((await Ph.lookupPhone(q, { env, fetcher: reply({}) })).why).toMatch(/no number/);
    expect((await Ph.lookupPhone(q, { env, fetcher: reply({}, false, 402) })).why).toMatch(/402/);
    expect((await Ph.lookupPhone(q, { env, fetcher: async () => { throw new Error("down"); } })).why).toMatch(/reached/);
  });
});

describe("reveal with credits", () => {
  const charges: string[] = [];
  const meter = (ok = true): import("../linkedin").RevealMeter => async (tool, fn) => { if (!ok) return { ok: false, status: 402, error: "Not enough credits" }; await fn(); charges.push(tool); return { ok: true }; };
  const seed = async (url: string, over: Record<string, unknown> = {}) => {
    const rec = L.buildPerson({ kind: "person", name: "Ann Lee", headline: "CEO at Co", url, ...over }, 1)!;
    await LI.captureToDatabase([rec]);
    const all = await LI.search("person", { ...(await import("../search")).emptyFilters(), firstName: "ann" }, 0);
    return (all.ok ? all.rows : []).find((r) => r.url === url)!;
  };
  const hasMx = async () => true as boolean | null;
  const probeFor = (ok: string[]) => async (_d: string, rcpt: string) => (rcpt.startsWith("zz") ? ("reject" as const) : ok.includes(rcpt) ? ("accept" as const) : ("reject" as const));

  it("charges for a confirmed email only, saves it, and never charges twice", async () => {
    await runInWorkspace("rs_1", async () => {
      const rec = await seed("https://www.linkedin.com/in/ann-1");
      const r = await LI.reveal(rec.id, "email", "co.test", meter(), { mx: hasMx, probe: probeFor(["ann.lee@co.test"]) });
      expect(r).toMatchObject({ ok: true, charged: true, record: { email: "ann.lee@co.test", emailStatus: "valid", domain: "co.test" } });
      expect(charges).toEqual(["outreach-email-find"]);
      expect(await LI.reveal(rec.id, "email", "co.test", meter(), { mx: hasMx, probe: probeFor([]) })).toMatchObject({ ok: true, charged: false, note: "Already revealed." });
      expect(charges).toHaveLength(1);
    });
  });
  it("an unconfirmed guess is shown free and labelled", async () => {
    await runInWorkspace("rs_1", async () => {
      const rec = await seed("https://www.linkedin.com/in/ann-2");
      const before = charges.length;
      const r = await LI.reveal(rec.id, "email", "co.test", meter(), { mx: hasMx, probe: async () => "unknown" });
      expect(r).toMatchObject({ ok: true, charged: false, record: { emailStatus: "unknown" } });
      expect(r.ok && r.note).toMatch(/Not charged/);
      expect(charges).toHaveLength(before);
    });
  });
  it("won't reveal without a company website, with no credits, or for an unknown person; and nothing is saved when it can't be paid for", async () => {
    await runInWorkspace("rs_1", async () => {
      const rec = await seed("https://www.linkedin.com/in/ann-3");
      expect(await LI.reveal(rec.id, "email", "", meter())).toMatchObject({ ok: false, status: 422 });
      expect(await LI.reveal(rec.id, "email", "co.test", meter(false), { mx: hasMx, probe: probeFor(["ann.lee@co.test"]) })).toMatchObject({ ok: false, status: 402 });
      const again = (await (await L.repo()).byIds([rec.id]))[0];
      expect(again.email).toBe("");
      expect(await LI.reveal("nope", "email", "co.test", meter())).toMatchObject({ ok: false, status: 404 });
      expect(await LI.reveal(rec.id, "fax", "", meter())).toMatchObject({ ok: false, status: 400 });
    });
  });
  it("a phone is charged only when the provider returns one, and needs a provider", async () => {
    await runInWorkspace("rs_1", async () => {
      const rec = await seed("https://www.linkedin.com/in/ann-4");
      expect(await LI.reveal(rec.id, "phone", "", meter())).toMatchObject({ ok: false, status: 422 }); // none configured
      const none = await LI.reveal(rec.id, "phone", "", meter(), { phone: async () => ({ phone: null, why: "The provider has no number for this person." }) });
      expect(none).toMatchObject({ ok: false, status: 404 });
      const before = charges.length;
      const got = await LI.reveal(rec.id, "phone", "", meter(), { phone: async () => ({ phone: "+15550109999", why: "" }) });
      expect(got).toMatchObject({ ok: true, charged: true, record: { phone: "+15550109999", phoneSource: "provider" } });
      expect(charges.slice(before)).toEqual(["outreach-phone"]);
    });
  });
});

describe("the daily AI-search counter", () => {
  const meter: Parameters<typeof X.aiSearch>[2] = async (fn) => { try { return { ok: true, value: await fn() }; } catch (e) { return { ok: false, status: 500, error: e instanceof Error ? e.message : "x" }; } };
  it("counts model-read searches against the daily limit, and leaves the built-in reader alone", async () => {
    await runInWorkspace("rs_2", async () => {
      expect(X.aiSearchUsage()).toEqual({ used: 0, limit: 1 });
      asked.json = { levels: ["VP"] };
      expect(await X.aiSearch("VPs of sales", true, meter)).toMatchObject({ ok: true, engine: "lmstudio" });
      expect(X.aiSearchUsage().used).toBe(1);
      expect(await X.aiSearch("VPs of sales", true, meter)).toMatchObject({ ok: false, status: 429 });
      expect(await X.aiSearch("Founders in healthcare", false, meter)).toMatchObject({ ok: true, engine: "builtin" }); // free, uncounted
      expect(X.aiSearchUsage().used).toBe(1);
    });
    asked.json = null;
    await runInWorkspace(null, async () => { expect(X.aiSearchUsage().used).toBe(0); expect(await X.aiSearch("VPs", true, meter)).toMatchObject({ ok: true, engine: "builtin" }); expect(X.aiSearchUsage().used).toBe(0); }); // a fallback isn't counted
  });
});

describe("opt-out erases and blocks", () => {
  it("removes the person from the database and the lists, remembers the opt-out, and refuses them next time", async () => {
    await runInWorkspace("rs_1", async () => {
      const list = (S.createList("Erase list") as { ok: true; id: string }).id;
      S.importProspects({ listId: list, rows: [{ email: "gone@co.test", firstName: "Gone", linkedin: "https://www.linkedin.com/in/gone-person" }], basis: "consent" });
      const cap = X.captureProfiles([{ kind: "person", name: "Gone Person", headline: "CEO at Co", url: "https://www.linkedin.com/in/gone-person" }, { kind: "person", name: "Stay Person", headline: "CTO at Co", url: "https://www.linkedin.com/in/stay-person" }]) as { ok: true; records: import("../linkedin-db").LiRecord[] };
      await LI.captureToDatabase(cap.records);
      expect(S.addSuppression("linkedin", "https://www.linkedin.com/in/gone-person", "opted out").ok).toBe(true);
      expect(await LI.erase({ url: "https://www.linkedin.com/in/gone-person" })).toMatchObject({ ok: true, records: 1 });
      expect((await LI.search("person", { ...(await import("../search")).emptyFilters(), lastName: "person" }, 0))).toMatchObject({ total: 1 });
      expect(S.snapshot(list).prospects.some((p) => p.linkedin.endsWith("gone-person"))).toBe(false);
      const again = X.captureProfiles([{ kind: "person", name: "Gone Person", url: "https://www.linkedin.com/in/gone-person" }]) as { ok: true; records: unknown[]; rejected: number };
      expect(again.records).toHaveLength(0);
      expect(again.rejected).toBe(1);
      expect(await LI.erase({})).toMatchObject({ ok: false, status: 400 });
    });
  });
  it("erases by email too", async () => {
    await runInWorkspace("rs_1", async () => {
      const rec = { ...L.buildPerson({ kind: "person", name: "Mail Person", url: "https://www.linkedin.com/in/mail-person" }, 1)!, email: "mail@co.test", emailStatus: "valid" };
      await LI.captureToDatabase([rec]);
      expect(await LI.erase({ email: "MAIL@co.test" })).toMatchObject({ ok: true, records: 1 });
    });
  });
});

describe("CSV export and the extension's split headline", () => {
  it("exports the plan's columns, neutralising spreadsheet formulas", async () => {
    await runInWorkspace("rs_2", async () => {
      await LI.captureToDatabase([L.buildPerson({ kind: "person", name: "Eve Ng", headline: "=HYPERLINK(\"x\") at Co", location: "Pune", url: "https://www.linkedin.com/in/eve-ng" }, 1)!]);
      const csv = await LI.exportCsv("person", {});
      const [head, line] = csv.split("\r\n");
      expect(head).toContain("\"LinkedIn URL\",\"Full name\",\"Headline\",\"Title\",\"Company\"");
      expect(head).toContain("\"Email status\",\"Phone\",\"Phone source\",\"Source\",\"Captured at\"");
      expect(line).toContain("\"Eve Ng\"");
      expect(line).not.toMatch(/(^|,)"=/); // a formula would be prefixed with an apostrophe
      expect(line).toContain("'=");
    });
  });
  it("takes the title and company the extension already split, and splits '|' and '@' itself", () => {
    expect(L.buildPerson({ name: "A B", title: "Head of Growth", company: "Acme", headline: "ignored", url: "https://www.linkedin.com/in/a-b" }, 1)).toMatchObject({ title: "Head of Growth", company: "Acme" });
    expect(L.buildPerson({ name: "A B", headline: "Founder | Acme Ltd", url: "https://www.linkedin.com/in/a-b" }, 1)).toMatchObject({ title: "Founder", company: "Acme Ltd" });
    expect(L.buildPerson({ name: "A B", headline: "Founder @ Acme", url: "https://www.linkedin.com/in/a-b" }, 1)).toMatchObject({ title: "Founder", company: "Acme" });
  });
});
