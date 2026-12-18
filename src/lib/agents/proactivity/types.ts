// Proactivity: when an AI agent wakes up on its own, and whether what it finds is worth its attention.
//   Scheduled task   a cron time: the agent wakes and does the task it was given (no judging; the time is the reason).
//   Heartbeat        every N minutes (30 by default): the agent wakes, looks at the calendar for what is due, and decides whether anything needs doing.
//   Event            something happens in the application (a lead arrives, a booking is made, a payment comes in): the agent decides whether to act.
// The standing instructions are the owner's standing orders: what this agent should watch for and when it should act or stay quiet.

export const EVENT_TYPES = ["lead.captured", "audit.completed", "booking.created", "payment.received", "client.won"] as const;
export type EventType = (typeof EVENT_TYPES)[number];

export const EVENT_CATALOG: Record<EventType, { label: string; when: string; fields: string }> = {
  "lead.captured": { label: "New lead from a form", when: "Someone fills in a public form or lead capture.", fields: "name, city, category, source" },
  "audit.completed": { label: "AI audit finished", when: "A reseller generates an audit report for a business.", fields: "business name, city, category, score" },
  "booking.created": { label: "Booking made", when: "Someone books a time on a booking page.", fields: "calendar, start time, status" },
  "payment.received": { label: "Payment received", when: "A subscription or order is paid.", fields: "gateway, order id" },
  "client.won": { label: "Lead became a client", when: "A client portal is created for a lead.", fields: "business name, city" },
};

export interface HeartbeatConfig {
  enabled: boolean;
  /** Minutes between wake-ups. 30 unless changed. */
  everyMin: number;
  /** Do not wake between these hours (IST, 0 to 23); null = always. */
  quiet: { from: number; to: number } | null;
  lastAt: number | null;
  nextAt: number | null;
}

/** The named fields an event carries (and so the fields a rule condition can look at). */
export const EVENT_FIELDS: Record<EventType, string[]> = {
  "lead.captured": ["name", "city", "category", "source"],
  "audit.completed": ["name", "city", "category", "score"],
  "booking.created": ["calendar", "startAt", "status"],
  "payment.received": ["gateway", "orderId"],
  "client.won": ["name", "city"],
};

/** One fixed condition of a rules agent's standing orders: "<field> <op> <value>". All of an event's conditions must hold for the agent to act. */
export const CONDITION_OPS = { is: "is", "is-not": "is not", contains: "contains", "not-contains": "does not contain", "at-least": "is at least", "at-most": "is at most" } as const;
export type ConditionOp = keyof typeof CONDITION_OPS;
export interface Condition { field: string; op: ConditionOp; value: string }
export const MAX_CONDITIONS = 5;

export interface EventTrigger { type: EventType; enabled: boolean; /** Rules agents only: the conditions that must all hold. A model agent is told its instruction in words instead. */ conditions?: Condition[]; /** What to do when it happens, in the owner's words. Added to the standing instructions. */ instruction: string; /** Do not wake for this event type more than once in this many minutes. */ cooldownMin: number; lastAt: number | null }

export interface ProactiveConfig {
  enabled: boolean;
  /** The owner's standing instructions: what to watch for, when to act, when to leave things alone. Needed for the heartbeat and events. */
  standing: string;
  heartbeat: HeartbeatConfig;
  events: EventTrigger[];
  updatedAt: number;
}

export interface PendingEvent { id: string; type: EventType; at: number; workspace: string | null; data: Record<string, string | number | null> }

/** One thing a wake-up looked at. */
export interface Signal { source: "crm-task" | "booking" | "meeting" | "event"; id: string; title: string; at: number | null; state: "overdue" | "due" | "upcoming" | "new"; }

export type WakeTrigger = "heartbeat" | "schedule" | "event" | "manual";
export type WakeDecision = "nothing-to-look-at" | "not-worth-it" | "acted" | "noted" | "skipped" | "failed";

export interface Wake {
  id: string;
  at: number;
  trigger: WakeTrigger;
  detail: string;
  signals: number;
  decision: WakeDecision;
  reason: string;
  jobId: string;
  costUsd: number;
  /** True when the model was called (the wake-ups that cost money). */
  usedModel: boolean;
  /** What it looked at, as a short fingerprint: the same fingerprint twice means nothing new. */
  sig: string;
}

export const MIN_HEARTBEAT_MIN = 15;
export const MAX_HEARTBEAT_MIN = 1440;
export const DEFAULT_HEARTBEAT_MIN = 30;
export const MAX_STANDING_CHARS = 4000;
export const MAX_WAKES_KEPT = 100;
export const MAX_INBOX = 50;
/** Wake-ups that use the model, per agent per day (IST). Past it the agent stays asleep until tomorrow, so a busy day cannot run up a bill. */
export const MAX_MODEL_WAKES_PER_DAY = 48;
/** How far ahead the heartbeat looks in the calendar. */
export const HORIZON_HOURS = 24;
/** Events handled per agent per tick. */
export const EVENTS_PER_TICK = 5;

export const DEFAULT_CONFIG = (): ProactiveConfig => ({
  enabled: false,
  standing: "",
  heartbeat: { enabled: false, everyMin: DEFAULT_HEARTBEAT_MIN, quiet: null, lastAt: null, nextAt: null },
  events: EVENT_TYPES.map((type) => ({ type, enabled: false, instruction: "", cooldownMin: 10, lastAt: null })),
  updatedAt: 0,
});
