// Google Ads account discovery — the routed call shapes, verified against
// googleads.googleapis.com live routing: ListAccessibleCustomers answers GET
// (a POST is the front-end's HTML 404), customer details come from a tiny
// googleAds:search (the bare GET /customers/{id} path is not routed), and a
// body-less 404 must surface an actionable "which version / how to fix" error
// instead of a silent empty list.

import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchAccessibleCustomers, fetchCustomer } from "../oauth";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

interface RecordedCall {
  url: string;
  init: RequestInit;
}

function stubFetch(handler: (url: string, init: RequestInit) => { status: number; body: unknown }): RecordedCall[] {
  const calls: RecordedCall[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string | URL | Request, init: RequestInit = {}) => {
      const u = String(url);
      calls.push({ url: u, init });
      const { status, body } = handler(u, init);
      return new Response(JSON.stringify(body), { status });
    }),
  );
  return calls;
}

describe("fetchAccessibleCustomers", () => {
  it("calls ListAccessibleCustomers with the routed GET shape", async () => {
    const calls = stubFetch(() => ({
      status: 200,
      body: { resourceNames: ["customers/1234567890", "customers/0987654321"] },
    }));
    const ids = await fetchAccessibleCustomers("tok");
    expect(ids).toEqual(["1234567890", "0987654321"]);
    expect(calls[0].init.method ?? "GET").toBe("GET");
    expect(calls[0].url).toContain("/customers:listAccessibleCustomers");
  });

  it("explains a body-less 404 (sunset version / dead endpoint) instead of a generic error", async () => {
    vi.stubEnv("GOOGLE_ADS_API_VERSION", "v18");
    stubFetch(() => ({ status: 404, body: {} }));
    await expect(fetchAccessibleCustomers("tok")).rejects.toThrow(/GOOGLE_ADS_API_VERSION/);
    await expect(fetchAccessibleCustomers("tok")).rejects.toThrow(/v18/);
  });

  it("propagates real Google Ads errors unchanged", async () => {
    stubFetch(() => ({
      status: 403,
      body: { error: { code: 403, message: "No access to this customer.", status: "PERMISSION_DENIED" } },
    }));
    await expect(fetchAccessibleCustomers("tok")).rejects.toThrow("No access to this customer.");
  });

  it("permission errors come with the Access levels / access checklist", async () => {
    stubFetch(() => ({
      status: 403,
      body: { error: { code: 403, message: "The caller does not have permission.", status: "PERMISSION_DENIED" } },
    }));
    await expect(fetchAccessibleCustomers("tok")).rejects.toThrow(/Access levels/);
  });
});

describe("fetchCustomer", () => {
  it("reads one customer's details through googleAds:search", async () => {
    const calls = stubFetch(() => ({
      status: 200,
      body: {
        results: [
          { customer: { descriptiveName: "Acme", currencyCode: "INR", timeZone: "Asia/Kolkata" } },
        ],
      },
    }));
    const c = await fetchCustomer("tok", "1234567890");
    expect(c).toEqual({
      customerId: "1234567890",
      descriptiveName: "Acme",
      currencyCode: "INR",
      timeZone: "Asia/Kolkata",
    });
    expect(calls[0].init.method).toBe("POST");
    expect(calls[0].url).toContain("/customers/1234567890/googleAds:search");
    expect(String(calls[0].init.body)).toContain("FROM customer");
  });

  it("falls back to bare fields when the search returns no rows", async () => {
    stubFetch(() => ({ status: 200, body: { results: [] } }));
    const c = await fetchCustomer("tok", "1234567890");
    expect(c).toEqual({ customerId: "1234567890", descriptiveName: "", currencyCode: "", timeZone: "" });
  });

  it("retries with login-customer-id when access is manager-mediated", async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string | URL | Request, init: RequestInit = {}) => {
        calls.push({ url: String(url), init });
        const headers = (init.headers ?? {}) as Record<string, string>;
        if (!headers["login-customer-id"]) {
          return new Response(
            JSON.stringify({ error: { code: 403, message: "The caller does not have permission.", status: "PERMISSION_DENIED" } }),
            { status: 403 },
          );
        }
        return new Response(
          JSON.stringify({ results: [{ customer: { descriptiveName: "Cluvex Ads", currencyCode: "INR", timeZone: "Asia/Kolkata" } }] }),
          { status: 200 },
        );
      }),
    );
    const c = await fetchCustomer("tok", "1234567890", ["9999999999"]);
    expect(c.descriptiveName).toBe("Cluvex Ads");
    expect(calls).toHaveLength(2);
    expect(((calls[1].init.headers ?? {}) as Record<string, string>)["login-customer-id"]).toBe("9999999999");
  });
});
