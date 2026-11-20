// What state each playbook step is in, worked out from the scans and what the owner recorded. Pure: no storage, no network.
// verified = every scan check the step names passes on the newest ready scan; self = the owner said it is done; link = done with a checked link.

import type { SeoScan } from "../types";
import { PHASES, STEPS, type StepDef } from "./steps";

export type Recorded = { status: "todo" | "doing" | "done" | "skipped"; source?: "self" | "link"; doneAt?: number; note?: string; evidence?: { url: string; ok: boolean; checkedAt: number }[]; skippedWhy?: string };
export type StepState = "todo" | "doing" | "done" | "skipped";
export interface StepView { id: string; phase: number; state: StepState; how: "verified" | "data" | "link" | "self" | "open"; blockedBy: string[]; failing: string[]; rank: number }
export interface Progress { done: number; total: number; percent: number }

export function derive(scans: SeoScan[], recorded: Record<string, Recorded>, signals: Record<string, boolean> = {}): { steps: StepView[]; next: StepView | null; phases: { n: number; progress: Progress }[]; overall: Progress } {
  const ready = scans.filter((s) => s.status === "ready").sort((a, b) => b.createdAt - a.createdAt);
  const latest = ready[0];
  const byCheck = new Map((latest?.checks ?? []).map((c) => [c.id, c]));
  const prio = new Map((latest?.actions ?? []).map((a) => [a.checkId, a.priority]));
  const views = new Map<string, StepView>();

  const base = (s: StepDef, i: number): StepView => {
    const rec = recorded[s.id];
    let state: StepState = rec?.status ?? "todo";
    let how: StepView["how"] = "open";
    let failing: string[] = [];
    if (s.id === "run-scan") {
      if (latest) { state = "done"; how = "verified"; }
    } else if (s.id === "rescan") {
      if (ready.length >= 2) { state = "done"; how = "verified"; }
    } else if (s.checks?.length && latest && state !== "skipped") {
      const known = s.checks.map((id) => byCheck.get(id)).filter((c): c is NonNullable<typeof c> => !!c && c.status !== "unknown");
      if (known.length) {
        failing = known.filter((c) => c.status !== "pass").map((c) => c.id);
        if (failing.length === 0) { state = "done"; how = "verified"; }
        else if (state === "done" && rec?.source !== "link") state = "doing"; // said done, but the scan disagrees
      }
    }
    if (how === "open" && signals[s.id] && state !== "skipped") { state = "done"; how = "data"; } // the data entered in the guide completes it
    if (how === "open" && state === "done") how = rec?.source === "link" ? "link" : "self";
    const bonus = prio.get(s.checks?.find((id) => prio.has(id)) ?? "") ?? 0;
    return { id: s.id, phase: s.phase, state, how, blockedBy: [], failing, rank: s.phase * 1000 + i - bonus * 2 };
  };
  STEPS.forEach((s, i) => views.set(s.id, base(s, i)));
  for (const s of STEPS) {
    views.get(s.id)!.blockedBy = (s.needs ?? []).filter((n) => { const x = views.get(n); return !!x && x.state !== "done" && x.state !== "skipped"; });
  }
  const steps = [...views.values()];
  const open = steps.filter((v) => (v.state === "todo" || v.state === "doing") && v.blockedBy.length === 0).sort((a, b) => a.rank - b.rank);
  const next = open.find((v) => v.failing.length) ?? open[0] ?? null; // a step with failing scan checks is the most direct gain
  const prog = (xs: StepView[]): Progress => {
    const done = xs.filter((x) => x.state === "done").length;
    const total = xs.filter((x) => x.state !== "skipped").length;
    return { done, total, percent: total ? Math.round((done / total) * 100) : 100 };
  };
  return { steps, next, phases: PHASES.map((p) => ({ n: p.n, progress: prog(steps.filter((s) => s.phase === p.n)) })), overall: prog(steps) };
}

/** A Markdown roadmap for the owner: what is done, what is open, what was skipped and why. */
export function roadmapMarkdown(host: string, scans: SeoScan[], recorded: Record<string, Recorded>, date = new Date().toISOString().slice(0, 10), signals: Record<string, boolean> = {}): string {
  const d = derive(scans, recorded, signals);
  const vmap = new Map(d.steps.map((s) => [s.id, s]));
  const out = [`# Optimization roadmap: ${host}`, "", `Updated ${date}. ${d.overall.done} of ${d.overall.total} steps done (${d.overall.percent}%).`, ""];
  for (const p of PHASES) {
    out.push(`## ${p.n}. ${p.title}`, "");
    for (const s of STEPS.filter((x) => x.phase === p.n)) {
      const v = vmap.get(s.id)!;
      const mark = v.state === "done" ? "[x]" : v.state === "skipped" ? "[-]" : "[ ]";
      const tail = v.state === "done" ? ` - ${v.how === "verified" ? "checked by the scan" : v.how === "data" ? "done from the data entered" : v.how === "link" ? "done, link checked" : "marked done"}` : v.state === "skipped" ? ` - skipped: ${recorded[s.id]?.skippedWhy || "no reason given"}` : ` - ${s.effort}`;
      out.push(`- ${mark} ${s.title}${tail}`);
    }
    out.push("");
  }
  return out.join("\n");
}
