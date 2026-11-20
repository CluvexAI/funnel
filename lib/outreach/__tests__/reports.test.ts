// Reports: the Email, LinkedIn and General numbers, the filters, and the time series, counted from what was recorded. No network.
import { describe, expect, it } from "vitest";
import { buildReport, bucketStart } from "../reports";
import { emptyDb, type Db } from "../engine";

const D = 86_400_000;
const T0 = Date.UTC(2026, 10, 10, 6, 0); // Tuesday 10 Nov 2026, 06:00 UTC
const NOW = Date.UTC(2026, 10, 20, 12, 0);
let n = 0;
const id = (p: string) => `${p}${++n}`;

function world(): Db {
  const db = emptyDb();
  db.campaigns.push(
    { id: "c1", name: "Email + LinkedIn", status: "running", listIds: [], senderIds: ["s1", "s2"], liAccountIds: ["a1", "a2"], steps: [{ id: "x", type: "email" }, { id: "y", type: "linkedin", action: "connect" }], rules: {}, createdAt: 0 } as never,
    { id: "c2", name: "Email only", status: "running", listIds: [], senderIds: ["s1"], steps: [{ id: "z", type: "email" }], rules: {}, createdAt: 0 } as never,
  );
  db.senders.push({ id: "s1", label: "One", fromEmail: "one@x.test" } as never, { id: "s2", label: "Two", fromEmail: "two@x.test" } as never);
  db.liAccounts.push({ id: "a1", name: "Sam" } as never, { id: "a2", name: "Alex" } as never);
  const enroll = (eid: string, campaignId: string, senderId: string, goal?: string) => db.enrollments.push({ id: eid, campaignId, prospectId: eid, stepId: "x", status: "active", nextRunAt: 0, threadId: eid, events: [], senderId, goal, enrolledAt: 0 } as never);
  enroll("e1", "c1", "s1", "hot"); enroll("e2", "c1", "s1", "warm"); enroll("e3", "c1", "s2", "cold"); enroll("e4", "c2", "s1"); enroll("e5", "c1", "s2");
  const ev = (enrollmentId: string, campaignId: string, kind: string, at: number, detail?: string) => db.events.push({ id: id("ev"), enrollmentId, campaignId, kind, at, detail } as never);
  // Email: e1 first + follow-up, opened, clicked, replied; e2 first, opened; e3 first (bounced); e4 (other campaign) first, unsubscribed
  ev("e1", "c1", "sent", T0, "first:A:x"); ev("e1", "c1", "sent", T0 + 2 * D, "follow:A:x"); ev("e1", "c1", "open", T0 + 1000); ev("e1", "c1", "click", T0 + 2000); ev("e1", "c1", "reply", T0 + 3 * D);
  ev("e2", "c1", "sent", T0, "first:A:x"); ev("e2", "c1", "open", T0 + 5000);
  ev("e3", "c1", "sent", T0 + D, "first:A:x"); ev("e3", "c1", "bounce", T0 + D + 1000);
  ev("e4", "c2", "sent", T0 + D, "first:A:x"); ev("e4", "c2", "unsubscribe", T0 + 2 * D);
  // LinkedIn: e1 requested then messaged; e2 requested (accepted); e5 requested (failed to send another); e3 liked + viewed
  const task = (enrollmentId: string, campaignId: string, action: string, accountId: string, over: Record<string, unknown>) => db.tasks.push({ id: id("t"), enrollmentId, campaignId, prospectId: enrollmentId, action, note: "", accountId, dueAt: 0, ...over } as never);
  task("e1", "c1", "connect", "a1", { doneAt: T0 + 100, outcome: "sent" }); task("e1", "c1", "message", "a1", { doneAt: T0 + D });
  task("e2", "c1", "connect", "a1", { doneAt: T0 + 200, outcome: "sent" }); ev("e2", "c1", "connected", T0 + D);
  task("e5", "c1", "connect", "a2", { doneAt: T0 + 300, outcome: "sent" }); task("e5", "c1", "connect", "a2", { skippedAt: T0 + 400 });
  task("e3", "c1", "like-post", "a2", { doneAt: T0 + 500 }); task("e3", "c1", "view-profile", "a2", { doneAt: T0 + 600 }); task("e3", "c1", "follow", "a2", { doneAt: T0 + 700 });
  ev("e2", "c1", "reply", T0 + 4 * D);
  db.deals.push({ id: "d1", title: "A", prospectId: "e1", campaignId: "c1", stage: "won", value: 500, note: "", source: "auto", createdAt: T0 + D, updatedAt: T0 } as never, { id: "d2", title: "B", prospectId: "e2", campaignId: "c1", stage: "lost", value: 900, note: "", source: "auto", createdAt: T0 + D, updatedAt: T0 } as never, { id: "d3", title: "C", prospectId: "e4", campaignId: "c2", stage: "new", value: 100, note: "", source: "auto", createdAt: T0 + D, updatedAt: T0 } as never);
  return db;
}
const range = { from: T0 - D, to: NOW };

describe("the Email report", () => {
  const r = buildReport(world(), range, NOW);
  it("counts emails, first emails and follow-ups, delivered and bounced", () => {
    expect(r.email).toMatchObject({ sent: 5, first: 4, followUps: 1, bounced: 1, delivered: 4, contacted: 4 });
  });
  it("counts rates by people: open, click and reply among the people contacted, and unsubscribes", () => {
    expect(r.email).toMatchObject({ opens: 2, clicks: 1, replies: 2, openRate: 50, clickRate: 25, replyRate: 50, unsubscribed: 1, unsubscribedRate: 25 });
  });
  it("adds up the value of the deals that are not lost", () => {
    expect(r.email.deals).toEqual({ count: 2, value: 600 });
  });
  it("narrows by campaign and by mailbox, and by dates", () => {
    expect(buildReport(world(), { ...range, campaignId: "c2" }, NOW).email).toMatchObject({ sent: 1, contacted: 1, unsubscribed: 1, deals: { count: 1, value: 100 } });
    expect(buildReport(world(), { ...range, senderId: "s2" }, NOW).email).toMatchObject({ sent: 1, contacted: 1, bounced: 1, delivered: 0 });
    expect(buildReport(world(), { from: T0 + 2 * D, to: NOW }, NOW).email).toMatchObject({ sent: 1, first: 0, followUps: 1 });
    expect(buildReport(world(), { from: NOW + D, to: NOW + 2 * D }, NOW).email).toMatchObject({ sent: 0, openRate: 0, replyRate: 0, contacted: 0 });
  });
});

describe("the LinkedIn report", () => {
  const r = buildReport(world(), range, NOW);
  it("counts the people contacted, the requests, acceptance and failures", () => {
    expect(r.linkedin).toMatchObject({ contacted: 4, requests: 3, accepted: 1, failed: 1, acceptedRate: 33.3 });
  });
  it("splits replies by what the person had received, with InMail not sent", () => {
    expect(r.linkedin.replies).toMatchObject({ total: 2, connection: 1, message: 1, inmail: 0 });
    expect(r.linkedin).toMatchObject({ messages: 1, messageRecipients: 1, inmail: 0 });
  });
  it("counts the account's own activity", () => {
    expect(r.linkedin.activity).toEqual({ liked: 1, viewed: 1, followed: 1, endorsed: 0 });
  });
  it("narrows by LinkedIn account", () => {
    expect(buildReport(world(), { ...range, liAccountId: "a1" }, NOW).linkedin).toMatchObject({ contacted: 2, requests: 2, failed: 0, activity: { liked: 0 } });
    expect(buildReport(world(), { ...range, liAccountId: "a2" }, NOW).linkedin).toMatchObject({ contacted: 2, requests: 1, failed: 1, activity: { liked: 1, viewed: 1, followed: 1 } });
  });
});

describe("the General report", () => {
  const g = buildReport(world(), range, NOW).general;
  it("counts each person once and splits them by channel", () => {
    expect(g.contacted).toBe(5);
    expect(g.channels).toMatchObject({ both: { recipients: 3 }, email: { recipients: 1 }, linkedin: { recipients: 1 } });
    expect(g.channels.both.share + g.channels.email.share + g.channels.linkedin.share).toBeCloseTo(100, 0);
  });
  it("gives the reply rate overall and by channel, and the interest level from each person's goal", () => {
    expect(g).toMatchObject({ replied: 2, totalReplyRate: 40 });
    expect(g.replyBy.both).toMatchObject({ recipients: 3, replies: 2 });
    expect(g.replyBy.email).toMatchObject({ recipients: 1, replies: 0, rate: 0 });
    expect(g.interest).toMatchObject({ interested: 1, maybe: 1, notInterested: 1, rated: 3, interestedRate: 33.3 });
  });
  it("lists how each campaign did", () => {
    expect(g.campaigns.find((c) => c.id === "c1")).toMatchObject({ channels: "Email + LinkedIn", contacted: 4, replies: 2, replyRate: 50, interested: 1 });
    expect(g.campaigns.find((c) => c.id === "c2")).toMatchObject({ channels: "Email", contacted: 1, replies: 0 });
  });
  it("is all zeros, not an error, with no data", () => {
    const e = buildReport(emptyDb(), {}, NOW);
    expect(e).toMatchObject({ ok: true, email: { sent: 0, replyRate: 0 }, linkedin: { contacted: 0, requests: 0 }, general: { contacted: 0, totalReplyRate: 0, interest: { rated: 0 } } });
    expect(e.series.labels.length).toBeGreaterThan(25); // thirty days by default
  });
});

describe("the time series", () => {
  it("buckets by day with a zero for every empty day, in the viewer's time zone", () => {
    const r = buildReport(world(), { from: T0 - D, to: T0 + 5 * D, bucket: "day" }, NOW);
    expect(r.series.labels).toHaveLength(7);
    expect(r.series.email.sent.reduce((a, b) => a + b, 0)).toBe(5);
    expect(r.series.email.sent[1]).toBe(2); // 10 Nov: two first emails
    expect(r.series.email.sent[0]).toBe(0);
    // Late evening UTC is already the next day in India.
    const late = Date.UTC(2026, 10, 10, 20, 0);
    expect(bucketStart(late, "day", 0)).toBe(Date.UTC(2026, 10, 10));
    expect(bucketStart(late, "day", 330)).toBe(Date.UTC(2026, 10, 11) - 330 * 60_000);
  });
  it("buckets by hour, week (Monday first) and month", () => {
    expect(bucketStart(Date.UTC(2026, 10, 12, 15, 40), "hour", 0)).toBe(Date.UTC(2026, 10, 12, 15));
    expect(bucketStart(Date.UTC(2026, 10, 12, 15, 40), "week", 0)).toBe(Date.UTC(2026, 10, 9)); // Thursday 12 Nov: the week began Monday 9 Nov
    expect(bucketStart(Date.UTC(2026, 10, 12, 15, 40), "month", 0)).toBe(Date.UTC(2026, 10, 1));
    const m = buildReport(world(), { from: Date.UTC(2026, 8, 1), to: NOW, bucket: "month" }, NOW);
    expect(m.series.labels).toHaveLength(3);
    expect(m.series.email.sent[2]).toBe(5); // September, October, November: all five are in November
    const w = buildReport(world(), { from: T0 - 8 * D, to: T0 + 6 * D, bucket: "week" }, NOW);
    expect(w.series.linkedin.requests.reduce((a, b) => a + b, 0)).toBe(3);
  });
  it("never builds more than a year of buckets", () => {
    expect(buildReport(emptyDb(), { from: 0, to: NOW, bucket: "hour" }, NOW).series.labels.length).toBeLessThanOrEqual(366);
  });
});
