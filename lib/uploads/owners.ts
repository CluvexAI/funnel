// Which workspace uploaded each file. Files stay publicly readable at /api/uploads/<name> (they are used on public pages),
// but only the owning workspace may delete one. Names are random, so the registry is the only link between file and owner.

import { docIO } from "@/lib/insforge/doc-store";
import type { WorkspaceId } from "@/lib/workspace";

interface Db { version: 1; owners: Record<string, string> } // file name -> workspace id ("" = the agency)
const io = docIO("upload-owners", "UPLOAD_OWNERS_PATH", "upload-owners-store.json");
const MAX = 200_000;

const load = (): Db => {
  const raw = io.read() as Partial<Db> | null;
  return { version: 1, owners: raw?.owners && typeof raw.owners === "object" ? (raw.owners as Record<string, string>) : {} };
};

export function recordUploadOwner(name: string, ws: WorkspaceId): void {
  if (!name || name.length > 200) return;
  const db = load();
  if (Object.keys(db.owners).length >= MAX) return;
  db.owners[name] = ws ?? "";
  io.write(db);
}

/** undefined = unknown (uploaded before ownership was recorded: treated as the agency's). */
export function uploadOwner(name: string): WorkspaceId | undefined {
  const o = load().owners;
  return Object.prototype.hasOwnProperty.call(o, name) ? o[name] || null : undefined;
}

/** May this workspace delete the file? Known owner must match; unknown (older) files belong to the agency. */
export function mayDeleteUpload(name: string, ws: WorkspaceId): boolean {
  const o = uploadOwner(name);
  return (o === undefined ? null : o) === ws;
}
