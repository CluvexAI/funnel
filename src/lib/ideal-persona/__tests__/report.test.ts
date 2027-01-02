// The two ChatGPT-style reports: the owner's exact prompt goes to OpenAI, the Markdown answer is kept as written, the evaluation searches the
// web when the account can, and every way it can fail is handled (no search, a short answer, quota, a paused agent, no key).

import { describe, expect, it } from "vitest";
import type { IcpCall } from "../agent-config";
import { BLUEPRINT, sectionsOf, shortfalls } from "../report-blueprint";
import { makeReportWriter, promptFor, readOutput, systemFor } from "../report";
import { ICP_AGENTS } from "../slugs";
import type { PersonaInput } from "../persona";

const input = { businessName: "Growth Lab", offer: "a course that shows people how to start a digital agency from home", problem: "They want to earn from home but do not know how to start", market: "India", priceBand: "", goal: "", extra: "", competitors: "Digital Vidya" } as unknown as PersonaInput;
const body = (text: string, extra: object = {}) => ({
  status: "completed",
  output: [{ type: "web_search_call", status: "completed" }, { type: "message", content: [{ type: "output_text", text, annotations: [
    { type: "url_citation", url: "https://example.com/report?utm_source=openai", title: "Example report" },
    { type: "url_citation", url: "https://example.com/report?utm_source=openai", title: "Example report again" },
    { type: "url_citation", url: "javascript:alert(1)", title: "bad" },
    { type: "url_citation", url: "https://other.example/page?x=1&utm_source=openai", title: "" },
  ] }] }],
  usage: { input_tokens: 11, output_tokens: 22 },
  ...extra,
});
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status });

interface Sent { url: string; body: Record<string, unknown> }
function setup(answer: (sent: Sent, n: number) => Response, over: Partial<IcpCall> = {}, env: Record<string, string> = {}, competition?: Parameters<typeof makeReportWriter>[0] extends infer O ? NonNullable<O> extends { competition?: infer C } ? C : never : never) {
  const sent: Sent[] = [], logs: Parameters<IcpCall["log"]>[0][] = [], failed: [string, string][] = [];
  const fetcher = async (url: string, init: RequestInit) => {
    if (url.endsWith("/models")) return json({ data: [] });
    const b = JSON.parse(String(init.body ?? "{}"));
    sent.push({ url, body: b });
    return answer({ url, body: b }, sent.length);
  };
  const call: IcpCall = { slug: ICP_AGENTS.report, stopped: false, why: "", model: "gpt-test", maxTokens: 16_000, key: "sk-test-secret-0000", baseUrl: "https://api.openai.com/v1", system: (b) => `${b}\nADMIN-ADDITION`, log: (r) => { logs.push(r); }, backup: async () => null, failed: (m, r) => { failed.push([m, r]); }, resting: () => false, ...over };
  const write = makeReportWriter({ env: env as unknown as NodeJS.ProcessEnv, fetcher, open: () => call, sleep: async () => {}, competition });
  return { write, sent, logs, failed };
}

describe("the prompt", () => {
  it("is the owner's exact prompt, plus what they said about their business", () => {
    const p = promptFor("evaluation", input);
    expect(p).toContain("You are a seasoned serial entrepreneur who has started multiple companies.");
    expect(p).toContain("real-time data");
    expect(p).toContain("The idea: a course that shows people how to start a digital agency from home");
    expect(p).toContain("The problem it solves: They want to earn from home");
    expect(p).toContain("Competitors the owner named: Digital Vidya");
    const v = promptFor("voice", input);
    expect(v).toContain("I am selling a course that shows people how to start a digital agency from home.");
    expect(v).toContain("suffering from the problem of They want to earn from home");
    expect(v).toContain("Use markdown for better readability");
  });
  it("does not ask for sources when search is off", () => {
    const off = promptFor("evaluation", input, false);
    expect(off).toContain("provide an unbiased opinion. Always provide at least 10 bullet points");
    expect(off).not.toContain("cite your sources");
  });
  it("never claims web access when it cannot search", () => {
    expect(systemFor("evaluation", "search")).toContain("You can search the web");
    expect(systemFor("evaluation", "notes")).toContain("research notes");
    expect(systemFor("evaluation", "offline")).toContain("You cannot browse the web");
    expect(systemFor("evaluation", "offline")).not.toContain("You can search the web");
    expect(systemFor("voice", "offline")).toContain("first person");
  });
});

describe("reading the answer", () => {
  it("takes the text, and only real web pages as sources, once each, without OpenAI's tracking tag", () => {
    const r = readOutput(body("Hello") as never);
    expect(r.text).toBe("Hello");
    expect(r.sources).toEqual([{ title: "Example report", url: "https://example.com/report" }, { title: "other.example", url: "https://other.example/page?x=1" }]);
    expect(r.incomplete).toBe(false);
    expect(readOutput(null)).toEqual({ text: "", sources: [], incomplete: false });
  });
});

/** A full answer for whichever group is asked for. */
const fullGroup = (prompt: string): string => {
  const all = [...BLUEPRINT.evaluation, ...BLUEPRINT.voice, ...BLUEPRINT.market];
  const now = prompt.slice(prompt.indexOf("Write now:"));
  const group = all.find((g) => now.includes(`## ${g.sections[0].heading}\n`))!;
  return group.sections.map((x) => `## ${x.heading}\n\nA sentence.\n\n${"- a specific point\n".repeat(x.min)}`).join("\n");
};
const plain = (text: string, extra: object = {}) => json({ status: "completed", output: [{ type: "message", content: [{ type: "output_text", text, annotations: [] }] }], usage: { input_tokens: 1, output_tokens: 2 }, ...extra });
const five = (n: number) => [n, n * 2, n * 3, n * 4, n * 5];
const DRIVERS = JSON.stringify({ currency: "₹", market: { tam: { customers: 100_000, spend: 50_000, who: "All" }, sam: { customers: 15_000, spend: 50_000, who: "Looking" }, som: { customers: 500, spend: 50_000, who: "Ours" } }, streams: [{ name: "Course", customers: five(10), price: five(1000) }], costs: [{ name: "Ads", amounts: five(4000) }], assumptions: ["One cohort a month"] });
const isDrivers = (s: Sent) => String(s.body.input).includes("Estimate only the drivers");
const good = (s: Sent) => (s.body.tools ? json(body("RESEARCH-NOTES https://example.com/report")) : plain(isDrivers(s) ? DRIVERS : fullGroup(String(s.body.input))));
const writes = (sent: Sent[]) => sent.filter((s) => !s.body.tools && !isDrivers(s));

describe("the outline", () => {
  it("finds missing sections and counts list items and table rows", () => {
    const g = BLUEPRINT.evaluation[1];
    expect(shortfalls("", g).map((f) => f.missing)).toEqual([true, true]);
    const md = `## 4. Total addressable market\n\n| a | b |\n|---|---|\n${"| 1 | 2 |\n".repeat(10)}\n## 5. Competition analysis\n\n### Direct\n- one\n`;
    expect(shortfalls(md, g)).toEqual([{ heading: "5. Competition analysis", min: 10, found: 1, missing: false }]);
  });
});

describe("the market report", () => {
  it("answers the nine questions about the industry, with the figures the evaluation measured", async () => {
    const t = setup(good);
    let measured: unknown;
    await t.write("evaluation", input, 5, "", { give: (m) => { measured = m; } });
    const before = t.sent.length;
    const r = await t.write("market", { ...input, industry: "agency training" }, 5, "", { take: Promise.resolve(measured as never) });
    for (const x of sectionsOf("market")) expect(r.markdown).toContain(`## ${x.heading}`);
    expect(r.markdown).toContain("# Market growth and industry trends");
    expect(r.markdown).toContain("TAM");
    const mine = t.sent.slice(before);
    expect(String(mine[0].body.input)).toContain("industry trends for agency training");
    expect(mine[0].body.tools).toEqual([{ type: "web_search" }]);
    expect(mine.some(isDrivers)).toBe(false); // the figures are not estimated a second time
  });
});

describe("the idea evaluation", () => {
  it("puts live competitor data under its two heads and does not ask the writer for that section", async () => {
    const group = { label: "Freelancers", query: "start an agency", takeaway: "", platforms: [], rows: [{ domain: "rival.com", url: "https://rival.com/", title: "Rival", rank: 1, aiCited: true, offer: "A course", gap: "" }] };
    const t = setup(good, {}, {}, async () => ({ country: "India", checkedAt: 0, audience: [group], product: [group] }));
    const r = await t.write("evaluation", input, 5);
    expect(r.competition?.audience[0].label).toBe("Freelancers");
    expect(r.markdown).toContain("### Audience-wise competition");
    expect(r.markdown).toContain("### Product/Service-wise competition");
    expect(r.markdown.indexOf("## 5. Competition analysis")).toBeLessThan(r.markdown.indexOf("## 6."));
    expect(writes(t.sent).some((s) => String(s.body.input).includes("5. Competition analysis: "))).toBe(false);
  });

  it("researches first, then writes every section of the outline from the same notes", async () => {
    const t = setup(good);
    const r = await t.write("evaluation", input, 5, "PERSONA-BRIEF");
    expect(r).toMatchObject({ searched: true, provider: "openai", model: "gpt-test", createdAt: 5 });
    expect(r.sources).toHaveLength(2);
    expect(t.sent[0].body.tools).toEqual([{ type: "web_search" }]);
    expect(writes(t.sent)).toHaveLength(BLUEPRINT.evaluation.length);
    for (const s of writes(t.sent)) {
      expect(String(s.body.input)).toContain("The idea: a course that shows people how to start a digital agency from home");
      expect(String(s.body.input)).toContain("RESEARCH-NOTES");
      expect(String(s.body.input)).toContain("PERSONA-BRIEF");
      expect(String(s.body.instructions)).toContain("ADMIN-ADDITION");
    }
    for (const x of sectionsOf("evaluation")) expect(r.markdown).toContain(`## ${x.heading}`);
    expect(t.logs).toHaveLength(BLUEPRINT.evaluation.length + 2); // research, drivers, then the groups
    expect(JSON.stringify(t.logs)).not.toContain("sk-test-secret");
  });

  it("calculates the market size and the five years from the drivers, starting next year", async () => {
    const t = setup(good);
    const r = await t.write("evaluation", input, Date.UTC(2026, 11, 30));
    expect(r.markdown).toContain("| **TAM** | All | 1,00,000 | ₹50,000 | ₹500 Crore |");
    expect(r.markdown).toContain("| 2027 | ₹10,000 | ₹4,000 | ₹6,000 |");
    expect(r.markdown).toContain("| 2031 | ₹2,50,000 | ₹20,000 | ₹2,30,000 |");
    expect(String(writes(t.sent)[0].body.input)).toContain("Calculated figures for this report");
  });

  it("says the figures are missing, rather than letting the writer make totals up, when the drivers cannot be used twice", async () => {
    const t = setup((s) => (isDrivers(s) ? plain("no idea") : good(s)));
    const r = await t.write("evaluation", input);
    expect(t.sent.filter(isDrivers)).toHaveLength(2);
    expect(r.markdown).toContain("The figures could not be calculated this time");
  });

  it("is written without search, and says so, when web search is refused or off", async () => {
    const refused = setup((s) => (s.body.tools ? json({}, 400) : good(s)));
    const r = await refused.write("evaluation", input);
    expect(r).toMatchObject({ searched: false, sources: [] });
    expect(String(writes(refused.sent)[0].body.instructions)).toContain("You cannot browse the web");
    expect(String(writes(refused.sent)[0].body.input)).not.toContain("cite your sources");
    const off = setup(good, {}, { ICP_WEB_SEARCH: "off" });
    await off.write("evaluation", input);
    expect(off.sent.some((s) => s.body.tools)).toBe(false);
  });

  it("asks once more for a thin group only, and keeps the fuller answer", async () => {
    let thin = true;
    const t = setup((s) => {
      const prompt = String(s.body.input);
      if (!s.body.tools && !isDrivers(s) && thin && prompt.includes("Write now:\n## 6.")) { thin = false; return plain("## 6. Unique selling proposition\n\n- only one\n\n## 7. Revenue models\n\n- only one"); }
      return good(s);
    });
    const r = await t.write("evaluation", input);
    expect(writes(t.sent)).toHaveLength(BLUEPRINT.evaluation.length + 1); // one group asked twice
    expect(String(t.sent.at(-1)!.body.input)).toContain("had 1 points and needs at least 12");
    expect(r.markdown).not.toContain("only one");
  });

  it("notes a part that reached its length limit", async () => {
    const t = setup((s) => (s.body.tools || isDrivers(s) ? good(s) : plain(fullGroup(String(s.body.input)), { status: "incomplete" })));
    expect((await t.write("evaluation", input)).markdown).toContain("cut off here");
  });
});

describe("the customer in their own words", () => {
  it("is written without search, in the customer's voice, with every section", async () => {
    const t = setup(good);
    const r = await t.write("voice", input);
    expect(t.sent).toHaveLength(BLUEPRINT.voice.length);
    expect(t.sent.some((s) => s.body.tools)).toBe(false);
    expect(String(t.sent[0].body.instructions)).toContain("first person");
    expect(r).toMatchObject({ searched: false, sources: [] });
    for (const x of sectionsOf("voice")) expect(r.markdown).toContain(`## ${x.heading}`);
  });
});

describe("when it cannot be written", () => {
  it("refuses an answer that has none of the sections", async () => {
    const t = setup(() => plain("Too short."));
    await expect(t.write("evaluation", input)).rejects.toMatchObject({ code: "bad_answer" });
  });

  it("says why, and never repeats the key: quota, a refused key", async () => {
    const quota = setup(() => json({ error: { message: "quota sk-test-secret-0000" } }, 429));
    const e = await quota.write("voice", input).catch((x) => x);
    expect(e).toMatchObject({ code: "busy" });
    expect(e.message).not.toContain("sk-test-secret");
    expect(quota.failed[0]).toEqual(["gpt-test", "429"]);
    const refused = setup(() => json({}, 401));
    await expect(refused.write("voice", input)).rejects.toMatchObject({ code: "rejected" });
  });

  it("waits and asks again once when the account is busy", async () => {
    const seen = new Set<string>();
    const t = setup((s) => { const k = String(s.body.input); if (!seen.has(k)) { seen.add(k); return json({}, 429); } return good(s); });
    expect((await t.write("voice", input)).provider).toBe("openai");
    expect(t.failed).toEqual([]);
  });

  it("hands over to the Decision chain when OpenAI cannot answer", async () => {
    const t = setup(() => json({}, 429), { backup: async (b) => ({ text: b.user.includes("Estimate only the drivers") ? DRIVERS : fullGroup(b.user), model: "claude-sonnet-5-5", reason: "busy", tokensIn: 1, tokensOut: 2, via: "claude" as const }) });
    const r = await t.write("evaluation", input);
    expect(r).toMatchObject({ searched: false, provider: "anthropic", model: "claude-sonnet-5-5", sources: [] });
    expect(t.logs.some((l) => l.engine === "provider-backup" && l.failoverReason === "busy")).toBe(true);
  });

  it("goes straight to the chain while OpenAI is resting", async () => {
    const t = setup(good, { resting: () => true, backup: async (b) => ({ text: b.user.includes("Estimate only the drivers") ? DRIVERS : fullGroup(b.user), model: "claude-sonnet-5-5", reason: "cooling-down", tokensIn: 0, tokensOut: 0, via: "claude" as const }) });
    expect((await t.write("voice", input)).provider).toBe("anthropic");
    expect(t.sent).toHaveLength(0);
  });

  it("does nothing when the admin has paused the agent, and says the writer is not set up with no key", async () => {
    const paused = setup(good, { stopped: true, why: "paused" });
    await expect(paused.write("voice", input)).rejects.toMatchObject({ code: "paused" });
    expect(paused.sent).toHaveLength(0);
    const nokey = setup(good, { key: "" });
    await expect(nokey.write("voice", input)).rejects.toMatchObject({ code: "not_configured" });
  });
});
