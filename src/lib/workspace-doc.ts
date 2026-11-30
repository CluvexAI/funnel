// One document per tool and workspace, created empty the first time it is used. The agency (workspace null) keeps the
// original document and file name, so existing data is untouched; a reseller's document is named by tool and reseller.
// Each has its own env var for tests, e.g. workspaceDoc("crm", "CRM_STORE_PATH", "crm-store.json", "rs-1") reads
// CRM_STORE_PATH_RS_1 in tests.

import { docIO } from "@/lib/insforge/doc-store";
import { safeWs, type WorkspaceId } from "@/lib/workspace";

type Io = ReturnType<typeof docIO>;
const cache = new Map<string, Io>();

export function workspaceDoc(tool: string, envBase: string, fileBase: string, ws: WorkspaceId): Io {
  if (!ws) return docIO(tool, envBase, fileBase);
  const k = safeWs(ws);
  const id = `${tool}|${k}`;
  let io = cache.get(id);
  if (!io) {
    io = docIO(`${tool}-ws-${k}`, `${envBase}_${k.toUpperCase().replace(/[^A-Z0-9]/g, "_")}`, fileBase.replace(/(\.[a-z]+)$/, `-ws-${k}$1`));
    cache.set(id, io);
  }
  return io;
}
