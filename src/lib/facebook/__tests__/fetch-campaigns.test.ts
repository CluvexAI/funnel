// fetchCampaigns — callers treat the listing as the authoritative "what exists on
// Meta" set (sync drops campaigns missing from it), so it must follow paging and be
// complete beyond one page of 100.

import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchCampaigns } from "../ads";

afterEach(() => {
  vi.unstubAllGlobals();
});

interface Page {
  data: Record<string, unknown>[];
  paging?: { next?: string; cursors?: { after?: string } };
}

function stubPagedFetch(pages: Page[]): string[] {
  const urls: string[] = [];
  let i = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL | Request) => {
      urls.push(String(input));
      const p = pages[Math.min(i++, pages.length - 1)];
      return new Response(JSON.stringify(p), { status: 200 });
    }),
  );
  return urls;
}

describe("fetchCampaigns", () => {
  it("follows paging and returns every campaign exactly once", async () => {
    const urls = stubPagedFetch([
      {
        data: [{ id: "1", name: "A" }, { id: "2", name: "B" }],
        paging: { next: "https://graph.facebook.com/v26.0/…", cursors: { after: "cursor-1" } },
      },
      {
        data: [{ id: "2", name: "B" }, { id: "3", name: "C" }],
        paging: { cursors: { after: "cursor-2" } }, // no next → last page
      },
    ]);

    const out = await fetchCampaigns("tok", "act_123");
    expect(out.map((c) => c.id)).toEqual(["1", "2", "3"]);
    expect(urls).toHaveLength(2);
    expect(urls[0]).toContain("limit=100");
    expect(urls[0]).toContain("/act_123/campaigns");
    expect(urls[1]).toContain("after=cursor-1");
  });

  it("stops when the cursor stops advancing (no infinite loop)", async () => {
    stubPagedFetch([{ data: [{ id: "1", name: "A" }], paging: { next: "x", cursors: { after: "same" } } }]);
    const out = await fetchCampaigns("tok", "123");
    expect(out).toHaveLength(1);
  });

  it("maps budgets to whole currency and times to epoch ms", async () => {
    stubPagedFetch([
      {
        data: [
          {
            id: "1",
            name: "A",
            status: "ACTIVE",
            effective_status: "ACTIVE",
            objective: "OUTCOME_SALES",
            daily_budget: "60000",
            created_time: 1700000000,
            updated_time: "2023-11-14T22:13:20+0000",
          },
        ],
      },
    ]);
    const out = await fetchCampaigns("tok", "123");
    expect(out[0].dailyBudget).toBe(600);
    expect(out[0].createdAt).toBe(1700000000000);
    expect(out[0].updatedAt).toBe(Date.parse("2023-11-14T22:13:20+0000"));
    expect(out[0].objective).toBe("OUTCOME_SALES");
  });

  it("throws Meta's error instead of returning a partial listing", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ error: { message: "Invalid OAuth access token" } }), { status: 400 })),
    );
    await expect(fetchCampaigns("tok", "123")).rejects.toThrow(/Invalid OAuth access token/);
  });
});
