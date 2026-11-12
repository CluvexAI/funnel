// Noise-proof comparison across SEVERAL runs of the old code and several runs of the new code.
//   node scripts/theme/compare-runs.mjs --before a.json b.json [c.json ...] --after x.json y.json [...]
// A colour counts as a regression only when it is present in EVERY "before" run and absent from EVERY "after" run (lost),
// or present in every "after" run and absent from every "before" run (new). Live content that wobbles between runs
// is therefore ignored, while a colour that really changed cannot hide.
import { readFileSync } from "node:fs";

const args = process.argv.slice(2);
const bi = args.indexOf("--before"), ai = args.indexOf("--after");
const before = args.slice(bi + 1, ai).map((f) => JSON.parse(readFileSync(f, "utf8")));
const after = args.slice(ai + 1).filter((x) => !x.startsWith("--")).map((f) => JSON.parse(readFileSync(f, "utf8")));
const verbose = args.includes("--verbose");

const keysOf = (runs, route, view) => runs.map((r) => new Set(Object.keys(r[route]?.[view] ?? {})));
const inAll = (sets) => (sets.length ? [...sets[0]].filter((k) => sets.every((s) => s.has(k))) : []);
const inAny = (sets) => new Set(sets.flatMap((s) => [...s]));

let views = 0, clean = 0, bad = 0, errors = 0;
for (const route of Object.keys(before[0])) {
  if (before.some((r) => r[route]?.error) || after.some((r) => r[route]?.error)) { errors++; console.log(`  ! ${route}: capture error`); continue; }
  for (const view of Object.keys(before[0][route])) {
    views++;
    const b = keysOf(before, route, view), a = keysOf(after, route, view);
    if (a.every((s) => s.size === 0)) { bad++; console.log(`  x ${route} [${view}]: view missing after`); continue; }
    const lost = inAll(b).filter((k) => !inAny(a).has(k));
    const added = inAll(a).filter((k) => !inAny(b).has(k));
    if (!lost.length && !added.length) { clean++; continue; }
    bad++;
    console.log(`  x ${route} [${view}]: ${lost.length} colour(s) lost, ${added.length} new`);
    if (verbose) { for (const k of lost.slice(0, 8)) console.log(`      - ${k}`); for (const k of added.slice(0, 8)) console.log(`      + ${k}`); }
  }
}
console.log(`\n${views} views across ${before.length} before-runs and ${after.length} after-runs: ${clean} consistent, ${bad} regressed, ${errors} not captured`);
process.exit(bad || errors ? 1 : 0);
