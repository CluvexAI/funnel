// Access diagnosis — "The caller does not have permission" has two causes and
// the probe names which one: read-only role (reads ok, writes denied) vs a
// Basic access level (reads denied too). The write probe is validateOnly —
// nothing is ever created.

import { afterEach, describe, expect, it, vi } from "vitest";
import { describeProbe, probeCustomerAccess } from "../diagnose";

afterEach(() => {
  vi.unstubAllGlobals();
});

function stub(
  read: { status: number; body: unknown },
  write: { status: number; body: unknown },
) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string | URL | Request) => {
      const u = String(url);
      const res = u.includes("googleAds:search") ? read : write;
      return new Response(JSON.stringify(res.body), { status: res.status });
    }),
  );
}

const OK_SEARCH = {
  status: 200,
  body: { results: [{ customer: { descriptiveName: "Cluvex Ads" } }] },
};
const DENIED = {
  status: 403,
  body: { error: { code: 403, message: "The caller does not have permission.", status: "PERMISSION_DENIED" } },
};

describe("probeCustomerAccess", () => {
  it("detects a READ-ONLY role: reads ok, validateOnly writes denied", async () => {
    stub(OK_SEARCH, DENIED);
    const probe = await probeCustomerAccess("tok", "1234567890");
    expect(probe).toMatchObject({ read: "ok", write: "denied", loginCustomerId: null });
    expect(describeProbe(probe)).toContain("READ-ONLY");
    expect(describeProbe(probe)).toContain("Access & security");
  });

  it("detects a project-level block: reads denied too", async () => {
    stub(DENIED, DENIED);
    const probe = await probeCustomerAccess("tok", "1234567890");
    expect(probe.read).toBe("denied");
    expect(describeProbe(probe)).toContain("Access levels");
    expect(describeProbe(probe)).toContain("Basic"); // the tier that covers production accounts
    expect(describeProbe(probe)).toContain("Test"); // enabling the API grants only Test
  });

  it("reports healthy access", async () => {
    stub(OK_SEARCH, { status: 200, body: { results: [{ resourceName: "customers/1/conversionActions/1" }] } });
    const probe = await probeCustomerAccess("tok", "1234567890");
    expect(probe).toMatchObject({ read: "ok", write: "ok" });
    expect(describeProbe(probe)).toContain("fine");
  });

  it("finds the login-customer-id that unlocks manager-mediated access", async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string | URL | Request, init: RequestInit = {}) => {
        calls.push({ url: String(url), init });
        const headers = (init.headers ?? {}) as Record<string, string>;
        const res = headers["login-customer-id"]
          ? { status: 200, body: { results: [{ customer: {} }] } }
          : DENIED;
        return new Response(JSON.stringify(res.body), { status: res.status });
      }),
    );
    const probe = await probeCustomerAccess("tok", "1234567890", ["9999999999"]);
    expect(probe).toMatchObject({ read: "ok", loginCustomerId: "9999999999" });
  });
});
