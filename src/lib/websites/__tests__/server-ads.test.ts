import { generateKeyPairSync } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

let dir = "";
const ENV = ["WEBSITES_STORE_PATH", "FUNNELS_STORE_PATH", "TRACKING_DESTINATIONS_PATH", "TRACKING_EVENTS_PATH", "SLUG_REGISTRY_PATH"];
const KEY = generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey.export({ type: "pkcs8", format: "pem" }).toString();
const ACCOUNT = JSON.stringify({ client_email: "ads@sample.iam.gserviceaccount.com", private_key: KEY });
const TOKEN = "EAAB-sample-token-1234567890";

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "server-ads-"));
  for (const name of ENV) vi.stubEnv(name, path.join(dir, `${name}.json`));
  vi.stubEnv("TOKEN_ENC_KEY", "test-only-encryption-key-for-server-ads");
  vi.resetModules();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  rmSync(dir, { recursive: true, force: true });
});

async function setup() {
  const store = await import("@/lib/websites/funnels/store");
  const server = await import("@/lib/websites/funnels/server-ads");
  const dispatch = await import("@/lib/tracking/dispatch");
  const tracking = await import("@/lib/tracking/store");
  const { id } = store.createFunnel("Launch", "site_1");
  store.setPixelId(id, "123456789012345");
  return { id, store, server, dispatch, tracking };
}

const calls: { url: string; body: string }[] = [];
const network = () => {
  calls.length = 0;
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
    calls.push({ url, body: String(init.body) });
    const body = url.includes("oauth2") ? { access_token: "sample-access" } : { requestId: "r1" };
    return new Response(JSON.stringify(body), { status: 200 });
  }));
};

describe("a funnel's server-side tracking", () => {
  it("keeps secrets encrypted and out of what the browser gets", async () => {
    const { id, server, store, tracking } = await setup();
    expect(server.saveServerAds(id, { meta: { token: TOKEN }, google: { key: ACCOUNT, customerId: "123-456-7890", leadAction: "555000111" } })).toEqual({ ok: true });
    const view = server.serverView(store.getFunnel(id)!);
    expect(view.meta.saved).toBe(true);
    expect(view.google).toMatchObject({ saved: true, email: "ads@sample.iam.gserviceaccount.com", customerId: "1234567890" });
    expect(JSON.stringify(view)).not.toContain(TOKEN);
    expect(JSON.stringify(view)).not.toContain("PRIVATE KEY");
    expect(JSON.stringify(tracking.funnelDestinations(id))).not.toContain(TOKEN);
    expect(tracking.listDestinations()).toEqual([]);
  });

  it("refuses incomplete settings", async () => {
    const { id, server, tracking } = await setup();
    expect(server.saveServerAds(id, { meta: { token: "short" } }).ok).toBe(false);
    expect(server.saveServerAds(id, { google: { key: ACCOUNT, customerId: "12", leadAction: "5550" } }).ok).toBe(false);
    expect(server.saveServerAds(id, { google: { key: "{}", customerId: "1234567890", leadAction: "555000" } }).ok).toBe(false);
    expect(server.saveServerAds("nope", {}).ok).toBe(false);
    expect(tracking.funnelDestinations(id)).toEqual([]);
  });

  it("sends a lead to the funnel's own accounts only, and nothing for a declined visitor", async () => {
    const { id, server, dispatch } = await setup();
    server.saveServerAds(id, { meta: { token: TOKEN }, google: { key: ACCOUNT, customerId: "1234567890", leadAction: "555000111" } });
    network();
    const lead = (over: object) => dispatch.buildEvent({ id: "ev_lead_0001", workspaceId: null, funnelId: id, pipelineId: "p", page: "", consented: false, email: "a@b.co", touch: { gclid: "G1" }, ...over });

    await dispatch.dispatchEvent(lead({ id: "ev_declined_01", withheld: true }));
    expect(calls).toEqual([]);

    await dispatch.dispatchEvent(lead({ workspaceId: "ws_other", id: "ev_other_0001" }));
    expect(calls).toEqual([]);

    await dispatch.dispatchEvent(lead({}));
    const meta = calls.find((c) => c.url.includes("facebook"))!;
    expect(meta.body).toContain("ev_lead_0001");
    const google = JSON.parse(calls.find((c) => c.url.includes("datamanager"))!.body);
    expect(google.destinations[0]).toMatchObject({ operatingAccount: { accountType: "GOOGLE_ADS", accountId: "1234567890" }, productDestinationId: "555000111" });
    expect(google.events[0]).toMatchObject({ transactionId: "ev_lead_0001", adIdentifiers: { gclid: "G1" } });
    expect(google.validateOnly).toBe(false);
  });

  it("repeats video events to Meta only, under the browser's names", async () => {
    const { id, server, dispatch } = await setup();
    server.saveServerAds(id, { meta: { token: TOKEN }, google: { key: ACCOUNT, customerId: "1234567890", leadAction: "555000111" } });
    network();
    await dispatch.dispatchEvent(dispatch.buildEvent({ id: "ev_demo_00001", name: "demo50", workspaceId: null, funnelId: id, pipelineId: "", page: "", consented: false }));
    expect(calls).toHaveLength(1);
    expect(calls[0].body).toContain("DemoWatched50");
  });

  it("needs a test code before sending Meta a made-up lead, and only validates with Google", async () => {
    const { id, server } = await setup();
    server.saveServerAds(id, { meta: { token: TOKEN }, google: { key: ACCOUNT, customerId: "1234567890", leadAction: "555000111" } });
    network();
    expect((await server.testServerAds(id, "meta")).ok).toBe(false);
    expect(calls).toEqual([]);
    expect((await server.testServerAds(id, "google")).ok).toBe(true);
    const sent = JSON.parse(calls.find((c) => c.url.includes("datamanager"))!.body);
    expect(sent.validateOnly).toBe(true);
    expect(sent.events[0].adIdentifiers).toBeUndefined();
  });

  it("forgets the credentials with the funnel", async () => {
    const { id, server, store, tracking } = await setup();
    server.saveServerAds(id, { meta: { token: TOKEN } });
    store.deleteFunnel(id);
    expect(tracking.funnelDestinations(id)).toEqual([]);
  });
});
