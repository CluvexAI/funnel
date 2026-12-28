// VSL: who the video is for. The ideal customer profile (ICP) is worked out from the audit alone, so every pain point points at a real problem the audit
// found (`issueId`). Nothing is added from outside the audit. The script agent reads it to choose which problems to show and how to speak to this owner.

import type { Audit } from "@/lib/ai-audit/store";
import { inr } from "@/lib/ai-audit/local";
import type { Issue } from "./issues";

export interface IcpPain { text: string; issueId: string }
export interface Icp {
  business: string;
  /** What kind of business, and where: "Dentist in Pune". */
  description: string;
  /** Who is watching. */
  buyer: string;
  /** What the audit says is hurting them, worst first. Each cites the issue it came from. */
  painPoints: IcpPain[];
  /** The owner's likely goal, stated plainly. This is the one inferred line; it names no figure. */
  goal: string;
  /** What the audit estimates they lose a month, as the audit states it, or null. */
  moneyAtStake: { text: string; basis: string } | null;
  /** How to speak to them. */
  tone: string;
}

export const MAX_PAIN_POINTS = 5;

export function deriveIcp(a: Audit, issues: Issue[]): Icp {
  const b = a.business;
  const kind = (b.category ?? "").trim();
  const where = (b.city ?? "").trim();
  const description = [kind || "Local business", where ? `in ${where}` : ""].filter(Boolean).join(" ");
  const pains = issues.filter((i) => i.severity !== "note" || issues.length < MAX_PAIN_POINTS).slice(0, MAX_PAIN_POINTS).map((i) => ({ text: i.title, issueId: i.id }));
  const hasLoss = !!a.loss && a.loss.monthly > 0;
  return {
    business: b.name,
    description,
    buyer: `The owner of ${b.name}`,
    painPoints: pains,
    goal: "Get found by more local customers and turn them into enquiries and bookings.",
    moneyAtStake: hasLoss ? { text: `about ${inr(a.loss!.monthly)} a month`, basis: a.loss!.basis } : null,
    tone: "Plain-spoken, respectful and practical. Speak to a busy owner, not to a marketer.",
  };
}
