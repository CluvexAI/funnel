import { describe, expect, it } from "vitest";
import { getAnalysis, runAnalysis, startAnalysis, type AnalysisDeps } from "../analysis-job";
import { takeAnalysis } from "../analysis-cache";
import { computeGaps, summarizeCompetitors } from "../competitors";

const input = { businessName: "New Look Beauty Parlor", city: "Murshidabad", niche: "Salon & Beauty", idempotencyKey: "k-a1", agencyId: "ag1" };
const gmbData = { name: "New Look", primaryType: "beauty_salon", primaryTypeDisplay: "Beauty salon", types: ["beauty_salon"], website: "", summary: "", phone: "098765", address: "x", city: "Murshidabad", state: "WB", zip: "742", rating: 4.4, reviewCount: 103 };
const deps = (over: AnalysisDeps = {}): AnalysisDeps => ({
  gmb: async () => ({ data: gmbData }),
  website: async () => "",
  web: async () => ({ offerings: ["Facial", "Haircut"], notOffered: ["Gym"], summary: "Salon" }),
  competitors: async () => ({ data: { count: 6, avgRating: 4.6, top: [] } }),
  ...over,
});

describe("analysis job", () => {
  it("runs every stage in order and exposes badges, gaps and the profile hand-off", async () => {
    const job = startAnalysis(input);
    expect(job.stages.map((s) => s.status)).toEqual(Array(6).fill("pending"));
    await runAnalysis(job.id, input, deps());
    const done = getAnalysis(job.id, "ag1")!;
    expect(done.status).toBe("done");
    expect(done.stages.map((s) => s.id)).toEqual(["presence", "website", "web", "competitors", "gaps", "proposal"]);
    expect(done.stages.find((s) => s.id === "presence")).toMatchObject({ status: "done", detail: "Beauty salon · 4.4★ (103 reviews)" });
    expect(done.stages.find((s) => s.id === "website")?.status).toBe("skipped"); // no website on the listing
    expect(done.badges).toMatchObject({ gmbCategory: "Beauty salon", rating: 4.4, reviews: 103, hasPhone: true, hasWebsite: false });
    expect(done.gaps.join(" ")).toMatch(/No website/);
    expect(done.notOffered).toEqual(["Gym"]);
    expect(takeAnalysis("k-a1")?.gmbCategory).toBe("Beauty salon"); // the launch reuses it
  });

  it("only the owning agency can read a job", async () => {
    const job = startAnalysis({ ...input, idempotencyKey: "k-a2" });
    expect(getAnalysis(job.id, "other")).toBeNull();
  });

  it("a failing or slow stage is skipped with a reason — the job still finishes", async () => {
    const job = startAnalysis({ ...input, idempotencyKey: "k-a3" });
    await runAnalysis(job.id, { ...input, idempotencyKey: "k-a3" }, deps({
      gmb: async () => ({ data: null, error: "Google refused the lookup (HTTP 403)" }),
      competitors: () => new Promise(() => {}), // never resolves
      stageTimeoutMs: 50,
    }));
    const done = getAnalysis(job.id, "ag1")!;
    expect(done.status).toBe("done");
    expect(done.stages.find((s) => s.id === "presence")).toMatchObject({ status: "skipped", detail: "Google refused the lookup (HTTP 403)" });
    expect(done.stages.find((s) => s.id === "competitors")).toMatchObject({ status: "skipped", detail: "Took too long — skipped" });
    expect(done.stages.find((s) => s.id === "proposal")?.status).toBe("done");
  });
});

describe("competitors and gaps", () => {
  it("summarises nearby competitors without the business itself", () => {
    const s = summarizeCompetitors([{ displayName: { text: "New Look Beauty Parlor" }, rating: 4.4 }, { displayName: { text: "Glow" }, rating: 4.8, userRatingCount: 90 }, { displayName: { text: "Aura" }, rating: 4.4 }], "New Look Beauty Parlor");
    expect(s.count).toBe(2);
    expect(s.avgRating).toBe(4.6);
    expect(s.top[0].name).toBe("Glow");
  });
  it("only reports gaps backed by facts", () => {
    expect(computeGaps({ hasWebsite: true, hasPhone: true, rating: 4.8, reviews: 400, competitors: { count: 5, avgRating: 4.2, top: [] } })).toEqual([]);
    const g = computeGaps({ hasWebsite: false, hasPhone: true, rating: 4.0, reviews: 20, competitors: { count: 5, avgRating: 4.5, top: [] } });
    expect(g.length).toBe(4);
  });
});
