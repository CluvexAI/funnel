// Datasets (Meta Pixel) — the Datasets & Pixel section talks to real Graph endpoints:
// adspixels per account, owned_pixels per business, node reads for the pixel code, and
// creates that surface Meta's rules (one dataset per ad account → #6200).

import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createMetaDataset,
  fetchAccountDatasets,
  fetchBusinessDatasets,
  fetchDataset,
  mergeDatasetLists,
  type MetaDatasetSummary,
} from "../ads";

type FetchCall = [input: string | URL | Request, init?: RequestInit];

function stubFetch(responses: { status: number; body: unknown }[]): FetchCall[] {
  const calls: FetchCall[] = [];
  let i = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      calls.push([input, init]);
      const r = responses[Math.min(i++, responses.length - 1)];
      return new Response(JSON.stringify(r.body), { status: r.status });
    }),
  );
  return calls;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("fetchAccountDatasets", () => {
  it("maps listing fields and omits the code unless asked", async () => {
    stubFetch([
      {
        status: 200,
        body: { data: [{ id: "1", name: "A", creation_time: 1700000000, last_fired_time: 1700000100 }] },
      },
    ]);
    const out = await fetchAccountDatasets("tok", "act_123");
    expect(out).toEqual([{ id: "1", name: "A", code: null, createdAt: 1700000000000, lastFiredAt: 1700000100000 }]);
  });

  it("requests the pixel code on demand", async () => {
    const calls = stubFetch([{ status: 200, body: { data: [{ id: "1", name: "A", code: "<script/>" }] } }]);
    const out = await fetchAccountDatasets("tok", "123", true);
    expect(out[0].code).toBe("<script/>");
    expect(decodeURIComponent(String(calls[0][0]))).toContain("fields=id,name,code");
  });
});

describe("fetchBusinessDatasets / fetchDataset", () => {
  it("reads the business portfolio list (owned_pixels)", async () => {
    const calls = stubFetch([{ status: 200, body: { data: [{ id: "9", name: "Biz ds" }] } }]);
    await fetchBusinessDatasets("tok", "1024342030753199");
    expect(String(calls[0][0])).toContain("/1024342030753199/owned_pixels");
  });

  it("fetchDataset returns the node with its pixel code (the 'Copy code' snippet)", async () => {
    const calls = stubFetch([{ status: 200, body: { id: "9", name: "N", code: "fbq('init')" } }]);
    const d = await fetchDataset("tok", "9");
    expect(d.code).toBe("fbq('init')");
    expect(String(calls[0][0])).toContain("/v26.0/9?");
  });
});

describe("createMetaDataset", () => {
  it("creates via POST /act_<id>/adspixels and returns id + name", async () => {
    const calls = stubFetch([{ status: 200, body: { id: "4854449984841156" } }]);
    const d = await createMetaDataset("tok", "act_123", "Sales Campaign 27-10-26");
    expect(d).toEqual({ id: "4854449984841156", name: "Sales Campaign 27-10-26" });
    expect(String(calls[0][0])).toBe("https://graph.facebook.com/v26.0/act_123/adspixels");
    expect(String(calls[0][1]?.body)).toContain("name=Sales+Campaign+27-10-26");
  });

  it("rejects an empty name without calling Meta", async () => {
    const calls = stubFetch([{ status: 200, body: {} }]);
    await expect(createMetaDataset("tok", "act_123", "  ")).rejects.toThrow(/name is required/i);
    expect(calls).toHaveLength(0);
  });

  it("surfaces Meta's #6200 one-dataset-per-account rule", async () => {
    stubFetch([{ status: 400, body: { error: { message: "(#6200) A pixel already exists for this account", code: 6200 } } }]);
    const err = await createMetaDataset("tok", "act_123", "Dup").catch((e) => e);
    expect(err.message).toContain("already exists");
  });
});

describe("mergeDatasetLists", () => {
  const ds = (id: string, name: string, code: string | null = null): MetaDatasetSummary => ({
    id,
    name,
    code,
    createdAt: 1,
    lastFiredAt: null,
  });

  it("dedupes by id, accumulates sources, and keeps the code when any source has it", () => {
    const merged = mergeDatasetLists([
      { source: { kind: "business", externalId: "b1", label: "Biz" }, datasets: [ds("1", "Shared")] },
      {
        source: { kind: "account", externalId: "act_1", label: "act_1" },
        datasets: [ds("1", "Shared", "<code>"), ds("2", "Only here")],
      },
    ]);
    expect(merged).toHaveLength(2);
    const shared = merged.find((d) => d.id === "1")!;
    expect(shared.sources.map((s) => s.kind)).toEqual(["business", "account"]);
    expect(shared.code).toBe("<code>");
    expect(merged.find((d) => d.id === "2")!.sources).toHaveLength(1);
  });
});
