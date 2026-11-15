// One-time clean-up for the "reseller gateways collect landing-page payments only" rule.
// Before the rule, a reseller could make pay links for a service, product, webinar, course or "other". The public pay page now refuses
// those (they cannot charge through the reseller's keys), so this lists them and, if you choose, deactivates them or converts them.
// Old transactions are never touched.
//
//   npm run payments:landing-only                       # dry run: lists every non-landing link per reseller, writes nothing
//   npm run payments:landing-only -- --apply            # backs up, then SWITCHES OFF those links (the default, safest)
//   npm run payments:landing-only -- --apply --convert  # backs up, then turns them into landing-page links instead
//
// STOP the app first (dev server / production instance). It keeps a live copy of these documents in memory and writes it back on the
// next change, which would undo this. Only reseller workspaces are changed (documents "payments-ws-*"); the platform's own is left alone.

import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

interface Link { id: string; slug: string; title: string; kind: string; amount: number; currency: string; active: boolean }
interface PaymentsDoc { links?: Link[]; [k: string]: unknown }

async function main() {
  const apply = process.argv.includes("--apply");
  const convert = process.argv.includes("--convert");
  const url = process.env.INSFORGE_URL, apiKey = process.env.INSFORGE_API_KEY;
  if (!url || !apiKey) throw new Error("INSFORGE_URL / INSFORGE_API_KEY missing (run via npm so .env.local is loaded).");
  // Dynamic import: the SDK is ESM-only and cannot be require()d when tsx runs this file as CommonJS.
  const { createAdminClient } = await import("@insforge/sdk");
  const db = createAdminClient({ baseUrl: url, apiKey }).database;
  const { data, error } = await db.from("app_documents").select("key,doc");
  if (error) throw new Error(error.message ?? String(error));
  const rows = ((data ?? []) as { key: string; doc: PaymentsDoc | null }[]).filter((r) => r.key.startsWith("payments-ws-"));

  const changed: { key: string; doc: PaymentsDoc; count: number }[] = [];
  let total = 0;
  for (const row of rows) {
    const links = Array.isArray(row.doc?.links) ? row.doc!.links! : [];
    const bad = links.filter((l) => l.kind !== "landing");
    if (!bad.length) continue;
    total += bad.length;
    console.log(`\n${row.key.replace("payments-ws-", "reseller ")}: ${bad.length} non-landing link(s)`);
    for (const l of bad) console.log(`  - /pay/${l.slug}  "${l.title}"  ${l.kind}  ${l.currency} ${l.amount}  ${l.active ? "ACTIVE" : "inactive"}`);
    const doc: PaymentsDoc = { ...row.doc, links: links.map((l) => (l.kind === "landing" ? l : convert ? { ...l, kind: "landing" } : { ...l, active: false })) };
    changed.push({ key: row.key, doc, count: bad.length });
  }
  console.log(`\n${total} non-landing link(s) across ${changed.length} reseller workspace(s).`);
  if (!changed.length) return;
  if (!apply) { console.log(`Dry run: nothing written. Re-run with --apply${convert ? "" : " (switches them off) or --apply --convert (turns them into landing links)"} with the app stopped.`); return; }

  const dir = path.join(process.cwd(), ".data", "payments-landing-backups");
  mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `payments-${Date.now()}.json`);
  writeFileSync(file, JSON.stringify(rows), { mode: 0o600 });
  console.log(`Backup of the payment documents: ${file}`);
  for (const c of changed) {
    const { error: e } = await db.from("app_documents").update({ doc: c.doc, updated_at: new Date().toISOString() }).eq("key", c.key);
    if (e) throw new Error(`Update failed for ${c.key}: ${e.message ?? e}`);
    console.log(`${convert ? "Converted" : "Switched off"} ${c.count} link(s) in ${c.key}`);
  }
}

main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
