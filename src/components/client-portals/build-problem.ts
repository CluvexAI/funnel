// Client Portals — says WHY a portal build did not finish cleanly, in words the person creating it can act on. The server records the reason on the job
// (its error, the stage that failed, or the live checks that did not pass); this only turns that into one message. It never says "nothing was charged"
// unless the build really failed: a portal that was created but did not pass every check exists and is shown.

import type { CreateJobView } from "./api";

interface Parity { total: number; passed: number; failures: { id: string; reason: string }[] }
type Job = Pick<CreateJobView, "status" | "stages" | "error"> & { parity?: Parity | null };

const clean = (s: string, n = 160): string => s.replace(/\s+/g, " ").trim().slice(0, n);

/** The reasons, most specific first: the job's own error, the stage that failed (with its detail), then the checks that did not pass. */
export function buildProblems(job: Job): string[] {
  const out: string[] = [];
  if (job.error) out.push(clean(job.error, 300));
  for (const s of job.stages) if (s.status === "failed") out.push(`${s.label}${s.detail ? `: ${clean(s.detail)}` : " did not finish"}`);
  for (const f of job.parity?.failures ?? []) out.push(clean(f.reason));
  return [...new Set(out)];
}

/** One message for a build that did not produce a usable portal. */
export function failedBuildMessage(job: Job): string {
  const why = buildProblems(job).slice(0, 3);
  const head = job.status === "needs_category" ? "We could not tell the business category: pick one and try again."
    : job.status === "failed" ? "The portal could not be built. Nothing was charged." : "The portal build did not finish.";
  return why.length ? `${head} Reason: ${why.join(" · ")}` : `${head} No reason was recorded; check the server log.`;
}

/** One message for a portal that WAS created but did not pass every check yet. */
export function incompleteBuildNote(job: Job): string {
  const why = buildProblems(job);
  const shown = why.slice(0, 3).join(" · ");
  const more = why.length > 3 ? ` (+${why.length - 3} more)` : "";
  const passed = job.parity ? ` ${job.parity.passed} of ${job.parity.total} checks passed.` : "";
  return `Created, but not everything is ready yet.${passed}${shown ? ` ${shown}${more}` : ""}`;
}
