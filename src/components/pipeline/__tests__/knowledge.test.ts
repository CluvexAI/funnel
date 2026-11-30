// Voice plan §13 — knowledge retrieval: chunking, grounded answers with citations,
// and the hand-off rule when nothing relevant is found.

import { describe, expect, it } from "vitest";
import { agentConfigOf, createPipeline } from "../store";
import { initAgentConfig } from "../agent";
import { answerWithCitations, chunkText, citeLabels, searchKnowledge } from "../knowledge";
import type { AgentConfig, KnowledgeSource } from "../types";

function scene(faq: { q: string; a: string }[] = []) {
  const pipeline = createPipeline(`KB ${Math.random().toString(36).slice(2)}`);
  initAgentConfig(pipeline.id);
  const cfg = agentConfigOf(pipeline.id)!;
  const config: AgentConfig = { ...cfg, businessProfile: { ...cfg.businessProfile, faq } };
  return { pipeline, config };
}

const source = (id: string, title: string, content: string, status: KnowledgeSource["status"] = "ready"): KnowledgeSource => ({
  id,
  agentConfigId: "ag_test",
  type: "text",
  title,
  content,
  chunkCount: chunkText(content).length,
  status,
  updatedAt: Date.now(),
});

describe("chunkText (§13 voice-friendly chunks)", () => {
  it("splits long text into bounded chunks without dropping content", () => {
    const text = Array.from({ length: 12 }, (_, i) => `Sentence number ${i} about pricing and onboarding.`).join(" ");
    const chunks = chunkText(text, 120);
    expect(chunks.length).toBeGreaterThan(1);
    for (const c of chunks) expect(c.length).toBeLessThanOrEqual(120);
    expect(chunks.join(" ").replace(/\s+/g, " ")).toContain("Sentence number 11");
    expect(chunkText("")).toEqual([]);
  });
});

describe("searchKnowledge", () => {
  it("retrieves FAQ pairs and source passages by term coverage", () => {
    const { config } = scene([{ q: "What does the workshop cost?", a: "The workshop is ₹4,999 including materials." }]);
    const sources = [
      source("kb1", "Refund policy", "Refunds are processed within 7 days to the original payment method."),
      source("kb2", "Onboarding", "Onboarding takes two weeks with a dedicated manager."),
    ];

    const pricing = searchKnowledge(config, sources, "how much does the workshop cost", 4);
    expect(pricing[0].sourceId).toBe("faq");
    expect(pricing[0].passage).toContain("4,999");

    const refunds = searchKnowledge(config, sources, "refund policy days", 4);
    expect(refunds[0].sourceLabel).toBe("Refund policy");
    expect(refunds[0].sourceType).toBe("text");
  });

  it("skips sources that are still indexing and returns nothing for gibberish", () => {
    const { config } = scene([{ q: "Opening hours?", a: "We are open 9 to 6." }]);
    const sources = [source("kb1", "Draft doc", "beta pricing gamma delta", "indexing")];
    expect(searchKnowledge(config, sources, "beta pricing", 4)).toEqual([]);
    expect(searchKnowledge(config, sources, "zzz qqq", 4)).toEqual([]);
  });
});

describe("answerWithCitations (§13 grounding rules)", () => {
  it("answers only from retrieved passages and cites the sources", () => {
    const { config } = scene([{ q: "Do you offer refunds?", a: "Yes, within 7 days of purchase." }]);
    const sources = [source("kb1", "Terms", "Payment is due upfront. Refunds are processed within 7 days.")];

    const res = answerWithCitations(config, sources, "refunds within how many days", 4);
    expect(res.grounded).toBe(true);
    expect(res.answer.length).toBeGreaterThan(0);
    expect(citeLabels(res.hits)).toContain("Terms");
  });

  it("reports no grounded answer so the agent hands off instead of guessing", () => {
    const { config } = scene([{ q: "Opening hours?", a: "We are open 9 to 6." }]);
    const res = answerWithCitations(config, [], "do you have offices in Berlin", 4);
    expect(res.grounded).toBe(false);
    expect(res.answer).toBe("");
    expect(res.hits).toEqual([]);
  });

  it("dedupes citation labels", () => {
    const { config } = scene();
    const sources = [source("kb1", "Doc", "alpha beta gamma. alpha beta delta.")];
    const res = answerWithCitations(config, sources, "alpha beta", 4);
    expect(citeLabels(res.hits)).toEqual(["Doc"]);
  });
});
