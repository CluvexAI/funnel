// Backlinks of a project's website: one fresh reading from the market-data service, saved on the project (projects.ts) so the change over time can be shown.

import { addBacklinkSnapshot, getProject, type BacklinkSnap } from "./projects";
import { DataForSeoError, fetchBacklinkSummary, type CallOptions } from "./providers/dataforseo";
import { recordUsage } from "./usage";

/** Fetches and saves a reading, and returns all saved readings (oldest first). Throws a readable error when the project or the data is missing, so a charge is refunded. */
export async function refreshBacklinks(projectId: string, opts: CallOptions & { now?: number } = {}): Promise<BacklinkSnap[]> {
  const project = getProject(projectId);
  if (!project) throw new DataForSeoError("That project was not found.");
  const now = opts.now ?? Date.now();
  const got = await fetchBacklinkSummary(project.host, opts);
  const { costUsd, ...snap } = got;
  recordUsage("seo-geo-backlinks", 1, costUsd, project.host, now);
  const saved = addBacklinkSnapshot(projectId, snap, new Date(now).toISOString().slice(0, 10));
  if (!saved.ok) throw new DataForSeoError(saved.error);
  return saved.value.backlinks ?? [];
}
