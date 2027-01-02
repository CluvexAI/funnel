import { describe, expect, it, vi } from "vitest";
import { researchCompetition } from "../competition";
import { checkCompetition, competitionMarkdown } from "../competition-shape";

const INPUT = { business: "Cluvex", offer: "Agency course", problem: "No idea how to start", market: "All over India", persona: "" };
const PLAN = JSON.stringify({ country: "IN", audiences: [{ label: "Freelancers", query: "start agency from home" }], products: [{ label: "Course", query: "digital agency course" }] });
const READ = JSON.stringify({ searches: [{ query: "digital agency course", takeaway: "Courses are generic.", competitors: [{ domain: "rival.com", offer: "A course", gap: "No mentoring" }, { domain: "made-up.com", offer: "x", gap: "y" }] }] });
const ENV = { DATAFORSEO_LOGIN: "a", DATAFORSEO_PASSWORD: "b" } as unknown as NodeJS.ProcessEnv;
const serp = () => new Response(JSON.stringify({ tasks: [{ status_code: 20000, cost: 0.002, result: [{ items: [
  { type: "organic", domain: "www.rival.com", url: "https://www.rival.com/course", title: "Rival course", rank_group: 1 },
  { type: "organic", domain: "youtube.com", url: "https://youtube.com/x", title: "Video", rank_group: 2 },
  { type: "ai_overview", markdown: "See it.", references: [{ url: "https://www.rival.com/course" }, { url: "https://cited.in/guide" }] },
] }] }] }), { status: 200 });
const ask = async (_s: string, user: string) => (user.startsWith("Business: Cluvex\nSells: Agency course\n\nResults") ? READ : PLAN);

describe("researchCompetition", () => {
  it("returns both heads from real results and ignores companies the writer invents", async () => {
    const record = vi.fn();
    const c = (await researchCompetition(INPUT, ask, { env: ENV, fetcher: (async () => serp()) as typeof fetch, record }, 0))!;
    expect(c.country).toBe("India");
    expect(c.audience[0].label).toBe("Freelancers");
    expect(c.product[0].rows).toEqual([expect.objectContaining({ domain: "rival.com", rank: 1, aiCited: true, gap: "No mentoring" })]);
    expect(c.product[0].platforms).toEqual(["youtube.com"]);
    // no reading for this search: the results themselves are listed, including a site only the AI Overview cites
    expect(c.audience[0].rows.map((r) => [r.domain, r.rank])).toEqual([["rival.com", 1], ["cited.in", null]]);
    expect(record).toHaveBeenCalledWith("ideal-persona-competition", 2, 0.004, "Cluvex", 0);
    const md = competitionMarkdown(c);
    expect(md).toContain("### Audience-wise competition");
    expect(md).toContain("### Product/Service-wise competition");
    expect(md).not.toContain("made-up.com");
    expect(checkCompetition(JSON.parse(JSON.stringify(c)))).toEqual(c);
  });

  it("asks nothing when no search data is connected", async () => {
    const never = vi.fn();
    expect(await researchCompetition(INPUT, never, { env: {} as NodeJS.ProcessEnv })).toBeNull();
    expect(never).not.toHaveBeenCalled();
  });

  it("fails when no search answers", async () => {
    const fetcher = (async () => new Response("", { status: 500 })) as typeof fetch;
    await expect(researchCompetition(INPUT, ask, { env: ENV, fetcher, record: vi.fn() })).rejects.toThrow(/did not answer/);
  });

  it("drops stored links that are not web addresses", () => {
    expect(checkCompetition({ audience: [{ label: "A", rows: [{ domain: "x", url: "javascript:alert(1)" }] }] })!.audience[0].rows).toEqual([]);
  });
});
