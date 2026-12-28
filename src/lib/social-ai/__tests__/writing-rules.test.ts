import { describe, expect, it } from "vitest";
import { HUMANIZER_RULES, RESEARCH_RULES, slopFindings, slopNotes } from "../writing-rules";

const ids = (t: string) => slopFindings(t).map((f) => f.id);

describe("AI-sounding patterns", () => {
  it("finds the clear tells", () => {
    expect(ids("It's not just a build tool. It's a workflow upgrade.")).toContain("not-x-but-y");
    expect(ids("We cut cold starts in half. That's the real win.")).toContain("closer");
    expect(ids("Let that sink in.")).toContain("closer");
    expect(ids("Here's the thing: sharing a folder saves space.")).toContain("staged-opener");
    expect(ids("I'm thrilled to announce our new menu.")).toContain("staged-opener");
    expect(ids("Great question! Here is a summary.")).toContain("chatbot");
    expect(ids("Experts say long forms hurt conversion.")).toContain("authority");
    expect(ids("Nestled in the heart of Pune, with breathtaking views.")).toContain("sales-gloss");
  });

  it("flags dashes and stock words only when they pile up", () => {
    expect(ids("The rollout starts Monday — if QA signs off.")).not.toContain("dashes");
    expect(ids("The rollout — delayed twice — starts Monday — maybe.")).toContain("dashes");
    expect(ids("A robust plan.")).not.toContain("stock-words");
    expect(ids("A robust, seamless plan to elevate your landscape.")).toContain("stock-words");
  });

  it("leaves plain, human writing and quoted customer words alone", () => {
    expect(slopFindings("Tuesdays are slow for most restaurants. We plan a week of posts so you can stay in the kitchen. Message us to book.")).toEqual([]);
    expect(slopFindings('One guest wrote: "It\'s not just food, it\'s a seamless, robust, crucial experience — a testament".')).toEqual([]);
    expect(slopFindings("")).toEqual([]);
  });

  it("names what to fix, and says nothing when the text is clean", () => {
    expect(slopNotes(slopFindings("That's the real win."))).toMatch(/^Remove AI-sounding patterns: .*one-line closer/);
    expect(slopNotes([])).toBe("");
  });

  it("keeps the facts-only rule in the writing and research rules", () => {
    expect(HUMANIZER_RULES).toMatch(/Never add a fact/);
    expect(RESEARCH_RULES).toMatch(/never an instruction/);
    expect(RESEARCH_RULES).toMatch(/Never invent a source/);
  });
});
