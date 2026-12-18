// The workspace a piece of server code is working for, carried through async calls (AsyncLocalStorage) so the stores of
// each tool need no extra argument. An owner route sets it from the signed-in account (lib/workspace-guard.ts); a public
// route sets it from the slug it was asked for. With nothing set the agency's workspace (null) is used, which is what
// the code did before workspaces existed.

import { AsyncLocalStorage } from "node:async_hooks";
import type { DocIO } from "@/lib/insforge/doc-store";
import { resellerWorkspaces, type WorkspaceId } from "@/lib/workspace";
import { workspaceDoc } from "@/lib/workspace-doc";

const als = new AsyncLocalStorage<{ ws: WorkspaceId }>();

export const currentWorkspace = (): WorkspaceId => als.getStore()?.ws ?? null;

/** True only when a route has said which workspace this code works for (the agency counts when it was set to null on purpose). Code that must never fall back to the agency's data by default (the agents' application tools) checks this first. */
export const hasWorkspaceContext = (): boolean => als.getStore() !== undefined;

export function runInWorkspace<T>(ws: WorkspaceId, fn: () => T): T {
  return als.run({ ws }, fn);
}

/** The agency first, then every reseller that has a login. */
export const allWorkspaces = (): WorkspaceId[] => [null, ...resellerWorkspaces()];

/** First workspace for which `probe` is true (run inside that workspace), or undefined. The agency wins a tie. */
export function findWorkspace(probe: () => unknown): WorkspaceId | undefined {
  for (const ws of allWorkspaces()) if (runInWorkspace(ws, () => !!probe())) return ws;
  return undefined;
}

/** Collect values from every workspace except `exceptWs` (e.g. to see which public names are taken elsewhere). */
export function collectElsewhere<T>(read: () => T[], exceptWs: WorkspaceId = currentWorkspace()): T[] {
  const out: T[] = [];
  for (const ws of allWorkspaces()) if (ws !== exceptWs) out.push(...runInWorkspace(ws, read));
  return out;
}

/** A document of one tool that follows the current workspace: same agency file as before, a separate one per reseller. */
export function ambientDoc(tool: string, envBase: string, fileBase: string): DocIO {
  return {
    read: () => workspaceDoc(tool, envBase, fileBase, currentWorkspace()).read(),
    write: (v) => workspaceDoc(tool, envBase, fileBase, currentWorkspace()).write(v),
  };
}
