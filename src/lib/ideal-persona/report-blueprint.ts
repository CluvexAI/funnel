// What each ICP report must contain, the same for every business. The owner's two prompts (prompts.ts) stay the request; this is the outline
// added to it. A report is written in groups of sections, one AI call each, and every group is checked for its headings and number of points.
// Pure: no server code.

export type BlueprintKind = "evaluation" | "voice" | "market" | "feedback" | "calendar" | "rewrite";
export interface BlueprintSection {
  heading: string;
  /** What to write under the heading. */
  brief: string;
  /** The fewest list items and table rows the section may have. 0 for a section written as sentences. */
  min: number;
}
export interface BlueprintGroup { id: string; sections: BlueprintSection[] }

const s = (heading: string, min: number, brief: string): BlueprintSection => ({ heading, min, brief });

export const BLUEPRINT: Record<BlueprintKind, BlueprintGroup[]> = {
  rewrite: [{ id: "rewrite", sections: [
    s("Rewritten post", 0, "The pasted post rewritten in the chosen framework, ready to post. Keep the original topic and its hook. Write it as sentences, with each framework step flowing into the next and no step labels in the post itself. After the post, add one line starting with \"Framework:\" that names the steps you used, in order."),
  ] }],
  calendar: ([[1, 10], [11, 20], [21, 30]] as const).map(([from, to]) => ({ id: `days-${from}`, sections: [
    s(`Days ${from} to ${to}`, 10, `One table with exactly ${to - from + 1} rows, days ${from} to ${to}, and these columns: Day, Topic, Instagram, Twitter, LinkedIn. Each platform cell holds that day's post written out, following the framework: a short caption for Instagram, under 280 characters for Twitter, a professional post of two or three sentences for LinkedIn. No line breaks, HTML or | characters inside a cell. Do not repeat a topic from another part.`),
  ] })),
  feedback: [
    { id: "customer-view", sections: [
      s("1. Customer view: my first impression", 6, "Written in the first person as the ideal customer: what I understand you sell, whether it is for me, and how it makes me feel."),
      s("2. Customer view: what would make me buy", 8, "In the first person, what already appeals to me and what I still need to see."),
      s("3. Customer view: what would stop me", 8, "In the first person, my doubts and objections about this offer, and what would answer each."),
      s("4. Customer view: price and USP", 6, "In the first person: whether your price feels fair against what else I could pay, and whether your unique selling point matters to me."),
    ] },
    { id: "founder-view", sections: [
      s("5. Founder view: strengths", 8, "As a fellow serial entrepreneur: what is genuinely strong here and why."),
      s("6. Founder view: weaknesses and blind spots", 8, "Say plainly what is weak, risky or untested, without softening it."),
      s("7. Founder view: market, location and competition", 8, "Demand in this location and niche, who else serves this customer, and where the room is."),
      s("8. Founder view: pricing against the industry rate", 6, "A table comparing my price range, the industry average rate and what you recommend, then your advice. If the rate I gave looks wrong, say so."),
      s("9. Founder view: your USP, tested", 6, "Whether competitors can claim the same, and a sharper wording to try."),
    ] },
    { id: "verdict", sections: [
      s("10. What to change first", 8, "Numbered actions in order, each with a time frame and what to measure."),
      s("11. Final verdict", 6, "Your honest verdict, then a scorecard table scoring demand, differentiation, pricing, fit with the customer and ease of execution out of 10 (your own judgment, say so)."),
    ] },
  ],
  market: [
    { id: "size-and-growth", sections: [
      s("1. How big is the TAM", 8, "The total addressable market, what is in and out of it, and each published size figure with its year and whose estimate it is. Do NOT draw a TAM, SAM and SOM table: the calculated one is added for you."),
      s("2. Is the market growing or shrinking", 8, "A clear verdict first, then the drivers of growth and the forces that could slow it."),
      s("3. Compound Annual Growth Rate (CAGR)", 6, "A table of CAGR figures (segment, CAGR, period, whose estimate) and the figure you would plan with, with why."),
    ] },
    { id: "who-and-rivals", sections: [
      s("4. Demographics of the TAM", 10, "A demographics table (parameter, profile) and what it means for selling."),
      s("5. Psychographics of the TAM", 10, "Goals, fears, values, attitudes and buying triggers."),
      s("6. Competitors in this market", 10, "How many competitors there are (say it is an estimate, and how you counted), the main ones with what they offer and price in a table, and how crowded each segment is."),
    ] },
    { id: "revenue-and-trends", sections: [
      s("7. Expected revenue in the next 5 years", 5, "What this business can realistically expect, what has to be true for it, and the main risks. Do NOT draw yearly revenue, cost or profit tables: the calculated ones are added for you."),
      s("8. Emerging trends", 10, "Each trend with a bold short name and what is changing."),
      s("9. How to take advantage of these trends", 10, "One concrete action for each trend, with a time frame and what to measure."),
    ] },
  ],
  evaluation: [
    { id: "problem-and-customer", sections: [
      s("Executive business assessment", 10, "The business idea, the core promise, your initial verdict with at least 10 reasons, and one important caution."),
      s("1. The problem people face without this solution", 12, "Numbered problems, each with a bold short name, then the fundamental problem in one line."),
      s("2. Ideal customer profile", 30, "Three customer segments as ### subsections with at least 10 points each, a priority table (segment, priority, offer for them) and where to focus first."),
      s("3. Demographics and psychographics", 30, "A demographics table (parameter, recommended target), then psychographics and buying triggers with at least 10 points each."),
    ] },
    { id: "market-and-competitors", sections: [
      s("4. Total addressable market", 10, "What is and is not the market for this offer, the assumptions behind its size, and how to validate demand. Do NOT draw a TAM, SAM and SOM table: the calculated one is added for you."),
      s("5. Competition analysis", 10, "Two ### subsections with exactly these headings: 'Audience-wise competition' (for each audience segment, who competes for its attention and money) and 'Product/Service-wise competition' (for each product or service, who sells it: website and price where the research notes give them). Each has a comparison table and the gap left open."),
    ] },
    { id: "usp-and-revenue", sections: [
      s("6. Unique selling proposition", 12, "A positioning statement, at least 12 differentiators, and a named step-by-step method of the business's own."),
      s("7. Revenue models", 16, "At least 8 revenue models as ### subsections, each with product, price, delivery and who it is for, then the recommended mix and what to launch first."),
    ] },
    { id: "pricing-and-numbers", sections: [
      s("8. Pricing and five-year projections", 8, "A price ladder table (launch price, later price) and your pricing advice with at least 8 points. Do NOT draw yearly revenue, cost or profit tables: the calculated ones are added for you."),
      s("Reaching the customer's goal", 4, "One worked example of what it takes to reach the goal named in the problem statement: how many sales or customers at what price, then the costs and what is left. Use the measure that fits this kind of business."),
      s("Customer acquisition funnel", 5, "A table from leads to paying customers with a number for each stage, and the cost to win one customer."),
    ] },
    { id: "plan-and-verdict", sections: [
      s("Launch roadmap", 40, "Four phases as ### subsections with a time frame and at least 10 actions each."),
      s("Major risks and how to reduce them", 8, "A table of risk and mitigation with at least 8 rows."),
      s("Final recommendation", 11, "Proceed or not, at least 5 success factors, a scorecard table scoring opportunity, demand, revenue, scalability, differentiation and ease out of 10 (your own judgment, say so), and the next step."),
    ] },
  ],
  voice: [
    { id: "problems-to-challenges", sections: [
      s("Ideal customer persona", 0, "One short paragraph in the first person: who I am and what I am looking for."),
      s("1. Problems", 20, "At least 20 numbered points in the first person."),
      s("2. Fears", 20, "At least 20 numbered points in the first person."),
      s("3. Objections", 20, "At least 20 numbered questions or doubts I would raise before paying."),
      s("4. Challenges to solve the problem", 20, "At least 20 numbered points."),
    ] },
    { id: "outcomes-to-message", sections: [
      s("5. Dream outcomes", 20, "At least 20 numbered points in the first person."),
      s("6. Feelings about solving the problem", 15, "At least 15 points, each starting with the feeling as one bold word."),
      s("7. How important solving the problem is", 30, "A table scoring at least 10 factors out of 10, then at least 20 numbered reasons, then the overall score."),
      s("What would make me buy", 8, "A table: what I want, and what the offer should provide."),
      s("My transformation journey", 15, "### Before, ### During and ### After, at least 5 points each."),
      s("My honest message", 0, "A short message to the seller in my own words, then one line headed as a marketing insight with the sales message it suggests."),
    ] },
  ],
};

export const sectionsOf = (kind: BlueprintKind): BlueprintSection[] => BLUEPRINT[kind].flatMap((g) => g.sections);

/** The instructions for one group: which sections to write now, and the whole outline so it does not repeat the other parts. */
export function groupInstructions(kind: BlueprintKind, group: BlueprintGroup): string {
  return [
    "The report is written in parts. Write ONLY the sections listed under \"Write now\". Do not write an introduction, a title or any other section.",
    "Start each of them with a level 2 heading (##) using exactly the heading given. Use ### for subsections.",
    `\nThe whole report, for reference: ${sectionsOf(kind).map((x) => x.heading).join(" | ")}`,
    "\nWrite now:",
    ...group.sections.map((x) => `## ${x.heading}\n${x.brief}${x.min ? ` At least ${x.min} list items or table rows in total.` : ""}`),
  ].join("\n");
}

const norm = (v: string) => v.toLowerCase().replace(/^\s*\d+[.)]\s*/, "").replace(/[^a-z0-9]+/g, "");
const HEADING = /^(#{1,4})\s+(.*)$/;
const ITEM = /^\s*([-*+•]|\d+[.)])\s+\S/;
const SEPARATOR = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;

/** List items plus table body rows. */
export function countPoints(lines: string[]): number {
  let n = 0;
  for (let i = 0; i < lines.length; i++) {
    if (ITEM.test(lines[i])) n++;
    else if (lines[i].includes("|") && SEPARATOR.test(lines[i + 1] ?? "")) {
      for (i += 2; i < lines.length && lines[i].trim() && lines[i].includes("|"); i++) n++;
      i--;
    }
  }
  return n;
}

export interface Shortfall { heading: string; min: number; found: number; missing: boolean }

/** The sections of a group that are absent or have too few points. */
export function shortfalls(markdown: string, group: BlueprintGroup): Shortfall[] {
  const lines = markdown.split("\n");
  const out: Shortfall[] = [];
  for (const sec of group.sections) {
    const at = lines.findIndex((l) => { const h = HEADING.exec(l); return h !== null && norm(h[2]).startsWith(norm(sec.heading)); });
    if (at === -1) { out.push({ heading: sec.heading, min: sec.min, found: 0, missing: true }); continue; }
    const level = HEADING.exec(lines[at])![1].length;
    const end = lines.findIndex((l, i) => { const h = i > at ? HEADING.exec(l) : null; return h !== null && h[1].length <= level; });
    const body = lines.slice(at + 1, end === -1 ? undefined : end);
    const found = countPoints(body);
    if (found < sec.min || !body.some((l) => l.trim())) out.push({ heading: sec.heading, min: sec.min, found, missing: false });
  }
  return out;
}
