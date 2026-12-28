// "Write the script when an audit finishes": an optional setting per reseller workspace. It only writes the script (free); the video costs credits, so a person starts it.
// Called when an audit becomes ready. Never throws and never blocks the audit.

import { ambientDoc, currentWorkspace } from "@/lib/workspace-context";
import { heldKind } from "@/lib/admin/access";
import { listOffers } from "./offers";
import { createProject, listProjects, writeScript } from "./store";

interface Db { version: 1; autoScript: boolean }
const io = ambientDoc("vsl-settings", "VSL_SETTINGS_STORE_PATH", "vsl-settings-store.json");

export const getSettings = (): { autoScript: boolean } => ({ autoScript: (io.read() as Partial<Db> | null)?.autoScript === true });
export function saveSettings(raw: unknown): { autoScript: boolean } {
  const v = (raw && typeof raw === "object" ? (raw as Record<string, unknown>).autoScript : undefined) === true;
  io.write({ version: 1, autoScript: v } satisfies Db);
  return { autoScript: v };
}

/** Returns the id of the project it started, or null when it did nothing (setting off, no service to offer, one already exists, workspace held). */
export async function onAuditReady(auditId: string, writer?: Parameters<typeof writeScript>[1]): Promise<string | null> {
  try {
    if (!getSettings().autoScript) return null;
    if (heldKind(currentWorkspace() ?? null)) return null;
    if (!listOffers().length) return null; // nothing to offer yet: the script would only describe problems
    if (listProjects().some((p) => p.auditId === auditId)) return null;
    const made = createProject(auditId);
    if (!made.ok) return null;
    await writeScript(made.project.id, writer);
    return made.project.id;
  } catch {
    return null;
  }
}
