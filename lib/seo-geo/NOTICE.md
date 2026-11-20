# Notice: GEO-SEO skill

Parts of this folder port the scoring rules of the GEO-SEO Claude skill.

- Source: https://github.com/CluvexAI/geo-seo-claude (a fork of https://github.com/zubair-trabzada/geo-seo-claude)
- Pinned commit: `d5535343743332cb9e34085bf01f07ea54871b20` (14 Sep 2026)
- Licence: MIT. Copyright (c) 2026 Zubair Trabzada. The licence text is in the skill's `LICENSE` file and is reproduced below.

> MIT License
>
> Copyright (c) 2026 Zubair Trabzada
>
> Permission is hereby granted, free of charge, to any person obtaining a copy
> of this software and associated documentation files (the "Software"), to deal
> in the Software without restriction, including without limitation the rights
> to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
> copies of the Software, and to permit persons to whom the Software is
> furnished to do so, subject to the following conditions:
>
> The above copyright notice and this permission notice shall be included in all
> copies or substantial portions of the Software.
>
> THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
> IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
> FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
> AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
> LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
> OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
> SOFTWARE.

## What is ported, and where it is checked

| Our file | Skill source | Checked by |
|---|---|---|
| `citability.ts` | `scripts/citability_scorer.py` (`score_passage`, block extraction) | `__tests__/parity.test.ts`, exact |
| `ssr.ts` | `scripts/fetch_page.py` (SSR check) | `parity.test.ts`, exact |
| `crawlers.ts` | `scripts/fetch_page.py` (`fetch_robots_txt`), `agents/geo-ai-visibility.md` (deductions) | `parity.test.ts`, exact for the 14 bots |
| `llmstxt.ts` | `scripts/llmstxt_generator.py` (`validate_llmstxt`), `agents/geo-ai-visibility.md` (tiers) | `parity.test.ts`, format findings exact; tiers by our reading |
| `score.ts` | `docs/scoring-methodology.md`, `agents/geo-ai-visibility.md` (weights, AI Visibility formula) | `__tests__/seo-geo.test.ts` |

## Where we deliberately differ

1. **Page citability.** The script averages every passage; the skill's AI-visibility agent says to average the best five. We follow the agent (and also keep the all-passage average, which `parity.test.ts` checks against the script).
2. **Text for scoring.** The skill reads text with `get_text(strip=True)`, which joins the pieces around inline tags with nothing between them. We score on that same text so the numbers match, but show people (and use to find a passage again) the same text with normal spacing.
3. **`Allow: /` beside `Disallow: /`** in one robots.txt group: we let Allow win (RFC 9309); the script ignores Allow. Partly-blocked is only said of a bot with its own group, as in the script.
4. **llms.txt tiers.** The skill states them in words (absent, malformed, minimal, covers the main areas, comprehensive with llms-full.txt). The numbers that decide them are ours: fewer than 5 links or 2 sections is minimal; 5+ links and 2+ sections is 70; llms-full.txt adds up to 90; 10+ links and contact details make 100.
5. **Brand mentions.** The skill searches Wikipedia, Reddit, YouTube, LinkedIn and review sites. We measure Wikidata, and a YouTube or LinkedIn profile the site itself links, and leave the rest "not measured" instead of guessing. A profile the site does not link is not counted against it.
6. **Judged by a model in the skill.** E-E-A-T (0 to 25 per dimension), security headers and Core Web Vitals risk, and the schema rubric are model-driven in the skill. We score what can be read from the page and use the AI content judge (full scans) for the E-E-A-T gap list.
7. **The skill's worked example** (`examples/electron-srl.com-audit.json`) prints a GEO score of 28 for sub-scores that its own formula gives as about 25. We follow the formula.
8. **Crawler list.** The skill's 14 bots plus Googlebot (its agent counts Googlebot as critical). Critical: GPTBot, ClaudeBot, PerplexityBot, OAI-SearchBot, Googlebot.
