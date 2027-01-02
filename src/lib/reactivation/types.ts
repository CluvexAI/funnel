// Reactivation: win back leads who have gone quiet. Shared types, limits and defaults. Safe to import in the browser.

export type Channel = "sms" | "email";

export const FIELDS = [
  { key: "last_activity", label: "Last activity", kind: "date" },
  { key: "created", label: "Added", kind: "date" },
  { key: "name", label: "Name", kind: "text" },
  { key: "email", label: "Email", kind: "text" },
  { key: "phone", label: "Phone", kind: "text" },
  { key: "city", label: "City", kind: "text" },
  { key: "category", label: "Business category", kind: "text" },
  { key: "website", label: "Website", kind: "text" },
  { key: "pipeline", label: "Pipeline", kind: "choice" },
  { key: "stage", label: "Stage", kind: "choice" },
  { key: "source", label: "Source", kind: "choice" },
  { key: "tag", label: "Tag", kind: "tag" },
] as const;
export type FieldKey = (typeof FIELDS)[number]["key"];
export type FieldKind = (typeof FIELDS)[number]["kind"];
export const fieldKind = (key: string): FieldKind | null => FIELDS.find((f) => f.key === key)?.kind ?? null;

export const OPERATORS: Record<FieldKind, readonly { key: string; label: string; needsValue: boolean }[]> = {
  date: [{ key: "older_than", label: "more than … days ago", needsValue: true }, { key: "within", label: "in the last … days", needsValue: true }],
  text: [
    { key: "contains", label: "contains", needsValue: true }, { key: "is", label: "is", needsValue: true }, { key: "is_not", label: "is not", needsValue: true },
    { key: "empty", label: "is empty", needsValue: false }, { key: "not_empty", label: "is filled in", needsValue: false },
  ],
  choice: [{ key: "is", label: "is", needsValue: true }, { key: "is_not", label: "is not", needsValue: true }],
  tag: [{ key: "has", label: "has", needsValue: true }, { key: "not_has", label: "does not have", needsValue: true }],
};

export const SOURCES = [
  { id: "form", name: "Form" }, { id: "manual", name: "Added by hand" }, { id: "lead_finder", name: "Lead Finder" }, { id: "ai_audit", name: "AI Audit" },
] as const;

export interface Condition { field: FieldKey; op: string; value: string }
/** OR of AND groups. No groups (or only empty ones) matches nobody, so an unfinished audience can never mean "everyone". */
export interface Audience { any: Condition[][] }

export interface Step { id: string; channel: Channel; delayMin: number; subject: string; body: string }
export interface SendWindow { on: boolean; start: number; end: number; days: number[]; timezone: string } // start/end: minutes after midnight; days: 0 = Monday
export interface Question { text: string; field: string }
export interface Outcome { label: string; tag: string; description: string }
export type GoalKind = "book" | "collect" | "interest";
/** All three goals keep their own settings, so switching between them in the editor loses nothing. */
export interface Goal { kind: GoalKind; calendarId: string; questions: Question[]; outcomes: Outcome[] }
export interface Assistant { instructions: string; lookUp: boolean; knowledge: string }

export interface Draft {
  name: string;
  audience: Audience;
  smsFrom: string;
  emailSenderId: string;
  steps: Step[];
  window: SendWindow;
  perHour: number;
  goal: Goal;
  assistant: Assistant;
}
export type Status = "draft" | "running" | "paused" | "finished";
export interface Reactivation extends Draft {
  id: string; status: Status; createdAt: number; updatedAt: number;
  /** Set at launch: the business name messages are signed with, and who confirmed these people agreed to be contacted. */
  senderName?: string;
  launchedAt?: number;
  attestedAt?: number;
  /** Why it was paused for the owner (out of credits), or what is holding it back today (a daily limit). */
  pausedFor?: string;
  waitingFor?: string;
  told?: { paused?: boolean; finished?: boolean };
}

export type EnrollStatus = "waiting" | "active" | "replied" | "clicked" | "done" | "opted_out" | "failed" | "stopped";
export interface Enrollment {
  id: string;
  reactivationId: string;
  leadId: string;
  status: EnrollStatus;
  /** The next message to send (position in `steps`). */
  step: number;
  nextAt: number | null;
  createdAt: number;
  startedAt?: number;
  lastContactedAt?: number;
  attempts: number;
  /** Set while a message is with the provider, so no other pass can send it again. */
  sending?: { step: number; at: number };
  note?: string;
  /** The addresses messages actually went to: replies are matched against these, even if the lead is edited later. */
  sent?: Partial<Record<Channel, string>>;
  /** Where each tracked link leads. The link itself carries only a position in this list. */
  links?: string[];
  repliedAt?: number;
  clickedAt?: number;
  /** Set when they wrote and have not been answered; `answering` is set while an answer is being prepared and sent. */
  answerDue?: number;
  answering?: number;
  answerTries?: number;
  /** Automatic answers sent to this person. */
  answered?: number;
  /** Why a person on your team has to take over. The assistant then stays quiet. */
  handover?: string;
  /** Times offered to them: only one of these can be booked. */
  offered?: number[];
  bookingId?: string;
  outcome?: string;
  /** Question → their answer. */
  answers?: Record<string, string>;
  /** Messages that reached the provider. */
  messages?: number;
  told?: { booked?: boolean; handover?: boolean };
}
/** What a person wrote back. */
export interface Inbound { id: string; enrollmentId: string; channel: Channel; text: string; at: number; providerId: string; /** Set on messages we sent. */ ours?: boolean; /** Written by the assistant. */ auto?: boolean }
/** How far one mailbox has been read. */
export interface MailboxState { uidValidity: string; lastUid: number; checkedAt: number; error: string }
export interface Suppressed { channel: Channel; value: string; reason: string; at: number }
export interface LogEntry { id: string; enrollmentId: string; step: number; channel: Channel; ok: boolean; providerId: string; detail: string; at: number }

export const LIMITS = {
  reactivations: 100, groups: 10, conditions: 10, steps: 8, name: 80, value: 200, smsBody: 640, emailBody: 5000, subject: 150,
  delayMin: 90 * 24 * 60, perHour: 500, questions: 10, outcomes: 8, instructions: 4000, knowledge: 8000,
  enrollments: 5000, log: 2000, senderName: 60, inbound: 3000, inboundText: 2000, links: 10, repliesPerPerson: 10, repliesPerDay: 200,
} as const;

export const VARIABLES = [
  { token: "{{first_name|there}}", label: "First name" },
  { token: "{{sender_name}}", label: "Your business name" },
  { token: "{{city}}", label: "City" },
] as const;

export const INACTIVE_DAYS = 90;
export const inactiveAudience = (days = INACTIVE_DAYS): Audience => ({ any: [[{ field: "last_activity", op: "older_than", value: String(days) }]] });

export const GOALS: readonly { kind: GoalKind; label: string; hint: string }[] = [
  { kind: "book", label: "Book an appointment", hint: "Offers a time and books it." },
  { kind: "collect", label: "Collect information", hint: "Asks your questions and saves the answers." },
  { kind: "interest", label: "Find out who is interested", hint: "Sorts each reply into an outcome." },
];

const GOAL_LINE: Record<GoalKind, string> = {
  book: "If they would like to talk or visit, offer a free time and book it.",
  collect: "Ask the questions below one at a time, in your own words, and note each answer.",
  interest: "Work out whether they are interested. If they are, say someone from the team will contact them.",
};
export const suggestedInstructions = (kind: GoalKind): string => [
  "You reply for {{sender_name}} to someone we have not spoken with for a while. We sent them a check-in and they have answered.",
  `Answer their questions briefly, and say so when you do not know. ${GOAL_LINE[kind]}`,
  "Write short, friendly messages. If they are not interested or ask you to stop, thank them, confirm it, and send nothing more.",
].join("\n\n");

export const defaultSteps = (): Step[] => [
  { id: "s1", channel: "sms", delayMin: 0, subject: "", body: "Hi {{first_name|there}}, this is {{sender_name}}. We haven't spoken in a while. Is there anything we can help you with?" },
  { id: "s2", channel: "sms", delayMin: 2 * 24 * 60, subject: "", body: "Hi {{first_name|there}}, {{sender_name}} again. If now isn't a good time, that's fine. Reply whenever it suits you, or reply STOP to opt out." },
  { id: "s3", channel: "email", delayMin: 4 * 24 * 60, subject: "Checking in from {{sender_name}}", body: "Hi {{first_name|there}},\n\nIt has been a while, so we wanted to see how you are doing.\n\nIf there is anything we can help with, just reply to this email.\n\nThank you,\n{{sender_name}}" },
];

export const defaultDraft = (timezone = "UTC"): Draft => ({
  name: "Reactivation",
  audience: inactiveAudience(),
  smsFrom: "",
  emailSenderId: "",
  steps: defaultSteps(),
  window: { on: true, start: 9 * 60, end: 18 * 60, days: [0, 1, 2, 3, 4, 5], timezone },
  perHour: 50,
  goal: {
    kind: "book", calendarId: "", questions: [{ text: "", field: "" }],
    outcomes: [
      { label: "Interested", tag: "reactivation-interested", description: "They want to hear more, buy, book or be contacted." },
      { label: "Not now", tag: "reactivation-not-now", description: "They may be interested later." },
      { label: "Not interested", tag: "reactivation-not-interested", description: "They do not want this." },
    ],
  },
  assistant: { instructions: suggestedInstructions("book"), lookUp: true, knowledge: "" },
});
