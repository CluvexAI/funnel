// Playbook validation + quiet-hours timing preview (§4.4 step 5 · A4).
// Pure functions so the editor, the wizard and tests can share them.

import type { AgentConfig, PlaybookStep } from "./types";
import { DEFAULT_BANNED_CLAIMS } from "./store";

export interface PlaybookIssue {
  stepId: string;
  order: number;
  severity: "blocker" | "warning";
  message: string;
}

const DAY_MS = 86_400_000;

function toMinutes(hhmm: string): number {
  const [h = 0, m = 0] = hhmm.split(":").map((n) => Number(n) || 0);
  return h * 60 + m;
}

/** Roll a timestamp forward into the next allowed window (§R9 quiet hours). */
export function applyQuietHours(when: Date, quiet: AgentConfig["quietHours"]): Date {
  if (!quiet.enabled) return when;
  const start = toMinutes(quiet.start);
  const end = toMinutes(quiet.end);
  if (start === end) return when;
  const mins = when.getHours() * 60 + when.getMinutes();
  const inside = start < end ? mins >= start && mins < end : mins >= start || mins < end;
  if (inside) return when;
  const out = new Date(when);
  if (start < end ? mins < start : mins >= start) {
    out.setHours(Math.floor(start / 60), start % 60, 0, 0);
    return out;
  }
  out.setDate(out.getDate() + 1);
  out.setHours(Math.floor(start / 60), start % 60, 0, 0);
  return out;
}

export interface TimingRow {
  order: number;
  label: string;
  channel: string;
  /** Raw schedule (delay stack, no quiet-hours adjustment). */
  raw: Date;
  /** After the quiet-hours roll. */
  effective: Date;
  shifted: boolean;
}

/** Stack the enabled steps' delays from "now" and show what quiet hours do to them. */
export function timingPreview(steps: PlaybookStep[], config: AgentConfig): TimingRow[] {
  const factor = config.speed === "fast" ? 1 / 60 : 1;
  const rows: TimingRow[] = [];
  let cursor = Date.now();
  for (const step of [...steps].sort((a, b) => a.order - b.order)) {
    if (!step.enabled) continue;
    cursor += step.delaySeconds * 1000 * factor;
    const raw = new Date(cursor);
    const effective = applyQuietHours(raw, config.quietHours);
    rows.push({
      order: step.order,
      label: step.label,
      channel: step.channel,
      raw,
      effective,
      shifted: effective.getTime() !== raw.getTime(),
    });
    if (cursor > Date.now() + 90 * DAY_MS) break;
  }
  return rows;
}

export function validatePlaybook(steps: PlaybookStep[], config: AgentConfig): PlaybookIssue[] {
  const issues: PlaybookIssue[] = [];
  const banned = [...DEFAULT_BANNED_CLAIMS, ...config.bannedClaims].map((p) => p.trim().toLowerCase()).filter(Boolean);
  const smsSteps = steps.filter((s) => s.enabled && s.channel === "sms");
  const usesOptOut = (body: string) => config.optOut.keywords.some((k) => body.toUpperCase().includes(k.toUpperCase()));

  for (const step of [...steps].sort((a, b) => a.order - b.order)) {
    const push = (severity: PlaybookIssue["severity"], message: string) =>
      issues.push({ stepId: step.id, order: step.order, severity, message });

    if (step.enabled && (step.channel === "sms" || step.channel === "email") && !step.body.trim()) {
      push("blocker", "Message body is empty — the gate will not send a blank message.");
    }
    if (step.enabled && step.body) {
      const lower = step.body.toLowerCase();
      const hit = banned.find((p) => lower.includes(p));
      if (hit) push("blocker", `Contains banned claim “${hit}” — the Policy Gate blocks this step.`);
      if (step.channel === "sms" && !usesOptOut(step.body) && smsSteps.length > 0) {
        push("warning", "SMS body has no opt-out wording — add one of your STOP keywords (§7.1.4).");
      }
      if (step.body.includes("{link}") && !config.tools.payment) {
        push("warning", "Uses {link} but the Payments tool is not connected (R15).");
      }
      if ((step.body.toLowerCase().includes("book") || step.channel === "task") && step.body.includes("{calendar}") && !config.tools.calendar) {
        push("warning", "Uses {calendar} but the Calendar tool is not connected (R15).");
      }
    }
    if (step.enabled && step.delaySeconds > 14 * 86_400) {
      push("warning", "Delay is longer than 14 days — the lead may go cold before this step runs.");
    }
    if (step.delaySeconds < 0) {
      push("blocker", "Delay cannot be negative.");
    }
  }

  const duplicate = steps.find((s, i) => steps.findIndex((x) => x.order === s.order) !== i);
  if (duplicate) {
    issues.push({ stepId: duplicate.id, order: duplicate.order, severity: "warning", message: "Two steps share the same order — reordering will collapse them." });
  }

  return issues;
}
