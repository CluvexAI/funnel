// @vitest-environment jsdom
// Cross-browser Google connection sync — the server-side grant is the truth and
// every browser's local console store must converge onto it: import the granted
// Google Ads accounts everywhere, and drop stale local rows once the grant is
// gone. Without this each browser shows a different "connected" state.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { syncGoogleConnection } from "../google-sync";
import { disconnectConnection, getAdsState, resetToSeed } from "../store";

const STATUS = {
  status: "ready",
  configured: true,
  email: "flakstalk@gmail.com",
  customerIds: ["1234567890"],
  missingPermissions: [],
  reauthWindowMinutes: 15,
};

function stubApi(opts: {
  status?: Partial<typeof STATUS>;
  customers?: unknown[];
  accountsOk?: boolean;
}) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string | URL | Request) => {
      const u = String(url);
      if (u.includes("/api/google/status")) {
        return new Response(JSON.stringify({ ...STATUS, ...(opts.status ?? {}) }), { status: 200 });
      }
      if (u.includes("/api/google/accounts")) {
        return opts.accountsOk === false
          ? new Response(JSON.stringify({ error: "nope", customers: [] }), { status: 502 })
          : new Response(JSON.stringify({ ok: true, customers: opts.customers ?? [] }), { status: 200 });
      }
      return new Response("{}", { status: 404 });
    }),
  );
}

const googleAccounts = () => getAdsState().accounts.filter((a) => a.platform === "google");
const googleConnection = () =>
  getAdsState().connections.find((c) => c.platform === "google" && c.status !== "disconnected") ?? null;

beforeEach(() => {
  resetToSeed();
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe("syncGoogleConnection — every browser converges onto the server grant", () => {
  it("imports the granted Google Ads accounts into a fresh browser", async () => {
    stubApi({
      customers: [
        { customerId: "1234567890", descriptiveName: "flakstalk@gmail.com", currencyCode: "INR", timeZone: "Asia/Kolkata" },
      ],
    });
    const res = await syncGoogleConnection();
    expect(res.status).toBe("connected");
    expect(googleConnection()).not.toBeNull();
    expect(googleAccounts()).toHaveLength(1);
    expect(googleAccounts()[0]).toMatchObject({
      externalId: "1234567890",
      name: "flakstalk@gmail.com",
      currency: "INR",
    });
  });

  it("is idempotent — repeated syncs never duplicate rows", async () => {
    stubApi({
      customers: [{ customerId: "1234567890", descriptiveName: "Acme", currencyCode: "INR", timeZone: "" }],
    });
    await syncGoogleConnection();
    const res = await syncGoogleConnection();
    expect(res.accounts).toBe(1);
    expect(googleAccounts()).toHaveLength(1);
    expect(getAdsState().connections.filter((c) => c.platform === "google")).toHaveLength(1);
  });

  it("falls back to bare customer ids when the details call fails", async () => {
    stubApi({ accountsOk: false });
    const res = await syncGoogleConnection();
    expect(res.status).toBe("connected");
    expect(res.accounts).toBe(1);
    expect(googleAccounts()[0]).toMatchObject({ externalId: "1234567890" });
    expect(googleAccounts()[0].name).toContain("123-456-7890");
  });

  it("drops stale local rows once the server-side grant is gone", async () => {
    stubApi({
      customers: [{ customerId: "1234567890", descriptiveName: "Acme", currencyCode: "INR", timeZone: "" }],
    });
    await syncGoogleConnection();
    expect(googleConnection()).not.toBeNull();

    stubApi({ status: { status: "disconnected" }, customers: [] });
    const res = await syncGoogleConnection();
    expect(res.status).toBe("disconnected");
    expect(res.removed).toBe(true);
    expect(googleConnection()).toBeNull();
    expect(googleAccounts()).toHaveLength(0);
  });

  it("leaves local state alone when Google is not configured", async () => {
    stubApi({ status: { configured: false, status: "disconnected" }, customers: [] });
    const res = await syncGoogleConnection();
    expect(res.status).toBe("unknown");
    expect(res.removed).toBe(false);
    expect(googleConnection()).toBeNull();
  });

  it("heals a locally-disconnected connection on the next sync (the 'shows not connected' bug)", async () => {
    stubApi({
      customers: [{ customerId: "1234567890", descriptiveName: "Acme", currencyCode: "INR", timeZone: "" }],
    });
    await syncGoogleConnection();
    disconnectConnection(googleConnection()!.id);
    expect(googleConnection()).toBeNull();

    const res = await syncGoogleConnection(); // sign-in/picker ran again with the same selection
    expect(res.status).toBe("connected");
    expect(googleConnection()).not.toBeNull();
    expect(googleAccounts()).toHaveLength(1);
    expect(googleAccounts()[0]).toMatchObject({ externalId: "1234567890" });
  });

  it("shows connected even when account discovery comes back empty", async () => {
    stubApi({ status: { customerIds: [] }, customers: [] });
    const res = await syncGoogleConnection();
    expect(res.status).toBe("connected"); // the grant exists
    expect(res.accounts).toBe(0);
    expect(googleConnection()).not.toBeNull();
    expect(googleAccounts()).toHaveLength(0);
  });

  it("never wipes existing rows on a transient empty discovery", async () => {
    stubApi({
      customers: [{ customerId: "1234567890", descriptiveName: "Acme", currencyCode: "INR", timeZone: "" }],
    });
    await syncGoogleConnection();
    expect(googleAccounts()).toHaveLength(1);

    stubApi({ status: { customerIds: [] }, customers: [] });
    const res = await syncGoogleConnection();
    expect(res.accounts).toBe(1);
    expect(googleAccounts()).toHaveLength(1);
    expect(googleConnection()).not.toBeNull();
  });
});
