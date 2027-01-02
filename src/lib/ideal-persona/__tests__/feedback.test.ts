// Feedback analysis: the seven questions, the prompt carrying them and the generated persona, and the report from the AI writer.

import { describe, expect, it } from "vitest";
import type { IcpCall } from "../agent-config";
import { checkFeedback, checkFeedbackInput, customerProfile } from "../feedback-shape";
import { generateFeedback } from "../feedback";
import { checkPersona, type Persona, type PersonaInput } from "../persona";
import { partsText, feedbackPromptParts } from "../prompts";
import { BLUEPRINT } from "../report-blueprint";
import { makeReportWriter } from "../report";
import { ICP_AGENTS } from "../slugs";

const answers = { product: "A course on starting a digital agency", location: "Pune, India", industry: "Online education", niche: "", industryRate: "INR 15,000", pricing: "INR 10,000 to 25,000", usp: "Live mentoring every week" };
const input = { businessName: "Growth Lab", offer: "A course", market: "India", problem: "They cannot find clients" } as unknown as PersonaInput;
const persona = checkPersona({ name: "Asha", tagline: "I want my own income", whoTheyAre: "A parent at home.", goals: ["Earn from home"], pains: ["No clients"], objections: ["Is it a scam?"] }) as Persona;

describe("the answers", () => {
  it("needs every question except niche and the industry rate", () => {
    expect(checkFeedbackInput({ ...answers, industryRate: "don't know" })).toMatchObject({ ok: true, answers: { niche: "", industryRate: "" } });
    expect(checkFeedbackInput({ ...answers, usp: "" })).toEqual({ ok: false, error: 'Answer the question "USP".' });
  });
});

describe("the prompt", () => {
  it("carries both perspectives, the answers and the generated persona", () => {
    const text = partsText(feedbackPromptParts(answers, customerProfile(input, persona)));
    expect(text).toContain("You are a seasoned serial entrepreneur");
    expect(text).toContain("my ideal customer's perspective");
    expect(text).toContain("as a fellow serial entrepreneur");
    expect(text).toContain("based on real-time data");
    expect(text).toContain("My pricing range: INR 10,000 to 25,000");
    expect(text).toContain("Niche (if any): None");
    expect(text).not.toContain("<niche>");
    for (const part of ["Here is my ideal customer persona:", "Asha", "They cannot find clients", "Earn from home", "Is it a scam?"]) expect(text).toContain(part);
    expect(partsText(feedbackPromptParts(answers, "x", false))).not.toContain("real-time");
  });
});

describe("the generated persona", () => {
  it("carries the demographic and psychographic analysis", () => {
    const list = ["Time with family"];
    const analysed = { ...persona, analysis: {
      demographics: { ageRange: "30-45 years", gender: "Not enough information", income: "INR 9 lakh", education: "Graduate", jobTitles: ["Shop owner"], maritalStatus: "Married", interests: ["Cricket"] },
      psychographics: { goals: ["Own income"], motivations: [], aspirations: [], fears: ["Losing savings"], frustrations: [], beliefs: ["Skills can be learned"], values: list, attitudes: [], buyingTriggers: [], riskTolerance: "Low", trustFactors: ["Reviews"], purchaseObjections: [], decisionStyle: "Asks a friend" },
    } } as unknown as Persona;
    const text = customerProfile(input, analysed);
    for (const part of ["DEMOGRAPHIC ANALYSIS", "- Age range: 30-45 years", "- Minimum education: Graduate", "- Interests and hobbies: Cricket", "PSYCHOGRAPHIC ANALYSIS", "Losing savings", "Skills can be learned", "Time with family", "Risk tolerance:\n- Low", "Decision-making style:\n- Asks a friend"]) expect(text).toContain(part);
    expect(text).not.toContain("Not enough information");
  });
});

describe("the report", () => {
  it("is written from the prompt, without claiming web access when there is none, and is kept with the persona", async () => {
    const sent: { instructions: string; input: string }[] = [];
    const markdown = BLUEPRINT.feedback.flatMap((g) => g.sections).map((s) => `## ${s.heading}\n${Array.from({ length: s.min }, (_, i) => `- point ${i}`).join("\n")}`).join("\n\n");
    const call: IcpCall = { slug: ICP_AGENTS.report, stopped: false, why: "", model: "gpt-test", maxTokens: 16_000, key: "sk-test-0000", baseUrl: "https://api.openai.com/v1", system: (b) => b, log: () => {}, backup: async () => null, failed: () => {}, resting: () => false };
    const writer = makeReportWriter({
      env: { ICP_WEB_SEARCH: "off" } as unknown as NodeJS.ProcessEnv, open: () => call, sleep: async () => {},
      fetcher: async (_url, init) => {
        sent.push(JSON.parse(String(init.body)));
        return new Response(JSON.stringify({ status: "completed", output: [{ type: "message", content: [{ type: "output_text", text: markdown }] }] }), { status: 200 });
      },
    });
    const feedback = await generateFeedback(input, persona, answers, 0, writer);
    expect(sent).toHaveLength(BLUEPRINT.feedback.length); // no research and no five-year figures
    expect(sent[0].input).toContain("USP: Live mentoring every week");
    expect(sent[0].input).not.toContain("real-time");
    expect(feedback.report).toMatchObject({ searched: false });
    expect(feedback.report.markdown).toContain("# Feedback on your business: Growth Lab");
    expect(checkPersona({ ...persona, feedback })?.feedback?.answers).toEqual(answers);
    expect(checkFeedback({ answers, report: { markdown: "short" } })).toBeUndefined();
  });
});
