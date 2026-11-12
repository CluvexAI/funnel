// Compare snapshots from snapshot.mjs. Exit code 1 when a page renders a different set of colours.
//   node scripts/theme/compare.mjs before.json after.json --stable-ref before2.json [--verbose]
//
// `before2.json` is a second snapshot of the SAME code as `before`. It tells us which views are deterministic:
//   * views identical between the two baselines must match `after` EXACTLY (every colour, element count by element count);
//   * live views (data loading at different speeds, time-based banners) are checked by colour: every (property, colour)
//     pair seen in BOTH baselines must still be present, and no pair may appear that neither baseline ever showed.
import { readFileSync } from "node:fs";

const args = process.argv.slice(2);
const val = (n) => (args.includes(n) ? args[args.indexOf(n) + 1] : null);
const verbose = args.includes("--verbose");
const [aFile, bFile] = args.filter((x, i) => !x.startsWith("--") && args[i - 1] !== "--stable-ref");
const load = (f) => JSON.parse(readFileSync(f, "utf8"));
const a = load(aFile), b = load(bFile), ref = val("--stable-ref") ? load(val("--stable-ref")) : null;

const exactDiffs = (x, y) => [...new Set([...Object.keys(x), ...Object.keys(y)])].filter((k) => x[k] !== y[k]);

let exact = 0, live = 0, differing = 0, errors = 0;
for (const route of Object.keys({ ...a, ...b })) {
  const pa = a[route] ?? {}, pb = b[route] ?? {}, pr = ref?.[route] ?? {};
  if (pa.error || pb.error) { errors++; console.log(`  ! ${route}: ${pa.error ?? ""} | ${pb.error ?? ""}`); continue; }
  for (const view of Object.keys({ ...pa, ...pb })) {
    const ha = pa[view] ?? {}, hb = pb[view] ?? {}, hr = pr[view];
    const deterministic = hr && exactDiffs(ha, hr).length === 0;
    let problems;
    if (deterministic || !hr) {
      problems = exactDiffs(ha, hb).map((k) => `${k}  before=${ha[k] ?? 0}  after=${hb[k] ?? 0}`);
    } else {
      const inBoth = Object.keys(ha).filter((k) => k in hr);
      const everSeen = new Set([...Object.keys(ha), ...Object.keys(hr)]);
      problems = [
        ...inBoth.filter((k) => !(k in hb)).map((k) => `MISSING ${k}  (was in both baselines)`),
        ...Object.keys(hb).filter((k) => !everSeen.has(k)).map((k) => `NEW ${k}  (never in a baseline)`),
      ];
    }
    if (problems.length === 0) { deterministic ? exact++ : live++; continue; }
    differing++;
    console.log(`  x ${route} [${view}]${deterministic ? "" : " (live view)"}: ${problems.length} difference(s)`);
    if (verbose) for (const p of problems.slice(0, 14)) console.log(`      ${p}`);
  }
}
console.log(`\n${exact} views identical (exact), ${live} live views consistent, ${differing} differ, ${errors} pages not captured`);
process.exit(differing || errors ? 1 : 0);
