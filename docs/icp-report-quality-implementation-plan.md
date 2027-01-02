# Implementation plan: ChatGPT-depth ICP reports

## Goal

When a person finishes the **AI Persona Q&A Agent**, the analysis produces two reports as deep as the two samples:

1. **Business evaluation** (the serial-entrepreneur prompt)
2. **Customer in their own words** (the ICP prompt)

The structure stays the same for every business. The content follows the product, problem, market and price the person typed.

## What exists today

| Area | State | Where |
| --- | --- | --- |
| Q&A: 10 questions, one at a time | Works | `src/lib/ideal-persona/questions.ts`, `icp-qa.tsx` |
| Both of your prompts, filled from the answers | Works | `src/lib/ideal-persona/prompts.ts` |
| Analysis starts automatically after the persona is created | Works | `ideal-persona-app.tsx` |
| Markdown reports, web search for the evaluation | Written, uncommitted | `src/lib/ideal-persona/report.ts` |
| Markdown display with tables and sources | Written | `report-view.tsx`, `markdown.ts` |

The 154 Ideal Persona tests pass.

The one saved analysis in `.data/ideal-persona.json` was written at 11:12 IST on 30 Dec 2026 with `gpt-4o`, in the old fixed format (10 short bullets per section). `report.ts` was last changed at 11:55, so that result does not show what the current code writes.

## Why results would still fall short of the samples

| # | Gap | Effect |
| --- | --- | --- |
| 1 | The samples contain much more than the prompts ask for: verdict, ICP tables, TAM/SAM/SOM, comparison matrix, revenue tables, roadmap, risks, scorecard. Nothing tells the model to write these. | Shorter, flatter report |
| 2 | Each report is one model call | Later sections get thin |
| 3 | The default model is `gpt-4o` | Likely much less depth than the ChatGPT output you compared with |
| 4 | The report calls reuse the `icp-analysis-writer` agent, whose starting skill and memory say "JSON only" and "It has no web access". These are appended to the report's system prompt (from reading `use.ts`, `runtime.ts`, `seed-files.ts`; not confirmed by a live run). | Contradicts "write Markdown, search the web" |
| 5 | Prompt 1 asks to cite sources even when search is off, while the system prompt forbids it | Conflicting instructions |
| 6 | Projections are written as free text | Totals may not add up |
| 7 | **Copy as text** cuts each report at 2,500 characters (`briefPart`) | The person loses most of the report |
| 8 | Four calls run inside one web request (up to 280 s), and one failure discards all four | Timeouts and wasted spend |
| 9 | The prompt preview still says the AI cannot browse the web | Wrong information on screen |

## Report blueprints

Put these in a new file, `src/lib/ideal-persona/report-blueprint.ts`. Your two prompts stay as the request. The blueprint is added to the system instructions.

### Report 1: Business evaluation

| Part | Contents | Minimum |
| --- | --- | --- |
| Verdict | Business idea, core promise, initial verdict, one important caution | 10 bullets |
| 1. Problem | Numbered problems, then the fundamental problem in one line | 12 |
| 2. ICP | Three segments, priority table, where to focus first | 10 per segment |
| 3. Demographics and psychographics | Demographic table, psychographics, buying triggers | 10 each |
| 4. Market size | What the market is and is not, TAM/SAM/SOM table with assumptions, how to validate | 10 |
| 5. Competitors | Direct (with website and price where found), indirect, comparison matrix, the gap | 10 |
| 6. USP | Positioning statement, differentiators, a named step-by-step framework | 12 |
| 7. Revenue models | Each with product, price, delivery, audience; recommended mix | 8 models |
| 8. Pricing and 5 years | Price ladder, revenue by stream, drivers, operating profit | 5 years |
| Customer's goal math | What it takes to reach the goal in the problem statement (for your example: ₹1,00,000 a month = 4 clients × ₹25,000, then costs) | 1 worked example |
| Acquisition funnel | Leads to customers, cost per customer | 1 table |
| Launch roadmap | Four phases with actions | 10 per phase |
| Risks | Risk and mitigation table | 8 rows |
| Recommendation | Proceed or not, success factors, scorecard out of 10, next step | 5 factors |

### Report 2: Customer in their own words (first person)

| Part | Minimum |
| --- | --- |
| Persona perspective (who is speaking) | 1 short paragraph |
| Problems, Fears, Objections, Challenges, Dream outcomes | 20 each |
| Feelings, each with a one-word label | 15 |
| Importance: scored table, reasons, overall score | 10 rows, 20 reasons |
| What would make me buy | table |
| Transformation journey: before, during, after | 5 per stage |
| My honest message, and the sales line it suggests | 2 short blocks |

### Rules for every business

- Currency and price levels come from the Q&A market and price answers.
- Section headings stay fixed. Services, objections, competitors and examples come from the offer and problem.
- Sections adapt to the business type. A dentist gets "patients per month to reach the goal", not "clients on retainer".
- Market figures, scores and projections are labelled estimates. Income targets are never worded as guarantees.
- No invented competitors, sources or testimonials.
- Do not copy the flaws in the sample output: image links, citation chips, empty charts.

## Build phases

### Phase 1: remove the blockers

**Status:** code done on 30 Dec 2026. Step 2 (choosing the model) is still to do in Admin > AI agents.

1. Register an `icp-report-writer` agent with its own Markdown skill and memory. Files: `slugs.ts`, `lib/agents/defs.ts`, `seed-files.ts`, `use.ts` (overlay list), `wiring.test.ts`.
2. Set a stronger model on that agent in Admin > AI agents. Pick one your OpenAI account has.
3. Make the "cite your sources" sentence in `prompts.ts` apply only when search is on.
4. Give **Copy as text** the full reports. Keep the short version for the analyst chat context.
5. Correct the note in `icp-prompts.tsx`.

**Done when:** a test shows the report system prompt has no "JSON only" or "no web access" text.

### Phase 2: blueprints and section-by-section writing

**Status:** code and tests done on 30 Dec 2026; not yet run against OpenAI. A normal analysis now makes 10 model calls (research, 5 evaluation groups, 2 voice groups, 2 dashboard calls), plus one for each group that has to be asked again.

1. Add `report-blueprint.ts`.
2. Research call first (evaluation only, with web search): competitors, prices, market figures, each with its URL.
3. Write in groups, each given the same research notes and persona:
   - Evaluation: verdict to 3; 4 to 5; 6 to 7; 8 with goal math and funnel; roadmap to recommendation.
   - Voice: problems to challenges; dream outcomes to the closing message.
4. Check each group for its headings and minimum bullet counts. Retry only the group that fails, once.
5. Join the groups into one Markdown report. Raise `MAX_MD` (`analysis-shape.ts`) and `MAX_MARKDOWN` (`markdown.ts`) from 60,000 to 150,000.

**Done when:** tests with a fake writer produce every blueprint heading, and a short group is retried.

### Phase 3: projections that add up

**Status:** code and tests done on 30 Dec 2026; not yet run against OpenAI. The market size is calculated the same way, and the five years start with the next calendar year. It adds one model call for the drivers.

1. The model returns only the drivers as JSON: for each revenue stream, customers and price per year, plus costs.
2. New `projections.ts` calculates revenue, totals and operating profit, and writes the tables.
3. Show a revenue and profit chart in `report-view.tsx`, drawn from the same numbers.

**Done when:** every total equals the sum of its rows in a test.

### Phase 4: delivery

1. Run the report as a background job with progress ("Researching", "Writing section 3 of 5").
2. Save each finished part. A retry writes only what is missing. Charge only when the whole report succeeds.
3. When the Q&A finishes, offer **View full report** with two tabs: Evaluation and In their words.
4. Add **Download** (Markdown, and print to PDF).

**Done when:** closing the page mid-run and returning shows the progress or the finished report.

## Verification

1. `npx vitest run src/lib/ideal-persona src/components/ideal-persona`
2. `npx tsc --noEmit -p .` (in this session it crashed with a native Node error before finishing; if it repeats, run `node --max-old-space-size=8192 node_modules/typescript/bin/tsc --noEmit -p .`)
3. Live run with your Digital Agency example, compared section by section with the two samples.
4. Two more businesses (for example a dental clinic and a clothing store) to check that the content changes and the structure holds.

A live run uses credits and OpenAI spend. Local dev shares the production InsForge project, so use a test workspace.

## Decisions for you

| Decision | Suggestion |
| --- | --- |
| Model | The strongest one your account has, set only on the report agent |
| Credit price | Now 5 per analysis. This plan goes from 2 report calls to about 8, so measure the cost of one live run and reprice. |
| Depth | Full blueprint by default. A "quick" option can come later. |

## Expectation

The output will be close in structure and depth, not word for word. Competitor and market facts depend on what the web search finds on the day, and should be checked before being relied on.
