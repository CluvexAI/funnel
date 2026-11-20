# GEO parity

Proof that the scanner's scoring matches the GEO-SEO skill (CluvexAI/geo-seo-claude, pinned commit `d5535343743332cb9e34085bf01f07ea54871b20`).

- `make-fixtures.py` writes the test pages, robots.txt and llms.txt variants into `lib/seo-geo/__fixtures__/parity/`.
- `make-reference.py` runs the skill's own scripts (`citability_scorer.py`, `fetch_page.py`, `llmstxt_generator.py`) on those files and writes `reference.json` next to them.
- `lib/seo-geo/__tests__/parity.test.ts` runs our TypeScript on the same files and requires the same answers. It needs no Python and no network.

## Re-running it (when the pinned commit changes)

1. Install the skill (clone, copy to `~/.claude/skills`, create the skill's `.venv`; see its README).
2. From the repository root:

   ```
   ~/.claude/skills/geo/.venv/Scripts/python.exe scripts/geo-parity/make-fixtures.py      # only to change the fixtures
   ~/.claude/skills/geo/.venv/Scripts/python.exe -I scripts/geo-parity/make-reference.py lib/seo-geo/__fixtures__/parity ~/.claude/skills/geo/scripts
   npx vitest run lib/seo-geo/__tests__/parity.test.ts
   ```

3. A failing test means our port has drifted from the skill. Fix the port, or if the difference is deliberate, record it in `lib/seo-geo/NOTICE.md`.

The scripts start throw-away web servers on 127.0.0.1 ports 8801 and 8810 upwards. Nothing leaves the machine.

## What is and is not compared

Compared exactly: every passage's five-part score and total, the passage boundaries, the server-side-rendering verdict and word count, the status of 14 AI crawlers for six robots.txt files, and the llms.txt format findings.

Not compared, because the skill does them with a language model rather than a script: the E-E-A-T scores, the technical agent's security-header and Core Web Vitals judgement, the schema agent's rubric, and the brand search across the web. For those the scanner follows the rubric in `docs/scoring-methodology.md` where it can be measured, and marks the rest "not measured".
