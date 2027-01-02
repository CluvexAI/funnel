// Server-side lead tracking: hashing, platform payloads, idempotency, retry/backoff, no raw PII, secrets never returned.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { hashEmail, hashPhone, sha256 } from "../hash";
import { addEventIdToFbq } from "../client";
import { sanitizeAttribution } from "../touch";

type Mods = { store: typeof import("../store"); dispatch: typeof import("../dispatch"); conn: typeof import("../connectors"); report: typeof import("../report") };
async function load(): Promise<Mods> {
  const dir = mkdtempSync(path.join(tmpdir(), "trk-"));
  process.env.TRACKING_DESTINATIONS_PATH = path.join(dir, "d.json");
  process.env.TRACKING_EVENTS_PATH = path.join(dir, "e.json");
  process.env.TOKEN_ENC_KEY = "test-key-test-key-test-key-test-key";
  vi.resetModules();
  return { store: await import("../store"), dispatch: await import("../dispatch"), conn: await import("../connectors"), report: await import("../report") };
}
let m: Mods;
beforeEach(async () => { vi.restoreAllMocks(); m = await load(); }, 60_000);

const lead = (m: Mods, over: Record<string, unknown> = {}) => m.dispatch.buildEvent({ id: "ev_0123456789abcdef", workspaceId: null, pipelineId: "p1", page: "f/demo", consented: true, email: " Asha@Example.com ", phone: "98765 43210", fullName: "Asha K Rao", ip: "1.2.3.4", ua: "UA", url: "https://x.test/f/demo", attribution: { firstTouch: { utm_source: "facebook", utm_campaign: "Spring", fbclid: "ABC", fbp: "fb.1.1.2" }, lastTouch: { cx_ad: "Ad7", fbclid: "ABC" } }, at: 1_700_000_000_000, ...over });
const addDest = (m: Mods, platform: string, extra: Record<string, unknown> = {}) => {
  const r = m.store.saveDestination({ platform, pixelId: "PIX1", token: "secret-token", ...extra });
  if (!r.ok) throw new Error(r.error);
  return r.destination;
};

describe("hashing", () => {
  it("normalises before hashing and never returns raw values", () => {
    expect(hashEmail(" A@B.com ")).toBe(sha256("a@b.com"));
    expect(hashEmail("not-an-email")).toBeUndefined();
    expect(hashPhone("98765 43210")).toBe(sha256("919876543210"));
    expect(hashPhone("12")).toBeUndefined();
  });
});

describe("event + payloads", () => {
  it("keeps only hashes and builds a Meta CAPI request with fbc from fbclid and the shared event_id", () => {
    const e = lead(m);
    expect(JSON.stringify(e)).not.toMatch(/asha@example|9876543210/i);
    const d = addDest(m, "meta", { testCode: "TEST1" });
    const b = m.conn.buildMeta(e, d, "tok", { test: true });
    const row = (b.body as { data: Record<string, unknown>[]; test_event_code: string }).data[0] as { event_id: string; event_name: string; user_data: Record<string, unknown>; action_source: string };
    expect(b.url).toContain("/PIX1/events?access_token=tok");
    expect(row.event_id).toBe("ev_0123456789abcdef");
    expect(row.event_name).toBe("Lead");
    expect(row.action_source).toBe("website");
    expect(row.user_data.em).toEqual([sha256("asha@example.com")]);
    expect(String(row.user_data.fbc)).toMatch(/^fb\.1\.\d+\.ABC$/);
    expect(row.user_data.fbp).toBe("fb.1.1.2");
    expect((b.body as { test_event_code: string }).test_event_code).toBe("TEST1");
    expect(e.click).toBe("meta · Spring · Ad7");
  });

  it("builds TikTok, Pinterest and Snapchat requests with their click ids", () => {
    const e = lead(m, { attribution: { lastTouch: { ttclid: "TT", epik: "EP", ScCid: "SC" } } });
    const tt = m.conn.buildTikTok(e, addDest(m, "tiktok"), "t").body as { event_source_id: string; data: { event_id: string; user: { ttclid: string } }[] };
    expect(tt.event_source_id).toBe("PIX1"); expect(tt.data[0].user.ttclid).toBe("TT"); expect(tt.data[0].event_id).toBe(e.id);
    const pin = m.conn.buildPinterest(e, addDest(m, "pinterest"), "t", { test: true });
    expect(pin.url).toBe("https://api.pinterest.com/v5/ad_accounts/PIX1/events?test=true");
    expect((pin.body as { data: { user_data: { click_id: string } }[] }).data[0].user_data.click_id).toBe("EP");
    const snap = m.conn.buildSnapchat(e, addDest(m, "snapchat"), "t", { test: true });
    expect(snap.url).toContain("tr.snapchat.com/v3/PIX1/events/validate");
    expect((snap.body as { data: { custom_data: { event_id: string }; user_data: { click_id: string } }[] }).data[0].user_data.click_id).toBe("SC");
  });

  it("Google needs a click id; without one the lead is skipped, not failed", async () => {
    const d = addDest(m, "google", { token2: "dev", pixelId: "customers/1/conversionActions/2", extra: { customerId: "123-456-7890" } });
    expect(m.conn.buildGoogle(lead(m), d, "t", "dev")).toBeNull();
    const b = m.conn.buildGoogle(lead(m, { attribution: { lastTouch: { gclid: "G1" } } }), d, "t", "dev", { test: true })!;
    expect(b.url).toContain("/customers/1234567890:uploadClickConversions");
    expect((b.body as { validateOnly: boolean; conversions: { orderId: string; gclid: string }[] }).conversions[0]).toMatchObject({ orderId: "ev_0123456789abcdef", gclid: "G1" });
    vi.stubGlobal("fetch", vi.fn());
    expect((await m.conn.sendTo(d, lead(m))).skipped).toMatch(/click id/);
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe("dispatch", () => {
  it("is idempotent on the event id and isolates a failing platform from the others", async () => {
    addDest(m, "meta"); addDest(m, "tiktok");
    const fetchMock = vi.fn(async (url: string) => (String(url).includes("tiktok") ? new Response("boom", { status: 500 }) : new Response('{"events_received":1}', { status: 200 })));
    vi.stubGlobal("fetch", fetchMock);
    await m.dispatch.dispatchEvent(lead(m));
    await m.dispatch.dispatchEvent(lead(m)); // same submit retried: nothing new
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(m.store.allEvents()).toHaveLength(1);
    const by = Object.fromEntries(m.store.allDeliveries().map((d) => [d.platform, d]));
    expect(by.meta.status).toBe("sent");
    expect(by.tiktok.status).toBe("pending");
    expect(by.tiktok.nextAttemptAt).toBeGreaterThan(Date.now());
    expect(by.tiktok.error).toMatch(/500/);
  });

  it("never sends a reseller's lead to the agency's ad accounts, not even when asked to again", async () => {
    addDest(m, "meta");
    const fetchMock = vi.fn(async () => new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    await m.dispatch.dispatchEvent(lead(m, { workspaceId: "rs-1" }));
    expect((await m.dispatch.resend("ev_0123456789abcdef")).ok).toBe(false);
    expect(m.store.allDeliveries()).toEqual([]);
    expect(m.dispatch.destinationsFor("rs-1")).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("retries a due delivery and stops after the maximum attempts", async () => {
    addDest(m, "tiktok");
    vi.stubGlobal("fetch", vi.fn(async () => new Response("down", { status: 503 })));
    await m.dispatch.dispatchEvent(lead(m));
    let now = Date.now();
    for (let i = 0; i < m.dispatch.MAX_ATTEMPTS + 1; i++) { now += 13 * 3_600_000; await m.dispatch.retryDue(now); }
    const d = m.store.allDeliveries()[0];
    expect(d.status).toBe("failed");
    expect(d.attempts).toBe(m.dispatch.MAX_ATTEMPTS);
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 200 })));
    expect((await m.dispatch.resend("ev_0123456789abcdef")).ok).toBe(true);
    expect(m.store.allDeliveries()[0].status).toBe("sent");
  });

  it("skips a destination that requires consent when the lead did not consent", async () => {
    addDest(m, "meta", { consentRule: "consent" });
    vi.stubGlobal("fetch", vi.fn());
    await m.dispatch.dispatchEvent(lead(m, { consented: false }));
    expect(fetch).not.toHaveBeenCalled();
    expect(m.store.allDeliveries()[0]).toMatchObject({ status: "skipped" });
  });
});

describe("destinations and the admin report", () => {
  it("encrypts the token, never returns it, keeps it when the form leaves it blank, and validates input", () => {
    const d = addDest(m, "meta");
    expect(d.tokenEnc).not.toContain("secret-token");
    const pub = m.store.toPublic(d);
    expect(JSON.stringify(pub)).not.toContain("secret-token");
    expect(JSON.stringify(pub)).not.toContain("tokenEnc");
    expect(pub.hasToken).toBe(true);
    const upd = m.store.saveDestination({ id: d.id, platform: "meta", pixelId: "PIX2", token: "" });
    expect(upd.ok && m.store.secretOf(upd.destination)).toBe("secret-token");
    expect(m.store.saveDestination({ platform: "nope", pixelId: "x", token: "y" }).ok).toBe(false);
    expect(m.store.saveDestination({ platform: "meta", pixelId: "", token: "y" }).ok).toBe(false);
    expect(m.store.saveDestination({ platform: "meta", pixelId: "x", token: "" }).ok).toBe(false);
  });

  it("groups leads by ad and reports match quality", async () => {
    vi.stubGlobal("fetch", vi.fn());
    await m.dispatch.dispatchEvent(lead(m));
    await m.dispatch.dispatchEvent(lead(m, { id: "ev_aaaaaaaaaaaaaaaa" }));
    await m.dispatch.dispatchEvent(lead(m, { id: "ev_bbbbbbbbbbbbbbbb", attribution: undefined, email: undefined }));
    const o = m.report.trackingOverview();
    expect(o.attribution[0]).toMatchObject({ source: "meta · Spring · Ad7", leads: 2 });
    expect(o.quality).toMatchObject({ total: 3, clickId: 67, email: 67 });
    expect(o.recent).toHaveLength(3);
  });

  it("prunes events older than the retention window", async () => {
    await m.dispatch.dispatchEvent(lead(m, { at: Date.now() - 200 * 86_400_000 }));
    await m.dispatch.dispatchEvent(lead(m, { id: "ev_cccccccccccccccc", at: Date.now() }));
    expect(m.store.pruneTracking().events).toBe(1);
    expect(m.store.allEvents().map((e) => e.id)).toEqual(["ev_cccccccccccccccc"]);
  });
});

describe("browser helpers", () => {
  it("gives a pasted Meta event call the lead's event id (dedup) but leaves PageView and set ids alone", () => {
    const id = "ev_0123456789abcdef";
    expect(addEventIdToFbq("fbq('track','Lead');", id)).toBe(`fbq('track','Lead',{},{eventID:'${id}'});`);
    expect(addEventIdToFbq('fbq("track", "CompleteRegistration", {value: 5});', id)).toContain(`{value: 5},{eventID:'${id}'}`);
    expect(addEventIdToFbq("fbq('track','PageView');", id)).toBe("fbq('track','PageView');");
    expect(addEventIdToFbq("fbq('track','Lead',{},{eventID:'x'});", id)).toBe("fbq('track','Lead',{},{eventID:'x'});");
    expect(addEventIdToFbq("fbq('track','Lead');", "bad id!")).toBe("fbq('track','Lead');");
  });

  it("whitelists attribution keys and caps values", () => {
    const a = sanitizeAttribution({ firstTouch: { gclid: "G".repeat(500), evil: "x", utm_source: "s" }, lastTouch: "junk" });
    expect(Object.keys(a!.firstTouch!).sort()).toEqual(["gclid", "utm_source"]);
    expect(a!.firstTouch!.gclid).toHaveLength(200);
    expect(a!.lastTouch).toBeUndefined();
    expect(sanitizeAttribution({})).toBeUndefined();
  });
});
