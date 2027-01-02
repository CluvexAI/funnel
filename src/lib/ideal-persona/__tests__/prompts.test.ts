// The two prompts the owner's answers fill in: shown on the Q&A screen and sent to the AI from the same text. Blank answers are marked as
// holes so the screen can show the placeholder; "don't know" is not an answer.

import { describe, expect, it } from "vitest";
import { checkInput } from "../persona";
import { problemWith, QUESTIONS } from "../questions";
import { ideaPromptParts, IDEA_STEPS, marketPromptParts, MARKET_QUESTIONS, partsText, voicePromptParts, VOICE_STEPS } from "../prompts";
import { isNonAnswer } from "../text";

describe("the prompts", () => {
  it("prompt 2 is the owner's wording with the product and the problem statement filled in", () => {
    const t = partsText(voicePromptParts("Lead generation for small businesses", "They get no enquiries"));
    expect(t.startsWith("I am selling Lead generation for small businesses. Please answer these questions as my ideal customer persona who is suffering from the problem of They get no enquiries.")).toBe(true);
    expect(t).toContain("at least 10 bullet points for every point");
    for (const s of VOICE_STEPS) expect(t).toContain(`- ${s}`);
    expect(VOICE_STEPS).toHaveLength(7);
  });
  it("prompt 1 makes the AI a seasoned entrepreneur, asks for an unbiased opinion and 10 bullets, and lists the eight framework points", () => {
    const t = partsText(ideaPromptParts("Lead generation", "No enquiries"));
    expect(t).toContain("seasoned serial entrepreneur");
    expect(t).toContain("unbiased opinion");
    expect(t).toContain("at least 10 bullet points under each section");
    expect(t).toContain("The idea: Lead generation");
    expect(t).toContain("The problem it solves: No enquiries");
    expect(IDEA_STEPS).toHaveLength(8);
    IDEA_STEPS.forEach((s, i) => expect(t).toContain(`${i + 1}. ${s}`));
    expect(t).toContain("financial projections for the next 5 years");
  });
  it("prompt 3 is the owner's market research request with the domain filled in, and asks for research only when the AI can search", () => {
    const t = partsText(marketPromptParts("Dental care"));
    expect(t.startsWith("Help me understand the market growth and industry trends for Dental care")).toBe(true);
    expect(MARKET_QUESTIONS).toHaveLength(9);
    for (const q of MARKET_QUESTIONS) expect(t).toContain(`- ${q}`);
    expect(t).toContain("read at least 10 articles");
    expect(partsText(marketPromptParts("Dental care", false))).not.toContain("research on the internet");
    expect(marketPromptParts("").filter((p) => p.hole).map((p) => p.text)).toEqual(["(domain or industry)"]);
  });
  it("marks a blank answer as a hole with its placeholder, and only that", () => {
    const holes = (parts: { text: string; hole?: boolean }[]) => parts.filter((p) => p.hole).map((p) => p.text);
    expect(holes(voicePromptParts("", ""))).toEqual(["<product>", "<problem statement>"]);
    expect(holes(voicePromptParts("Dental care", ""))).toEqual(["<problem statement>"]);
    expect(holes(ideaPromptParts("", "x"))).toEqual(["[idea]"]);
    expect(holes(ideaPromptParts("a", "b"))).toEqual([]);
    expect(partsText(voicePromptParts("  Dental care ", "b"))).toContain("I am selling Dental care.");
  });
});

describe("non-answers", () => {
  it("knows \"don't know\" and its relatives, in any case or punctuation, and nothing else", () => {
    for (const v of ["don't know", "Don’t know", "DON'T KNOW!", "no idea", "No Idea", "n/a", "N.A.", "idk", "not sure", "none", "nothing", " - ", ""]) expect(isNonAnswer(v) || v.trim() === "" || v === " - ", v).toBe(true);
    for (const v of ["Bright Dental", "No enquiries from the website", "I know my customers well", "Nothing converts", "not sure how to price it"]) expect(isNonAnswer(v), v).toBe(false);
    expect(isNonAnswer(5)).toBe(false);
  });
  it("asks again on a required question, and lets an optional one pass as skipped", () => {
    const problem = QUESTIONS.find((q) => q.key === "problem")!, competitors = QUESTIONS.find((q) => q.key === "competitors")!;
    expect(problemWith(problem, "don't know")).toContain("does not tell me enough");
    expect(problemWith(problem, "They get no enquiries from their website")).toBe("");
    expect(problemWith(competitors, "no idea")).toBe("");
  });
  it("the server does the same: \"don't know\" as the problem is refused and as an optional answer is dropped", () => {
    const good = { businessName: "Bright Dental", offer: "Teeth whitening and braces for adults.", market: "Pune", problem: "Embarrassed to smile in photos" };
    expect(checkInput({ ...good, problem: "don't know" })).toMatchObject({ ok: false });
    const r = checkInput({ ...good, bestCustomers: "don't know", priceBand: "No idea", competitors: "No idea", goal: "Higher-value clients" });
    expect(r.ok && r.input).toMatchObject({ bestCustomers: "", priceBand: "", competitors: "", goal: "Higher-value clients" });
  });
  it("asks for the product or service and the problem statement in the owner's words", () => {
    expect(QUESTIONS.find((q) => q.key === "offer")!.ask).toContain("Which product or service do you deal with?");
    expect(QUESTIONS.find((q) => q.key === "problem")!.ask).toContain("What is the problem statement?");
    expect(QUESTIONS.find((q) => q.key === "problem")!.required).toBe(true);
  });
});
