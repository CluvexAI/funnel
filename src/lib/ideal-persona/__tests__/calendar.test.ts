// Content calendar: the framework and company details, the prompt carrying them with the persona's psychographics, and the daily tables.

import { describe, expect, it } from "vitest";
import type { IcpCall } from "../agent-config";
import { generateCalendar, generateRewrite, rewriteText } from "../calendar";
import { checkCalendarInput, checkRewriteInput, checkRewrites, psychographicsText } from "../calendar-shape";
import { checkPersona, type Persona, type PersonaInput } from "../persona";
import { calendarPromptParts, partsText, rewritePromptParts } from "../prompts";
import { BLUEPRINT } from "../report-blueprint";
import { makeReportWriter } from "../report";
import { ICP_AGENTS } from "../slugs";

const answers = { framework: "PAS" as const, service: "Agency coaching", location: "India", industry: "Online education" };
const input = { businessName: "Growth Lab", offer: "A course", market: "India" } as unknown as PersonaInput;
const base = checkPersona({ name: "Asha", whoTheyAre: "A parent at home.", goals: ["Earn"], pains: ["No clients"] }) as Persona;
const persona = { ...base, analysis: { psychographics: { goals: ["Own income"], motivations: [], aspirations: [], fears: ["Losing savings"], frustrations: [], beliefs: [], values: [], attitudes: [], buyingTriggers: [], riskTolerance: "Low", trustFactors: [], purchaseObjections: [], decisionStyle: "" } } } as unknown as Persona;

describe("the answers", () => {
  it("needs a known framework and all three company details", () => {
    expect(checkCalendarInput(answers)).toMatchObject({ ok: true });
    expect(checkCalendarInput({ ...answers, framework: "XYZ" })).toMatchObject({ ok: false });
    expect(checkCalendarInput({ ...answers, industry: "" })).toEqual({ ok: false, error: 'Answer the question "Industry".' });
  });
});

describe("the prompt", () => {
  it("is the owner's, with the framework, the company details and the psychographics", () => {
    const text = partsText(calendarPromptParts(answers, psychographicsText(persona)));
    for (const part of ["framework, PAS (Problem/Pain Point, Agitation, Solution)", "Instagram, Twitter & LinkedIn", "posting everyday", "table format", "- Service: Agency coaching", "- Location: India", "- Industry: Online education", "Here are my ICP psychographics:", "Losing savings", "Risk tolerance:\n- Low"]) expect(text).toContain(part);
  });
});

describe("the calendar", () => {
  it("is written as 30 daily rows without a web search, and kept with the persona", async () => {
    const sent: { input: string; tools?: unknown }[] = [];
    const call: IcpCall = { slug: ICP_AGENTS.report, stopped: false, why: "", model: "gpt-test", maxTokens: 16_000, key: "sk-test-0000", baseUrl: "https://api.openai.com/v1", system: (b) => b, log: () => {}, backup: async () => null, failed: () => {}, resting: () => false };
    const writer = makeReportWriter({
      env: {} as unknown as NodeJS.ProcessEnv, open: () => call, sleep: async () => {},
      fetcher: async (_url, init) => {
        const body = JSON.parse(String(init.body));
        sent.push(body);
        const group = BLUEPRINT.calendar.find((g) => body.input.includes(`## ${g.sections[0].heading}\n`))!;
        const rows = Array.from({ length: 10 }, (_, i) => `| ${i + 1} | Topic ${i} | An Instagram caption for the day | A short tweet for the day | A LinkedIn post for the day |`).join("\n");
        const text = `## ${group.sections[0].heading}\n\n| Day | Topic | Instagram | Twitter | LinkedIn |\n| --- | --- | --- | --- | --- |\n${rows}`;
        return new Response(JSON.stringify({ status: "completed", output: [{ type: "message", content: [{ type: "output_text", text }] }] }), { status: 200 });
      },
    });
    const calendar = await generateCalendar(input, persona, answers, 0, writer);
    expect(sent).toHaveLength(3);
    expect(sent.every((s) => !s.tools)).toBe(true);
    for (const heading of ["Days 1 to 10", "Days 11 to 20", "Days 21 to 30"]) expect(calendar.report.markdown).toContain(heading);
    expect(checkPersona({ ...base, calendar })?.calendar?.answers).toEqual(answers);
  });
});

const post = "Nobody tells you that your first client is the hardest. Here is how I got mine in 7 days without a portfolio.";

describe("rewriting a viral post", () => {
  it("needs a framework and a real post, and refuses an empty or a non-answer", () => {
    expect(checkRewriteInput({ framework: "BAB", post })).toMatchObject({ ok: true, answers: { framework: "BAB", post } });
    expect(checkRewriteInput({ framework: "XYZ", post })).toMatchObject({ ok: false });
    expect(checkRewriteInput({ framework: "AIDA", post: "" })).toMatchObject({ ok: false });
    expect(checkRewriteInput({ framework: "AIDA", post: "short" })).toMatchObject({ ok: false });
    expect(checkRewriteInput({ framework: "AIDA", post: "don't know" })).toMatchObject({ ok: false });
  });

  it("sends the owner's prompt: the post, then 'Rewrite using' the framework", () => {
    const text = partsText(rewritePromptParts({ framework: "FAB", post }, ""));
    expect(text).toBe(`${post} - Rewrite using FAB (Features, Advantages and Benefits)`);
    expect(partsText(rewritePromptParts({ framework: "PAS", post }, psychographicsText(persona)))).toContain("Here are my ICP psychographics");
    expect(rewritePromptParts({ framework: "AIDA", post: "" }, "").some((p) => p.hole && p.text === "<post content>")).toBe(true);
  });

  it("is written in one call without a web search and kept newest first with the persona", async () => {
    const sent: { input: string; tools?: unknown }[] = [];
    const call: IcpCall = { slug: ICP_AGENTS.report, stopped: false, why: "", model: "gpt-test", maxTokens: 16_000, key: "sk-test-0000", baseUrl: "https://api.openai.com/v1", system: (b) => b, log: () => {}, backup: async () => null, failed: () => {}, resting: () => false };
    const writer = makeReportWriter({
      env: {} as unknown as NodeJS.ProcessEnv, open: () => call, sleep: async () => {},
      fetcher: async (_url, init) => {
        sent.push(JSON.parse(String(init.body)));
        const text = "## Rewritten post\n\nStruggling to land your first client? It feels impossible, then you find the 7-day method.\n\nFramework: Problem, Agitation, Solution";
        return new Response(JSON.stringify({ status: "completed", output: [{ type: "message", content: [{ type: "output_text", text }] }] }), { status: 200 });
      },
    });
    const first = await generateRewrite(input, persona, { framework: "PAS", post }, 1000, writer);
    const second = await generateRewrite(input, persona, { framework: "AIDA", post }, 2000, writer);
    expect(sent).toHaveLength(2);
    expect(sent.every((x) => !x.tools)).toBe(true);
    expect(sent[0].input).toContain(`${post} - Rewrite using PAS`);
    expect(first.text).toBe("Struggling to land your first client? It feels impossible, then you find the 7-day method.\n\nFramework: Problem, Agitation, Solution");
    expect(first.text).not.toContain("Rewritten post");
    const kept = checkPersona({ ...base, rewrites: [second, first] })?.rewrites;
    expect(kept?.map((r) => r.answers.framework)).toEqual(["AIDA", "PAS"]);
  });

  it("drops damaged stored rewrites and keeps only ten", () => {
    expect(checkRewrites("nope")).toEqual([]);
    expect(checkRewrites([{ answers: { framework: "ZZZ", post }, text: "x", createdAt: 1 }, { answers: { framework: "BAB", post }, text: "", createdAt: 1 }])).toEqual([]);
    const many = Array.from({ length: 14 }, (_, i) => ({ answers: { framework: "BAB", post }, text: `text ${i}`, createdAt: i + 1 }));
    expect(checkRewrites(many)).toHaveLength(10);
  });

  it("strips the title and the heading from the writer's Markdown", () => {
    expect(rewriteText("# Viral post rewrite: Growth Lab\n\n## Rewritten post\n\nHello there.")).toBe("Hello there.");
  });
});
