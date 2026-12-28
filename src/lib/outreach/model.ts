// Outreach data model and the cleaners for everything that arrives from the browser. Pure: no storage, no network.

export type EmailStatus = "valid" | "risky" | "invalid" | "unknown" | "guessed" | "catch_all";
export type Channel = "email" | "linkedin";

export interface Prospect {
  id: string;
  listId: string;
  firstName: string;
  lastName: string;
  email: string;
  emailStatus: EmailStatus;
  emailNote: string;
  company: string;
  domain: string;
  title: string;
  phone: string;
  linkedin: string;
  /** One opening line about them, written or approved by the owner. Used as {{icebreaker}}. */
  icebreaker: string;
  /** Details the search form filters on. All optional: where they are empty, level and department are read from the job title. */
  managementLevel?: string; department?: string; industry?: string; location?: string; skills?: string[];
  companySize?: string; revenue?: number; specialities?: string[]; founded?: number;
  tags: string[];
  /** What happened with this person: notes, emails sent, LinkedIn messages prepared, phone lookups. The last 100 are kept. */
  activity?: ProspectActivity[];
  /** A phone lookup ran and found nothing (shown as "Not found"). */
  phoneTried?: boolean;
  /** Why we may contact them (GDPR / DPDP lawful basis). Required before a prospect can be enrolled. */
  basis: Basis;
  source: "manual" | "csv" | "linkedin-links" | "lead-finder";
  addedAt: number;
  trashedAt?: number;
}

export const LEVELS = ["Owner / Founder", "C-level", "VP", "Director", "Head", "Manager", "Senior", "Mid-level", "Entry-level", "Intern"] as const;
export const DEPARTMENTS = ["Sales", "Marketing", "Engineering", "Product", "Design", "Operations", "Finance", "Human resources", "IT", "Customer support", "Legal", "Medical and health", "Education", "Consulting", "Real estate", "Management"] as const;
export const INDUSTRIES = ["Healthcare", "Dental and medical clinics", "Software and IT services", "Marketing and advertising", "Real estate", "Education and training", "Restaurants and food", "Retail and e-commerce", "Manufacturing", "Construction", "Financial services", "Insurance", "Legal services", "Consulting", "Hospitality and travel", "Fitness and wellness", "Beauty and salons", "Automotive", "Logistics and transport", "Non-profit", "Media and entertainment", "Agriculture", "Energy", "Telecommunications", "Other"] as const;
export const SIZES = ["1-10", "11-50", "51-200", "201-500", "501-1000", "1001-5000", "5001+"] as const;
export const BASES = ["legitimate-interest", "consent", "existing-customer", "unknown"] as const;
export type Basis = (typeof BASES)[number];

/** One weekday of a schedule: whether the campaign may run, and from when to when, in minutes since midnight (0 to 1440). */
export interface ScheduleDay { enabled: boolean; start: number; end: number }
/** A named weekly schedule with an IANA time zone (such as Asia/Kolkata). Days run Monday to Sunday. */
export interface Schedule { id: string; name: string; timezone: string; days: ScheduleDay[]; createdAt: number; updatedAt: number }
export const MAX_SCHEDULES = 30;

/** The ideal customer persona: who the company wants to reach. */
export interface Persona { titles: string[]; levels: string[]; departments: string[]; industries: string[]; sizes: string[]; locations: string[]; skills: string[]; painPoints: string; goals: string; /** The industry and company size as the owner wrote them ("Marketing services", "10-50 employees"); the lists above hold what the search could match. */ industryText: string; sizeText: string }
/** An ideal customer profile (ICP): the company and product, the persona to reach, a connection note, and the saved search that finds those people. */
export interface Icp { id: string; name: string; website: string; company: string; product: string; description: string; /** Step 2, "Add more product details for ICP refinement": what the product does, its key features, and the benefits for customers. */ productDescription: string; features: string; benefits: string; persona: Persona; note: string; searchId: string; createdAt: number; updatedAt: number }
export const MAX_ICPS = 20;
export const emptyPersona = (): Persona => ({ titles: [], levels: [], departments: [], industries: [], sizes: [], locations: [], skills: [], painPoints: "", goals: "", industryText: "", sizeText: "" });

export interface ProspectActivity { id: string; at: number; kind: "added" | "note" | "email" | "linkedin" | "inmail" | "phone"; text: string }
export interface ProspectList { id: string; name: string; createdAt: number }

export interface Sender {
  id: string;
  label: string;
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string; // write-only: never leaves the server
  fromEmail: string;
  fromName: string;
  dailyLimit: number;
  sentToday: { day: string; n: number };
  paused: boolean;
  lastError: string;
  /** When the login was last checked and worked. 0: saved but not checked yet, or the last check failed. Missing on mailboxes saved before checks existed. */
  verifiedAt?: number;
  tags?: string[];
  warmup?: Warmup;
  createdAt: number;
}

/** A mailbox that can send: its login was checked and worked. One saved before checks existed counts as connected; a new or changed one is not until it passes. */
export const isConnected = (s: Pick<Sender, "verifiedAt">): boolean => s.verifiedAt === undefined || s.verifiedAt > 0;
/** Mailbox warm-up: daily volume starts small and grows, and warming mailboxes exchange a few short messages with each other. */
export interface Warmup { on: boolean; startedAt: number; sent: { day: string; n: number } }
/** A domain the owner connected for done-for-you mailboxes: they publish the DNS records, then Cluvex checks them. Up to MAX_DOMAIN_MAILBOXES addresses per domain. */
export interface SendingDomain { id: string; name: string; token: string; verifiedAt: number; addedAt: number }
export const MAX_DOMAIN_MAILBOXES = 5;
export const MAX_DOMAINS = 20;
export type SenderView = Omit<Sender, "pass"> & { hasPassword: boolean; connected: boolean };

export type StepType = "email" | "linkedin" | "delay" | "condition" | "goal";
export const LINKEDIN_ACTIONS = ["view-profile", "like-post", "follow", "connect", "message", "endorse"] as const;
export type LinkedinAction = (typeof LINKEDIN_ACTIONS)[number];
export const CONDITIONS = ["opened", "clicked", "replied", "connected"] as const;
export type ConditionKind = (typeof CONDITIONS)[number];
export const GOALS = ["hot", "warm", "cold"] as const;
export type GoalKind = (typeof GOALS)[number];

export interface Step {
  id: string;
  /** Position on the sequence canvas. */
  x?: number; y?: number;
  type: StepType;
  /** email */ subject?: string; body?: string; variantB?: { subject: string; body: string };
  /** linkedin */ action?: LinkedinAction; note?: string;
  /** delay */ days?: number; hours?: number;
  /** condition: wait this long for the event, then branch */ condition?: ConditionKind; waitDays?: number;
  /** where to go next: a step id, or "end". Conditions use yes/no, everything else `next`. */
  next?: string; yes?: string; no?: string;
  goal?: GoalKind;
}

export interface Rules {
  /** Only people whose email was verified as "valid" are emailed. Everything else (unknown, guessed, catch-all, risky, invalid) is not eligible. */
  verifiedOnly?: boolean;
  skipStatuses: EmailStatus[];
  skipDuplicates: boolean;
  stopOnReply: boolean;
  stopOnCompanyReply: boolean;
  trackOpens: boolean;
  trackClicks: boolean;
  windowStart: number; // hour 0-23, in `timezoneOffsetMin`
  windowEnd: number;
  weekdaysOnly: boolean;
  timezoneOffsetMin: number;
  dailyLimit: number;
  newPerDay: number;
  /** What to do when a variable has no value. */
  missing: "skip" | "blank";
  startAt: number;
  endAt: number;
  /** Create a deal when someone replies or reaches a hot or warm goal. */
  autoDeal: boolean;
  /** LinkedIn to-dos per day for each action, at most the safe ceilings in LINKEDIN_DAILY. */
  linkedinDaily: Partial<Record<LinkedinAction, number>>;
}

/** Whose LinkedIn does the to-dos. A name and a profile link only: no password is kept and nothing is done in LinkedIn for anyone. */
export interface LinkedinAccount {
  id: string; name: string; url: string; paused: boolean; createdAt: number;
  /** Set when the browser extension, signed in to this LinkedIn profile, confirmed it with the pairing code. */
  connectedAt?: number;
  /** Why the account was paused automatically (a checkpoint or a LinkedIn limit), so the owner knows to look. */
  pauseReason?: string;
  /** A one-time pairing code, kept only as a hash, valid for 15 minutes. */
  pairHash?: string; pairExpires?: number;
}
export interface Folder { id: string; name: string; createdAt: number }

export type CampaignStatus = "draft" | "running" | "paused" | "done";
export interface Campaign {
  id: string;
  name: string;
  status: CampaignStatus;
  listIds: string[];
  senderIds: string[];
  /** LinkedIn accounts (up to 5) that take this campaign's LinkedIn to-dos in turn. Missing on campaigns made before accounts existed. */
  liAccountIds?: string[];
  folderId?: string;
  /** Where people come from besides plain lists: a saved LinkedIn database search, run on every scheduled pass, whose matches join the audience list. */
  trigger?: { kind: "search"; searchId: string; listId: string };
  /** The ideal customer profile (ICP) this campaign is for. Required before a campaign with LinkedIn steps can start. */
  icpId?: string;
  /** A named weekly schedule (days, times, time zone) the campaign runs in. Without one, the working window in `rules` applies. */
  scheduleId?: string;
  steps: Step[];
  rules: Rules;
  createdAt: number;
  launchedAt?: number;
}

export type EnrollStatus = "active" | "waiting-task" | "replied" | "unsubscribed" | "bounced" | "done" | "stopped" | "skipped";
export interface Enrollment {
  id: string;
  campaignId: string;
  prospectId: string;
  stepId: string;
  status: EnrollStatus;
  nextRunAt: number;
  senderId?: string;
  threadId: string; // Message-ID root, so replies thread
  events: EventKind[];
  goal?: GoalKind;
  note?: string;
  attempts?: number;
  /** Links in the emails sent to this person, so a click link carries an index, never a destination. */
  links?: string[];
  variant?: "A" | "B";
  enrolledAt: number;
}
export type EventKind = "sent" | "open" | "click" | "reply" | "bounce" | "unsubscribe" | "connected" | "task-done";

export interface OutEvent { id: string; enrollmentId: string; campaignId: string; kind: EventKind; at: number; detail?: string }

/** A LinkedIn action the person does by hand, with the limits and the link ready. Never automated. */
export interface LinkedinTask {
  id: string;
  enrollmentId: string;
  campaignId: string;
  prospectId: string;
  action: LinkedinAction;
  note: string;
  /** The LinkedIn account this to-do is for. */
  accountId?: string;
  dueAt: number;
  doneAt?: number;
  skippedAt?: number;
  /** What LinkedIn did with a connection request the extension sent: sent, pending (already waiting), or already connected. */
  outcome?: "sent" | "pending" | "already";
}

/** One person in a LinkedIn account's network (My network), read by the extension from the account's own connections page. */
export interface NetworkEntry { id: string; accountId: string; name: string; headline: string; url: string; location: string; seenAt: number }

/** One search the AI Employee made: a Google search for the Prospects form or the plain-words box, or a step of a goal it was given. */
export interface SearchLogEntry { id: string; at: number; kind: "google" | "goal" | "sentence"; q: string; page: number; found: number; added: number; filtered: number; readBy: number; engine: string; goal?: string; listId?: string }

export const DEAL_STAGES = ["new", "contacted", "replied", "meeting", "proposal", "won", "lost"] as const;
export type DealStage = (typeof DEAL_STAGES)[number];
export interface DealActivity { id: string; kind: "note" | "stage" | "created" | "task"; text: string; at: number }
export interface Deal {
  id: string; title: string; prospectId: string; campaignId: string; stage: DealStage; value: number; note: string; source: "manual" | "auto" | "import"; createdAt: number; updatedAt: number;
  tags?: string[]; responsibleId?: string;
  /** The main prospect, typed in or filled from a saved prospect. */
  contactName?: string; contactEmail?: string; contactLinkedin?: string; listId?: string;
  activity?: DealActivity[];
  /** When it was won or lost, and why it was lost. Cleared if the deal is reopened. */
  closedAt?: number; lossReason?: string;
}
export const LOSS_REASONS = ["Price too high", "Chose a competitor", "No response", "Bad timing", "Not a fit", "No budget", "Other"] as const;
export const STAGE_LABEL: Record<DealStage, string> = { new: "Lead in", contacted: "Contacted", replied: "Replied", meeting: "Meeting", proposal: "Proposal", won: "Won", lost: "Lost" };

/** A to-do tied to a deal, with a due time ("Schedule" on a deal). */
export const TASK_KINDS = ["task", "email", "meeting", "call"] as const;
export type TaskKind = (typeof TASK_KINDS)[number];
export interface CrmTask {
  id: string; dealId: string; title: string; dueAt: number; doneAt?: number; responsibleId?: string; note: string; createdAt: number;
  /** What kind of activity it is. Old tasks have no kind and are plain tasks. */
  kind?: TaskKind;
  /** Name of the signed-in person who created it. */
  createdBy?: string;
  /** dueAt is the start. endAt is the end when one was given; allDay when no time was. */
  endAt?: number; allDay?: boolean;
  guests?: string[]; location?: string; videoUrl?: string;
  /** Free or busy: whether it takes up the person's time in the team's lists. Not synced to any outside calendar. */
  busy?: boolean;
}
/** Someone deals and tasks can be given to. This is an assignment list, not a sign-in account. */
export interface TeamMember { id: string; name: string; email: string; role: "owner" | "manager" | "member"; createdAt: number }

export interface Suppression { kind: "email" | "domain" | "linkedin"; value: string; reason: string; at: number }

export const DEFAULT_RULES: Rules = {
  verifiedOnly: true,
  skipStatuses: ["invalid", "risky"],
  skipDuplicates: true,
  stopOnReply: true,
  stopOnCompanyReply: true,
  trackOpens: false, // off by default: it hurts deliverability and many clients block it
  trackClicks: false,
  windowStart: 9,
  windowEnd: 17,
  weekdaysOnly: true,
  timezoneOffsetMin: 330,
  dailyLimit: 40,
  newPerDay: 25,
  missing: "skip",
  startAt: 0,
  endAt: 0,
  autoDeal: true,
  linkedinDaily: {},
};

/** Daily ceilings. LinkedIn actions are done by hand, so these keep the person inside what an account can safely do. */
export const LINKEDIN_DAILY: Record<LinkedinAction, number> = { "view-profile": 80, "like-post": 60, follow: 40, connect: 20, message: 40, endorse: 20 };
export const MAX_SENDER_DAILY = 150;
export const MAX_LI_ACCOUNTS = 5;

const clip = (v: unknown, n: number): string => (typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, n) : "");
export const cleanText = clip;
const num = (v: unknown, lo: number, hi: number, d: number): number => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.round(n))) : d; };
export const newId = (p: string): string => `${p}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

export const EMAIL_RE = /^[a-z0-9._%+'-]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/i;
export const cleanEmail = (v: unknown): string => { const e = clip(v, 254).toLowerCase(); return EMAIL_RE.test(e) ? e : ""; };
export const domainOf = (email: string): string => email.split("@")[1] ?? "";
export const cleanDomain = (v: unknown): string => clip(v, 120).toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/[/?#].*$/, "").replace(/[^a-z0-9.-]/g, "");

/** Only real LinkedIn profile links are kept (https://www.linkedin.com/in/name). */
export function cleanLinkedin(v: unknown): string {
  const s = clip(v, 300);
  const m = /^(?:https?:\/\/)?(?:[a-z]{2,3}\.)?linkedin\.com\/in\/([a-z0-9%_-]{2,100})\/?(?:[?#].*)?$/i.exec(s);
  return m ? `https://www.linkedin.com/in/${m[1].toLowerCase()}` : "";
}

/** Employee-count style size labels ("12", "1,200 employees") to a size range. */
export function sizeBucket(label: string): string {
  const n = Number(label.replace(/[^0-9]/g, ""));
  if ((SIZES as readonly string[]).includes(label)) return label;
  if (!Number.isFinite(n) || n <= 0) return "";
  return n <= 10 ? "1-10" : n <= 50 ? "11-50" : n <= 200 ? "51-200" : n <= 500 ? "201-500" : n <= 1000 ? "501-1000" : n <= 5000 ? "1001-5000" : "5001+";
}

const oneOf = <T extends string>(list: readonly T[], v: unknown): T | undefined => { const s = clip(v, 60).toLowerCase(); return list.find((x) => x.toLowerCase() === s); };
const list = (v: unknown, n = 12, len = 40): string[] | undefined => { const a = (Array.isArray(v) ? v : typeof v === "string" ? v.split(/[|;,]/) : []).map((x) => clip(x, len)).filter(Boolean).slice(0, n); return a.length ? a : undefined; };
const money = (v: unknown): number | undefined => { const n = Number(String(v ?? "").replace(/[^0-9.]/g, "")); return Number.isFinite(n) && n > 0 ? Math.min(1e13, Math.round(n)) : undefined; };

/** The optional detail fields, each kept only when it is valid. Levels, departments, industries and sizes must come from the fixed lists. */
export function cleanDetails(r: Record<string, unknown>): Partial<Pick<Prospect, "managementLevel" | "department" | "industry" | "location" | "skills" | "companySize" | "revenue" | "specialities" | "founded">> {
  const year = Number(r.founded);
  const out: ReturnType<typeof cleanDetails> = {};
  const lvl = oneOf(LEVELS, r.managementLevel), dep = oneOf(DEPARTMENTS, r.department), ind = oneOf(INDUSTRIES, r.industry);
  const size = sizeBucket(clip(r.companySize, 20).replace(/\s/g, "").replace("–", "-"));
  if (lvl) out.managementLevel = lvl;
  if (dep) out.department = dep;
  if (ind) out.industry = ind;
  if (size) out.companySize = size;
  const loc = clip(r.location, 100); if (loc) out.location = loc;
  const sk = list(r.skills); if (sk) out.skills = sk;
  const sp = list(r.specialities); if (sp) out.specialities = sp;
  const rev = money(r.revenue); if (rev) out.revenue = rev;
  if (Number.isInteger(year) && year >= 1800 && year <= 2100) out.founded = year;
  return out;
}

/**
 * The profile link as a person pastes it into the Add LinkedIn account box. More forgiving than cleanLinkedin (which guards what the
 * extension sends): it takes the full link, the link without https://, a link whose first letter got lost ("inkedin.com/in/..."), "/in/name",
 * "in/name", or just the name part. It never accepts another site's address, and it only ever produces a linkedin.com/in/ link.
 */
export function cleanLinkedinProfileInput(v: unknown): string {
  const s = clip(v, 300).replace(/^<|>$/g, "").trim();
  const strict = cleanLinkedin(s);
  if (strict) return strict;
  const slug = "([a-z0-9%_-]{2,100})";
  const tail = "\\/?(?:[?#].*)?$";
  const found =
    new RegExp(`^(?:https?:\\/\\/)?(?:[a-z]{2,3}\\.)?l?inkedin\\.com\\/in\\/${slug}${tail}`, "i").exec(s) ??
    new RegExp(`^\\/?in\\/${slug}${tail}`, "i").exec(s) ??
    new RegExp(`^@?${slug}$`, "i").exec(s);
  return found ? `https://www.linkedin.com/in/${found[1].toLowerCase()}` : "";
}

/** A LinkedIn company page link (https://www.linkedin.com/company/name), or "". */
export function cleanLinkedinCompany(v: unknown): string {
  const m = /^(?:https?:\/\/)?(?:[a-z]{2,3}\.)?linkedin\.com\/company\/([a-z0-9%_.-]{1,100})(?:\/[^?#]*)?(?:[?#].*)?$/i.exec(clip(v, 300));
  return m ? `https://www.linkedin.com/company/${m[1].toLowerCase()}` : "";
}

/** A phone number as typed or imported, kept only when it looks like one: 7 to 15 digits, an optional leading +, tidied to +digits. */
export function cleanPhoneNumber(v: unknown): string {
  const s = typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "";
  const digits = s.replace(/\D/g, "");
  if (digits.length < 7 || digits.length > 15 || !/^[+\d\s().-]+$/.test(s)) return "";
  return `${s.startsWith("+") ? "+" : s.startsWith("00") ? "+" : ""}${s.startsWith("00") ? digits.slice(2) : digits}`;
}

export function cleanProspect(raw: unknown, listId: string, source: Prospect["source"]): Omit<Prospect, "id" | "addedAt" | "emailStatus" | "emailNote"> | null {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const email = cleanEmail(r.email);
  const linkedin = cleanLinkedin(r.linkedin);
  const firstName = clip(r.firstName, 60), lastName = clip(r.lastName, 60);
  const company = clip(r.company, 100);
  if (!email && !linkedin && !(firstName && (r.domain || r.company)) && !(company && cleanDomain(r.domain))) return null; // nothing to reach them with or find them by
  const domain = cleanDomain(r.domain) || (email ? domainOf(email) : "");
  const basis = (BASES as readonly string[]).includes(r.basis as string) ? (r.basis as Basis) : "unknown";
  const tags = Array.isArray(r.tags) ? r.tags.map((t) => clip(t, 30)).filter(Boolean).slice(0, 10) : [];
  return { listId, firstName, lastName, email, company: clip(r.company, 100), domain, title: clip(r.title, 100), phone: cleanPhoneNumber(r.phone), linkedin, icebreaker: clip(r.icebreaker, 300), tags, basis, source, ...cleanDetails(r) };
}

export function cleanStep(raw: unknown, i: number): Step | null {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const id = clip(r.id, 30) || `s${i + 1}`;
  const type = r.type as StepType;
  const to = (v: unknown): string | undefined => (typeof v === "string" && v ? clip(v, 30) : undefined);
  const coord = (v: unknown): number | undefined => (v === undefined || v === null || v === "" || !Number.isFinite(Number(v)) ? undefined : Math.round(Math.min(5000, Math.max(0, Number(v)))));
  const pos = { x: coord(r.x), y: coord(r.y) };
  if (type === "email") {
    const subject = clip(r.subject, 200), body = typeof r.body === "string" ? r.body.replace(/\r/g, "").slice(0, 8000) : "";
    const vb = r.variantB as { subject?: unknown; body?: unknown } | undefined;
    const variantB = vb && clip(vb.subject, 200) && typeof vb.body === "string" ? { subject: clip(vb.subject, 200), body: vb.body.replace(/\r/g, "").slice(0, 8000) } : undefined;
    return { ...pos, id, type, subject, body, variantB, next: to(r.next) };
  }
  if (type === "linkedin") {
    const action = (LINKEDIN_ACTIONS as readonly string[]).includes(r.action as string) ? (r.action as LinkedinAction) : undefined;
    return { ...pos, id, type, action, note: typeof r.note === "string" ? r.note.slice(0, 1500) : "", next: to(r.next) };
  }
  if (type === "delay") return { ...pos, id, type, days: num(r.days, 0, 60, 2), hours: num(r.hours, 0, 23, 0), next: to(r.next) };
  if (type === "condition") {
    const condition = (CONDITIONS as readonly string[]).includes(r.condition as string) ? (r.condition as ConditionKind) : undefined;
    return { ...pos, id, type, condition, waitDays: num(r.waitDays, 1, 30, 3), yes: to(r.yes), no: to(r.no) };
  }
  if (type === "goal") return { ...pos, id, type, goal: (GOALS as readonly string[]).includes(r.goal as string) ? (r.goal as GoalKind) : "warm" };
  return null;
}

export function cleanRules(raw: unknown): Rules {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const d = DEFAULT_RULES;
  const bool = (v: unknown, dv: boolean) => (typeof v === "boolean" ? v : dv);
  const skip = Array.isArray(r.skipStatuses) ? (r.skipStatuses as unknown[]).filter((s): s is EmailStatus => ["valid", "risky", "invalid", "unknown", "guessed", "catch_all"].includes(s as string)) : d.skipStatuses;
  const ws = num(r.windowStart, 0, 23, d.windowStart);
  return {
    verifiedOnly: bool(r.verifiedOnly, d.verifiedOnly ?? true),
    skipStatuses: skip,
    skipDuplicates: bool(r.skipDuplicates, d.skipDuplicates),
    stopOnReply: bool(r.stopOnReply, d.stopOnReply),
    stopOnCompanyReply: bool(r.stopOnCompanyReply, d.stopOnCompanyReply),
    trackOpens: bool(r.trackOpens, d.trackOpens),
    trackClicks: bool(r.trackClicks, d.trackClicks),
    windowStart: ws,
    windowEnd: Math.max(ws + 1, num(r.windowEnd, 1, 24, d.windowEnd)),
    weekdaysOnly: bool(r.weekdaysOnly, d.weekdaysOnly),
    timezoneOffsetMin: num(r.timezoneOffsetMin, -720, 840, d.timezoneOffsetMin),
    dailyLimit: num(r.dailyLimit, 1, MAX_SENDER_DAILY * 5, d.dailyLimit),
    newPerDay: num(r.newPerDay, 1, 500, d.newPerDay),
    missing: r.missing === "blank" ? "blank" : "skip",
    startAt: num(r.startAt, 0, 4102444800000, 0),
    endAt: num(r.endAt, 0, 4102444800000, 0),
    autoDeal: bool(r.autoDeal, d.autoDeal),
    linkedinDaily: Object.fromEntries(LINKEDIN_ACTIONS.flatMap((a) => { const v = Number((r.linkedinDaily as Record<string, unknown> | undefined)?.[a]); return Number.isFinite(v) && v > 0 ? [[a, Math.min(LINKEDIN_DAILY[a], Math.round(v))]] : []; })),
  };
}

/** Problems that stop a launch. An empty list means ready. */
export function launchProblems(c: Pick<Campaign, "steps" | "listIds" | "senderIds"> & { liAccountIds?: string[]; icpId?: string }, senders: (Pick<Sender, "id" | "paused"> & Partial<Pick<Sender, "verifiedAt" | "lastError">>)[], hasEmailStep = c.steps.some((s) => s.type === "email"), liAccounts: Pick<LinkedinAccount, "id" | "paused">[] = [], icpIds?: string[]): string[] {
  const out: string[] = [];
  // Before connection requests or any LinkedIn step run, the company must say who the ideal customer is.
  if (icpIds !== undefined && c.steps.some((s) => s.type === "linkedin") && !(c.icpId && icpIds.includes(c.icpId))) out.push("Choose the ideal customer profile (ICP) for this LinkedIn campaign. Define one first in LinkedIn, Ideal customers (ICP).");
  if (c.liAccountIds !== undefined && c.steps.some((s) => s.type === "linkedin") && !c.liAccountIds.some((id) => liAccounts.some((a) => a.id === id && !a.paused))) out.push("Pick a LinkedIn account that isn't paused, for the LinkedIn steps.");
  if (!c.listIds.length) out.push("Pick at least one prospect list.");
  if (!c.steps.length) out.push("Add at least one step.");
  if (hasEmailStep && !c.senderIds.some((id) => senders.some((s) => s.id === id && !s.paused && isConnected(s)))) out.push("Pick a sender mailbox that is connected and not paused. Add it under Mailboxes and press Check connection.");
  for (const s of c.steps) {
    if (s.type === "email" && (!s.subject || !s.body?.trim())) out.push(`Step ${s.id}: write a subject and a message.`);
    if (s.type === "linkedin" && !s.action) out.push(`Step ${s.id}: choose a LinkedIn action.`);
    if (s.type === "condition" && !s.condition) out.push(`Step ${s.id}: set the condition.`);
    if (s.type === "email" && s.body && !/\{\{\s*unsubscribe\s*\}\}/i.test(s.body)) out.push(`Step ${s.id}: add {{unsubscribe}} so every email has an opt-out.`);
  }
  const ids = new Set(c.steps.map((s) => s.id));
  for (const s of c.steps) for (const t of [s.next, s.yes, s.no]) if (t && t !== "end" && !ids.has(t)) out.push(`Step ${s.id} points to a step that doesn't exist.`);
  return out;
}
