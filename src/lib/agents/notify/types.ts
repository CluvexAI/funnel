// Agent notifications: what an agent tells the admins, how important it is, and who gets it.
// Priority decides delivery: each agent has a minimum priority it may notify at, each admin has their own minimum and quiet hours.
// Everything is kept in the agent's inbox whatever its priority; the settings only decide what reaches an admin's list. Browser safe (no server imports).

export const PRIORITIES = ["low", "normal", "high", "urgent"] as const;
export type Priority = (typeof PRIORITIES)[number];
export const PRIORITY_LABEL: Record<Priority, string> = { low: "Low", normal: "Normal", high: "High", urgent: "Urgent" };
export const rank = (p: Priority): number => PRIORITIES.indexOf(p);

/** What happened. Each kind has a default priority; an agent's minimum then decides whether it is delivered. */
export const KINDS = {
  "job.done": { label: "A long task finished", priority: "normal" },
  "job.failed": { label: "A long task failed or timed out", priority: "high" },
  "job.paused": { label: "A long task paused and needs an admin", priority: "high" },
  "approval.needed": { label: "An action is waiting for approval", priority: "high" },
  "wake.acted": { label: "A wake-up decided to act", priority: "normal" },
  "wake.noted": { label: "A rules agent was told of an event", priority: "low" },
  "agent.flagged": { label: "The agent needs your attention", priority: "normal" },
  "agent.stopped": { label: "The agent stopped (spend cap or pause)", priority: "urgent" },
} as const satisfies Record<string, { label: string; priority: Priority }>;
export type Kind = keyof typeof KINDS;

export interface AgentNotification {
  id: string;
  agent: string;
  kind: Kind;
  priority: Priority;
  title: string;
  body: string;
  /** In-app path the notification opens. */
  link: string;
  at: number;
  /** Admin ids that have read it. */
  readBy: string[];
  /** Set when this kind of thing happened again and was folded into this one. */
  count: number;
}

/** One agent's control: whether it notifies at all, and the lowest priority it delivers. */
export interface AgentNotifyConfig { enabled: boolean; minPriority: Priority }
export const DEFAULT_AGENT_NOTIFY: AgentNotifyConfig = { enabled: true, minPriority: "normal" };

/** One admin's preferences. Urgent always gets through. Quiet hours are India time; lower priorities wait until they end. */
export interface UserPrefs {
  minPriority: Priority;
  quiet: { from: number; to: number } | null;
  muted: string[];
  /** How: a pop-up on the screen while the console is open, for this priority and above. "off" turns pop-ups off. Notifications are always in the list as well. */
  popup: Priority | "off";
}
export const DEFAULT_PREFS: UserPrefs = { minPriority: "normal", quiet: null, muted: [], popup: "high" };

const IST = 5.5 * 3_600_000;
export const istHour = (at: number): number => Math.floor(((at + IST) % 86_400_000) / 3_600_000);
/** True when `at` is inside quiet hours (which may wrap past midnight, e.g. 22 to 7). */
export const inQuiet = (q: UserPrefs["quiet"], at: number): boolean => {
  if (!q || q.from === q.to) return false;
  const h = istHour(at);
  return q.from < q.to ? h >= q.from && h < q.to : h >= q.from || h < q.to;
};

/** Whether one admin should see a notification now. Pure. */
export function visibleTo(n: Pick<AgentNotification, "agent" | "priority" | "at">, agent: AgentNotifyConfig, prefs: UserPrefs, now: number): boolean {
  if (!agent.enabled) return false;
  if (rank(n.priority) < rank(agent.minPriority)) return false;
  if (prefs.muted.includes(n.agent) && n.priority !== "urgent") return false;
  if (rank(n.priority) < rank(prefs.minPriority)) return false;
  // Held, not lost: a lower priority sent in quiet hours shows once they end.
  if (n.priority !== "urgent" && inQuiet(prefs.quiet, n.at) && inQuiet(prefs.quiet, now)) return false;
  return true;
}
