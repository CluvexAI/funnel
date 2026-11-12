import { mkdirSync, rmSync } from "node:fs";
import path from "node:path";

// Reset the ISOLATED e2e data before every run. This only ever touches the two e2e store
// files under .data/e2e — never the real .data/client-portals-store.json, and never other
// things kept in .data/e2e (e.g. the backfill check's real-copy/ folder).
export default function globalSetup(): void {
  const dir = path.join(process.cwd(), ".data", "e2e");
  mkdirSync(dir, { recursive: true });
  for (const f of ["client-portals-store.json", "content-studio-store.json"]) rmSync(path.join(dir, f), { force: true });
}
