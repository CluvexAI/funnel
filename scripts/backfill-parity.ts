// Backfill the Parity Contract onto an existing portals store — SAFELY.
//
//   npx tsx scripts/backfill-parity.ts --store .data/e2e/real-copy/client-portals-store.json \
//        --content-store .data/e2e/real-copy/content-studio-store.json [--dry-run] [--probe-origin http://127.0.0.1:3101]
//
// Fill-missing only (never overwrites owner values). By default it REFUSES any store that is
// not under .data/e2e/ — run it on a COPY. Pass --i-know-this-is-the-real-store to override.
//
// Prints a before/after report: record counts per collection, every value that changed or was
// removed on the reference portal (must be none), every addition, parity per portal, and
// whether the store file changed on disk (a second run must report no writes).

import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

interface Args {
  store: string;
  contentStore?: string;
  dryRun: boolean;
  real: boolean;
  probeOrigin?: string;
  report?: string;
  reference: string;
}

function parseArgs(argv: string[]): Args {
  const a: Args = { store: "", dryRun: false, real: false, reference: "kaltivater-groups" };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    const v = () => argv[++i];
    if (k === "--store") a.store = v();
    else if (k === "--content-store") a.contentStore = v();
    else if (k === "--dry-run") a.dryRun = true;
    else if (k === "--i-know-this-is-the-real-store") a.real = true;
    else if (k === "--probe-origin") a.probeOrigin = v();
    else if (k === "--report") a.report = v();
    else if (k === "--reference") a.reference = v();
    else throw new Error(`Unknown flag ${k}`);
  }
  if (!a.store) throw new Error("--store <path> is required");
  return a;
}

const sha = (file: string): string => (existsSync(file) ? createHash("sha256").update(readFileSync(file)).digest("hex") : "(absent)");
const E2E_DIR = path.resolve(".data", "e2e") + path.sep;

function guard(file: string | undefined, real: boolean): void {
  if (!file) return;
  const abs = path.resolve(file);
  if (!abs.startsWith(E2E_DIR) && !real) {
    throw new Error(`Refusing to touch ${abs}: it is not under .data/e2e/. Use a COPY, or pass --i-know-this-is-the-real-store.`);
  }
}

type Json = unknown;
const isObj = (v: Json): v is Record<string, Json> => typeof v === "object" && v !== null && !Array.isArray(v);

/** Paths whose value existed before but differs/vanished after (owner values that were changed). */
function changedPaths(before: Json, after: Json, p = ""): string[] {
  if (before === undefined) return [];
  if (after === undefined) return [`${p} (removed)`];
  if (isObj(before) && isObj(after)) return Object.keys(before).flatMap((k) => changedPaths(before[k], after[k], p ? `${p}.${k}` : k));
  if (Array.isArray(before) && Array.isArray(after)) {
    // arrays: every existing item must still be there, in order, unchanged
    return before.flatMap((item, i) => changedPaths(item, after[i], `${p}[${i}]`));
  }
  return JSON.stringify(before) === JSON.stringify(after) ? [] : [`${p}: ${JSON.stringify(before)?.slice(0, 60)} → ${JSON.stringify(after)?.slice(0, 60)}`];
}

/** Paths present after but absent before (what the backfill filled in). */
function addedPaths(before: Json, after: Json, p = ""): string[] {
  if (before === undefined || before === null) return after === undefined || after === null ? [] : [`${p || "(root)"} (new)`];
  if (isObj(before) && isObj(after)) return Object.keys(after).flatMap((k) => addedPaths(before[k], after[k], p ? `${p}.${k}` : k));
  return [];
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  guard(args.store, args.real);
  guard(args.contentStore, args.real);
  process.env.PORTALS_STORE_PATH = path.resolve(args.store);
  if (args.contentStore) process.env.CONTENT_STUDIO_STORE_PATH = path.resolve(args.contentStore);

  const { getPortalsDb, mutatePortalsDb } = await import("../src/lib/client-portals/store");
  const { backfillParity, checkParity } = await import("../src/lib/client-portals/parity");
  const { parityExternal, seedBrandProfile } = await import("../src/lib/client-portals/content-seed");
  const { runLiveProbe } = await import("../src/lib/client-portals/parity-probe");

  const hashBefore = sha(args.store);
  const csBefore = args.contentStore ? sha(args.contentStore) : "(not given)";
  const beforeDb = JSON.parse(JSON.stringify(getPortalsDb())) as Record<string, Json>;
  const now = Date.now();

  let results: ReturnType<typeof backfillParity>;
  // Dry run: apply the backfill to an in-memory COPY and report on that — nothing is written.
  const dryClone = args.dryRun ? (JSON.parse(JSON.stringify(getPortalsDb())) as ReturnType<typeof getPortalsDb>) : null;
  if (dryClone) {
    results = backfillParity(dryClone, now, (p) => parityExternal(p.id));
  } else {
    if (args.contentStore) {
      for (const p of getPortalsDb().portals) if (p.status !== "deleted") seedBrandProfile(p, now);
    }
    results = mutatePortalsDb((db) => backfillParity(db, now, (p) => parityExternal(p.id)));
  }
  const afterDb = (JSON.parse(JSON.stringify(dryClone ?? getPortalsDb())) as Record<string, Json>);

  // ── counts per collection ──
  const counts: Record<string, { before: number; after: number }> = {};
  for (const k of Object.keys(afterDb)) {
    const b = beforeDb[k];
    const a = afterDb[k];
    if (Array.isArray(a)) counts[k] = { before: Array.isArray(b) ? b.length : 0, after: a.length };
  }

  // ── reference portal deep comparison ──
  const refPortal = (beforeDb.portals as Record<string, Json>[]).find((p) => p.slug === args.reference);
  const refReport: { found: boolean; changed: string[]; added: string[]; parity?: string; failures?: unknown } = { found: Boolean(refPortal), changed: [], added: [] };
  if (refPortal) {
    const id = refPortal.id as string;
    for (const k of Object.keys(afterDb)) {
      const b = beforeDb[k];
      const a = afterDb[k];
      if (!Array.isArray(b) || !Array.isArray(a)) continue;
      const mine = (row: Json) => isObj(row) && (row.portalId === id || (k === "portals" && row.id === id));
      const bRows = b.filter(mine) as Record<string, Json>[];
      const aRows = a.filter(mine) as Record<string, Json>[];
      for (const [i, row] of bRows.entries()) {
        const match = row.id !== undefined ? aRows.find((r) => r.id === row.id) : aRows[i];
        refReport.changed.push(...changedPaths(row, match, `${k}[${row.id ?? i}]`));
        refReport.added.push(...addedPaths(row, match, `${k}[${row.id ?? i}]`));
      }
      for (const row of aRows) {
        const existed = row.id !== undefined ? bRows.some((r) => r.id === row.id) : bRows.length > 0;
        if (!existed) refReport.added.push(`${k}: new record${row.id ? ` ${String(row.id)}` : ""}`);
      }
    }
    const live = dryClone ?? getPortalsDb();
    const portal = live.portals.find((p) => p.id === id)!;
    const rep = checkParity(live, portal, parityExternal(id));
    refReport.parity = `${rep.passed}/${rep.total}`;
    refReport.failures = rep.failures;
  }

  // ── optional live probe (adds an internal probe session + audit rows to the store — use on a copy) ──
  let probe: unknown = null;
  if (args.probeOrigin && refPortal && !args.dryRun) {
    const live = await runLiveProbe(args.probeOrigin, refPortal.id as string);
    probe = { checks: live.results.length, failures: live.failures, results: live.results.map((r) => `${r.ok ? "ok " : "FAIL"} ${r.status} ${r.url}${r.note ? ` (${r.note})` : ""}`) };
  }

  const report = {
    store: path.relative(process.cwd(), args.store),
    dryRun: args.dryRun,
    storeSha256: { before: hashBefore, after: sha(args.store) },
    storeFileChanged: hashBefore !== sha(args.store),
    contentStoreSha256: args.contentStore ? { before: csBefore, after: sha(args.contentStore) } : null,
    counts,
    reference: refReport,
    portals: results.map((r) => ({ slug: r.slug, changed: r.changed, parity: `${r.report.passed}/${r.report.total}`, failures: r.report.failures })),
    probe,
  };
  const text = JSON.stringify(report, null, 2);
  if (args.report) writeFileSync(args.report, text, "utf8");
  console.log(text);
  if (refReport.changed.length > 0) {
    console.error(`\n✖ ${refReport.changed.length} owner value(s) changed on the reference portal.`);
    process.exitCode = 1;
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
