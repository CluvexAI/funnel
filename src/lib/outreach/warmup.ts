// Mailbox warm-up. Two honest parts:
//  - A ramp: a new mailbox may send only a few emails a day at first, growing every day until it reaches its own limit. The
//    campaign engine enforces this, so a fresh mailbox can't blast a cold list on day one.
//  - Peer messages: warming mailboxes that YOU own and connected send each other a few short, varied, plain messages.
// What this is not: a warm-up network of strangers' mailboxes, and it does not read or answer messages (that would need
// mailbox read access), so it builds steady sending history, not engagement. It is no substitute for sending relevant email.

import type { Sender } from "./model";

export const RAMP_START = 5;
export const RAMP_STEP = 2;

const DAY = 86_400_000;
export const warmDay = (s: Pick<Sender, "warmup">, now: number): number => (s.warmup?.on ? Math.max(0, Math.floor((now - s.warmup.startedAt) / DAY)) : -1);

/** Campaign emails this mailbox may send today: the ramp while warming, its own limit once the ramp reaches it. */
export function allowedToday(s: Pick<Sender, "dailyLimit" | "warmup">, now: number): number {
  const d = warmDay(s, now);
  return d < 0 ? s.dailyLimit : Math.min(s.dailyLimit, RAMP_START + RAMP_STEP * d);
}

/** Peer messages one warming mailbox sends today (half the ramp, at most 10), only when there is another warming mailbox. */
export function peerTarget(s: Pick<Sender, "dailyLimit" | "warmup">, now: number): number {
  const d = warmDay(s, now);
  return d < 0 ? 0 : Math.min(10, Math.max(1, Math.floor((RAMP_START + RAMP_STEP * d) / 2)));
}

export const warmupDone = (s: Pick<Sender, "dailyLimit" | "warmup">, now: number): boolean => warmDay(s, now) >= 0 && RAMP_START + RAMP_STEP * warmDay(s, now) >= s.dailyLimit;

const SUBJECTS = ["Quick check-in", "Notes from today", "Following up", "Question about next week", "Re: the draft", "Thanks for earlier", "Small update", "Checking a detail", "Agenda for Thursday", "A thought on the schedule"];
const OPENERS = ["Hi,", "Hello,", "Hey there,", "Good morning,", "Hope your week is going well."];
const LINES = [
  "Just checking that this reached you, since I changed a few settings on my side.",
  "I'll send the notes over tomorrow. Let me know if anything should be added.",
  "Thanks for the quick reply earlier. That helped a lot.",
  "Could we move our catch-up to later in the week?",
  "I reviewed the draft and left a couple of small comments.",
  "Nothing urgent here, just keeping you in the loop.",
  "I'll confirm the details once I've heard back from the others.",
];
const CLOSERS = ["Thanks,", "Best,", "Regards,", "Cheers,"];

/** A short, plain, varied message. Deterministic for a given seed so tests (and retries) are stable. */
export function peerMessage(seed: number, fromName: string): { subject: string; text: string } {
  const pick = <T,>(a: readonly T[], k: number) => a[(seed + k * 7) % a.length];
  const body = [pick(LINES, 1), seed % 3 === 0 ? pick(LINES, 3) : ""].filter(Boolean).join(" ");
  return { subject: pick(SUBJECTS, 0), text: `${pick(OPENERS, 2)}\n\n${body}\n\n${pick(CLOSERS, 4)}\n${fromName || "Me"}` };
}
