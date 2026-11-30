// Reports: what the campaigns did, at a glance, in three views (Email, LinkedIn, General) for a date range, with filters by campaign and account and
// a time series by hour, day, week or month. Everything is counted from what Outreach recorded (events and LinkedIn to-dos); nothing is estimated.
// Rates count people, not messages: "open rate" is the share of the people contacted who opened at least once.
//   Not recorded, so shown as such: auto-replies (Cluvex does not read the inbox, so replies are marked by you or arrive through tracking),
//   InMail (Cluvex does not send it), and which reply came from which channel when someone was contacted on both.

import { ALL_COLUMN_KEYS, CAMPAIGN_COLUMNS, LOCKED_KEYS, RECIPIENT_COLUMNS } from "./report-columns";
import type { Db } from "./engine";
import type { LinkedinAction, OutEvent } from "./model";

export type Bucket = "hour" | "day" | "week" | "month";
export interface ReportParams { campaignId?: unknown; senderId?: unknown; liAccountId?: unknown; from?: unknown; to?: unknown; bucket?: unknown; tzMin?: unknown }

const HOUR = 3_600_000, DAY = 86_400_000;
const pct = (n: number, d: number): number => (d > 0 ? Math.round((n / d) * 1000) / 10 : 0);
const num = (v: unknown, fallback: number): number => (Number.isFinite(Number(v)) && v !== null && v !== "" ? Number(v) : fallback);

/** The start of the bucket that holds `t`, on the clock `tzMin` minutes ahead of UTC. Weeks start on Monday. */
export function bucketStart(t: number, bucket: Bucket, tzMin: number): number {
  const local = t + tzMin * 60_000;
  const d = new Date(local);
  let start: number;
  if (bucket === "hour") start = Math.floor(local / HOUR) * HOUR;
  else if (bucket === "day") start = Math.floor(local / DAY) * DAY;
  else if (bucket === "week") { const day = Math.floor(local / DAY) * DAY; start = day - ((new Date(day).getUTCDay() + 6) % 7) * DAY; }
  else start = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1);
  return start - tzMin * 60_000;
}
const nextBucket = (start: number, bucket: Bucket, tzMin: number): number => {
  if (bucket === "hour") return start + HOUR;
  if (bucket === "day") return start + DAY;
  if (bucket === "week") return start + 7 * DAY;
  const d = new Date(start + tzMin * 60_000);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1) - tzMin * 60_000;
};

export interface Series { labels: number[]; email: { sent: number[]; opens: number[]; clicks: number[]; replies: number[] }; linkedin: { requests: number[]; accepted: number[]; messages: number[]; replies: number[] }; general: { contacted: number[]; replies: number[] } }

export function buildReport(db: Db, p: ReportParams, now = Date.now()) {
  const to = Math.max(1, num(p.to, now));
  const from = Math.min(to, Math.max(0, num(p.from, to - 30 * DAY)));
  const tzMin = Math.max(-840, Math.min(840, Math.round(num(p.tzMin, 0))));
  const bucket: Bucket = p.bucket === "hour" || p.bucket === "week" || p.bucket === "month" ? p.bucket : "day";
  const campaignId = typeof p.campaignId === "string" ? p.campaignId : "";
  const senderId = typeof p.senderId === "string" ? p.senderId : "";
  const liAccountId = typeof p.liAccountId === "string" ? p.liAccountId : "";
  const inRange = (t: number) => t >= from && t <= to;

  const enrollments = new Map(db.enrollments.map((e) => [e.id, e]));
  const campaignOk = (id: string) => !campaignId || id === campaignId;
  const events = db.events.filter((e) => inRange(e.at) && campaignOk(e.campaignId));

  // ── Email ──
  const emailEv = (e: OutEvent) => !senderId || enrollments.get(e.enrollmentId)?.senderId === senderId;
  const sentEv = events.filter((e) => e.kind === "sent" && emailEv(e));
  const first = sentEv.filter((e) => e.detail?.startsWith("first")).length;
  const bounced = events.filter((e) => e.kind === "bounce" && emailEv(e)).length;
  const people = (kind: string) => new Set(events.filter((e) => e.kind === kind && emailEv(e)).map((e) => e.enrollmentId));
  const contactedEmail = new Set(sentEv.map((e) => e.enrollmentId));
  const unique = (s: Set<string>) => [...s].filter((id) => contactedEmail.has(id)).length;
  const opens = unique(people("open")), clicks = unique(people("click")), emailReplies = unique(people("reply"));
  const unsub = people("unsubscribe").size;
  const deals = db.deals.filter((d) => inRange(d.createdAt) && campaignOk(d.campaignId) && d.stage !== "lost");
  const email = {
    sent: sentEv.length, first, followUps: sentEv.length - first, delivered: Math.max(0, sentEv.length - bounced), bounced,
    contacted: contactedEmail.size, opens, clicks, replies: emailReplies,
    openRate: pct(opens, contactedEmail.size), clickRate: pct(clicks, contactedEmail.size), replyRate: pct(emailReplies, contactedEmail.size),
    unsubscribed: unsub, unsubscribedRate: pct(unsub, contactedEmail.size),
    deals: { count: deals.length, value: deals.reduce((n, d) => n + (Number(d.value) || 0), 0) },
  };

  // ── LinkedIn ──
  const taskOk = (t: { campaignId: string; accountId?: string }) => campaignOk(t.campaignId) && (!liAccountId || t.accountId === liAccountId);
  const done = db.tasks.filter((t) => t.doneAt && inRange(t.doneAt) && taskOk(t));
  const doneBy = (a: LinkedinAction) => done.filter((t) => t.action === a);
  const requests = doneBy("connect");
  const failed = db.tasks.filter((t) => t.action === "connect" && t.skippedAt && inRange(t.skippedAt) && taskOk(t)).length;
  const liEnrollments = new Set(done.map((t) => t.enrollmentId));
  const accepted = new Set(events.filter((e) => e.kind === "connected" && (!liAccountId || done.some((t) => t.enrollmentId === e.enrollmentId))).map((e) => e.enrollmentId));
  const repliedAll = new Set(db.events.filter((e) => e.kind === "reply" && campaignOk(e.campaignId)).map((e) => e.enrollmentId)); // a reply may come after the range's contact
  const messaged = new Set(doneBy("message").map((t) => t.enrollmentId));
  const requested = new Set(requests.map((t) => t.enrollmentId));
  const liRepliers = [...liEnrollments].filter((id) => repliedAll.has(id));
  const linkedin = {
    contacted: liEnrollments.size, requests: requests.length, accepted: accepted.size, acceptedRate: pct(accepted.size, requested.size), failed,
    replies: { total: liRepliers.length, totalRate: pct(liRepliers.length, liEnrollments.size), connection: liRepliers.filter((id) => requested.has(id) && !messaged.has(id)).length, message: liRepliers.filter((id) => messaged.has(id)).length, inmail: 0 },
    messages: doneBy("message").length, messageRecipients: messaged.size, inmail: 0,
    activity: { liked: doneBy("like-post").length, viewed: doneBy("view-profile").length, followed: doneBy("follow").length, endorsed: doneBy("endorse").length },
  };

  // ── General: the people reached by either channel ──
  const emailPeople = contactedEmail;
  const bothIds = [...liEnrollments].filter((id) => emailPeople.has(id));
  const onlyEmail = [...emailPeople].filter((id) => !liEnrollments.has(id));
  const onlyLi = [...liEnrollments].filter((id) => !emailPeople.has(id));
  const group = (ids: string[]) => ({ recipients: ids.length, replies: ids.filter((id) => repliedAll.has(id)).length, rate: pct(ids.filter((id) => repliedAll.has(id)).length, ids.length) });
  const all = new Set([...emailPeople, ...liEnrollments]);
  const replied = [...all].filter((id) => repliedAll.has(id)).length;
  const goalOf = (id: string) => enrollments.get(id)?.goal;
  const hot = [...all].filter((id) => goalOf(id) === "hot").length, warm = [...all].filter((id) => goalOf(id) === "warm").length, cold = [...all].filter((id) => goalOf(id) === "cold").length;
  const rated = hot + warm + cold;
  const perCampaign = db.campaigns.filter((c) => campaignOk(c.id)).map((c) => {
    const ids = new Set<string>([...sentEv.filter((e) => e.campaignId === c.id).map((e) => e.enrollmentId), ...done.filter((t) => t.campaignId === c.id).map((t) => t.enrollmentId)]);
    const rep = [...ids].filter((id) => repliedAll.has(id)).length;
    const good = [...ids].filter((id) => goalOf(id) === "hot").length;
    const channels = [c.steps.some((s) => s.type === "email") ? "Email" : "", c.steps.some((s) => s.type === "linkedin") ? "LinkedIn" : ""].filter(Boolean).join(" + ");
    return { id: c.id, name: c.name, status: c.status, channels, contacted: ids.size, replies: rep, replyRate: pct(rep, ids.size), interested: good };
  }).filter((r) => r.contacted > 0 || !campaignId).sort((a, b) => b.contacted - a.contacted);
  const general = {
    contacted: all.size, replied, totalReplyRate: pct(replied, all.size),
    channels: { both: { recipients: bothIds.length, share: pct(bothIds.length, all.size) }, email: { recipients: onlyEmail.length, share: pct(onlyEmail.length, all.size) }, linkedin: { recipients: onlyLi.length, share: pct(onlyLi.length, all.size) } },
    replyBy: { both: group(bothIds), email: group(onlyEmail), linkedin: group(onlyLi) },
    interest: { interested: hot, maybe: warm, notInterested: cold, rated, interestedRate: pct(hot, rated), maybeRate: pct(warm, rated), notInterestedRate: pct(cold, rated) },
    campaigns: perCampaign,
  };

  // ── The time series ──
  const labels: number[] = [];
  for (let t = bucketStart(from, bucket, tzMin); t <= to && labels.length < 366; t = nextBucket(t, bucket, tzMin)) labels.push(t);
  const idx = new Map(labels.map((l, i) => [l, i]));
  const zero = () => labels.map(() => 0);
  const series: Series = { labels, email: { sent: zero(), opens: zero(), clicks: zero(), replies: zero() }, linkedin: { requests: zero(), accepted: zero(), messages: zero(), replies: zero() }, general: { contacted: zero(), replies: zero() } };
  const at = (t: number) => idx.get(bucketStart(t, bucket, tzMin));
  const bump = (arr: number[], t: number) => { const i = at(t); if (i !== undefined) arr[i]++; };
  for (const e of events) {
    if (e.kind === "sent" && emailEv(e)) { bump(series.email.sent, e.at); bump(series.general.contacted, e.at); }
    else if (e.kind === "open" && emailEv(e)) bump(series.email.opens, e.at);
    else if (e.kind === "click" && emailEv(e)) bump(series.email.clicks, e.at);
    else if (e.kind === "reply") { if (emailEv(e)) bump(series.email.replies, e.at); bump(series.general.replies, e.at); bump(series.linkedin.replies, e.at); }
    else if (e.kind === "connected") bump(series.linkedin.accepted, e.at);
  }
  for (const t of done) { if (t.action === "connect") bump(series.linkedin.requests, t.doneAt!); if (t.action === "message") bump(series.linkedin.messages, t.doneAt!); if (t.action === "connect") bump(series.general.contacted, t.doneAt!); }

  return {
    ok: true as const, range: { from, to }, bucket, tzMin,
    campaigns: db.campaigns.map((c) => ({ id: c.id, name: c.name })),
    senders: db.senders.map((s) => ({ id: s.id, label: s.label || s.fromEmail })),
    liAccounts: db.liAccounts.map((a) => ({ id: a.id, name: a.name })),
    email, linkedin, general, series,
  };
}

// ── Export prospect list ─────────────────────────────────────────────────────

// A cell that starts like a formula would run in a spreadsheet, so it is made plain text. A phone number written with a leading + is not a formula, so it stays as it is.
const csvCell = (v: string | number): string => { const t = String(v); const risky = /^[=+\-@\t\r]/.test(t) && !/^\+[\d\s().-]+$/.test(t); return `"${(risky ? `'${t}` : t).replace(/"/g, '""')}"`; };
const yes = (b: boolean) => (b ? "Yes" : "No");
export const EXPORT_MAX_ROWS = 20_000;

/** One row per recipient (a prospect in a campaign) reached in the report's date range, with the columns the owner chose. The recipient's name, email and
 *  LinkedIn link are always included. `tab` says which channel's recipients: email, LinkedIn, or either. */
export function exportRecipients(db: Db, p: ReportParams & { tab?: unknown; columns?: unknown }, origin: string, now = Date.now()): { ok: true; csv: string; rows: number } | { ok: false; status: number; error: string } {
  const to = Math.max(1, num(p.to, now));
  const from = Math.min(to, Math.max(0, num(p.from, to - 30 * DAY)));
  const tab = p.tab === "email" || p.tab === "linkedin" ? p.tab : "general";
  const campaignId = typeof p.campaignId === "string" ? p.campaignId : "";
  const senderId = typeof p.senderId === "string" ? p.senderId : "";
  const liAccountId = typeof p.liAccountId === "string" ? p.liAccountId : "";
  const chosen = new Set([...LOCKED_KEYS, ...(Array.isArray(p.columns) ? (p.columns as unknown[]).filter((k): k is string => typeof k === "string" && ALL_COLUMN_KEYS.includes(k)) : [])]);
  const inRange = (t: number) => t >= from && t <= to;
  const campaignOk = (id: string) => !campaignId || id === campaignId;

  const enrollments = new Map(db.enrollments.map((e) => [e.id, e]));
  const events = db.events.filter((e) => inRange(e.at) && campaignOk(e.campaignId));
  const emailEv = (e: OutEvent) => !senderId || enrollments.get(e.enrollmentId)?.senderId === senderId;
  const done = db.tasks.filter((t) => t.doneAt && inRange(t.doneAt) && campaignOk(t.campaignId) && (!liAccountId || t.accountId === liAccountId));
  const byEn = <T extends { enrollmentId: string }>(list: T[]) => { const m = new Map<string, T[]>(); for (const x of list) m.set(x.enrollmentId, [...(m.get(x.enrollmentId) ?? []), x]); return m; };
  const evBy = byEn(events), taskBy = byEn(done);
  const everReplied = new Set(db.events.filter((e) => e.kind === "reply" && campaignOk(e.campaignId)).map((e) => e.enrollmentId));

  const emailIds = new Set(events.filter((e) => e.kind === "sent" && emailEv(e)).map((e) => e.enrollmentId));
  const liIds = new Set(done.map((t) => t.enrollmentId));
  const ids = tab === "email" ? emailIds : tab === "linkedin" ? liIds : new Set([...emailIds, ...liIds]);
  const prospects = new Map(db.prospects.map((x) => [x.id, x]));
  const campaigns = new Map(db.campaigns.map((c) => [c.id, c]));
  if (ids.size > EXPORT_MAX_ROWS) return { ok: false, status: 413, error: `That is ${ids.size.toLocaleString()} recipients. Narrow the dates or the campaign to export at most ${EXPORT_MAX_ROWS.toLocaleString()} at a time.` };

  const label = new Map([...CAMPAIGN_COLUMNS, ...RECIPIENT_COLUMNS].map((c) => [c.key, c.label]));
  const order = [...CAMPAIGN_COLUMNS, ...RECIPIENT_COLUMNS].map((c) => c.key).filter((k) => chosen.has(k));
  const lines: string[] = [order.map((k) => csvCell(label.get(k)!)).join(",")];
  const rows = [...ids].map((id) => enrollments.get(id)).filter((e): e is NonNullable<typeof e> => !!e).sort((a, b) => (a.campaignId + a.id < b.campaignId + b.id ? -1 : 1));
  for (const e of rows) {
    const pr = prospects.get(e.prospectId);
    const c = campaigns.get(e.campaignId);
    const ev = evBy.get(e.id) ?? [], tk = taskBy.get(e.id) ?? [];
    const count = (k: string) => ev.filter((x) => x.kind === k && emailEv(x)).length;
    const task = (a: string) => tk.filter((t) => t.action === a).length;
    const sent = count("sent"), bounced = count("bounce");
    const byEmail = emailIds.has(e.id), byLi = liIds.has(e.id);
    const replied = everReplied.has(e.id);
    const requested = task("connect") > 0, messaged = task("message") > 0;
    const place = pr?.location ?? "";
    const values: Record<string, string | number> = {
      campaignName: c?.name ?? "", campaignUrl: c ? `${origin}/outreach?campaign=${encodeURIComponent(c.id)}` : "", contacted: yes(byEmail || byLi), contactedEmail: yes(byEmail), contactedLinkedin: yes(byLi), replied: yes(replied),
      delivered: Math.max(0, sent - bounced), bounced, opens: count("open"), clicks: count("click"), replies: ev.filter((x) => x.kind === "reply").length, unsubscribed: yes(ev.some((x) => x.kind === "unsubscribe")),
      autoReplied: "", repliedLinkedin: yes(replied && byLi && !byEmail), connectionReplies: yes(replied && requested && !messaged), messageReplies: yes(replied && messaged), inmailReplies: "No",
      connectionRequests: task("connect"), messagesSent: task("message"), profileViews: task("view-profile"), likes: task("like-post"), follows: task("follow"), inmails: 0, endorsements: task("endorse"),
      name: pr ? `${pr.firstName} ${pr.lastName}`.trim() : "", email: pr?.email ?? "", linkedin: pr?.linkedin ?? "", phone: pr?.phone ?? "", industry: pr?.industry ?? "", country: place ? place.split(",").pop()!.trim() : "", location: place,
      company: pr?.company ?? "", title: pr?.title ?? "", website: pr?.domain ? `https://${pr.domain}` : "", hqPhone: "", cluvexUrl: pr ? `${origin}/outreach?prospect=${encodeURIComponent(pr.id)}` : "",
      interest: e.goal === "hot" ? "Interested" : e.goal === "warm" ? "Maybe" : e.goal === "cold" ? "Not interested" : "",
    };
    lines.push(order.map((k) => csvCell(values[k] ?? "")).join(","));
  }
  return { ok: true, csv: lines.join("\n"), rows: rows.length };
}
