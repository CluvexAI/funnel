// "Export prospect list": one row per recipient reached in the report's range, with the columns the owner chose. No network.
import { describe, expect, it } from "vitest";
import { exportRecipients } from "../reports";
import { ALL_COLUMN_KEYS, CAMPAIGN_COLUMNS, LOCKED_KEYS, RECIPIENT_COLUMNS } from "../report-columns";
import { emptyDb, type Db } from "../engine";

const D = 86_400_000;
const T0 = Date.UTC(2026, 10, 10, 6, 0);
const NOW = Date.UTC(2026, 10, 20, 12, 0);
const ORIGIN = "https://app.test";
let n = 0;

function world(): Db {
  const db = emptyDb();
  db.campaigns.push({ id: "c1", name: "Founders, India", status: "running", listIds: [], senderIds: ["s1"], steps: [{ id: "x", type: "email" }, { id: "y", type: "linkedin", action: "connect" }], rules: {}, createdAt: 0 } as never);
  const person = (id: string, first: string, over: Record<string, unknown> = {}) => db.prospects.push({ id, listId: "l", firstName: first, lastName: "Rao", email: `${first.toLowerCase()}@acme.test`, emailStatus: "valid", emailNote: "", company: "Acme", domain: "acme.test", title: "Founder", phone: "+919876543210", linkedin: `https://www.linkedin.com/in/${first.toLowerCase()}`, icebreaker: "", tags: [], basis: "consent", source: "manual", addedAt: 0, location: "Pune, Maharashtra, India", industry: "Software", ...over } as never);
  person("p1", "Asha"); person("p2", "Bo", { phone: "=cmd|calc", location: undefined }); person("p3", "Cy");
  const enroll = (eid: string, pid: string, goal?: string) => db.enrollments.push({ id: eid, campaignId: "c1", prospectId: pid, stepId: "x", status: "active", nextRunAt: 0, threadId: eid, events: [], senderId: "s1", goal, enrolledAt: 0 } as never);
  enroll("e1", "p1", "hot"); enroll("e2", "p2"); enroll("e3", "p3");
  const ev = (enrollmentId: string, kind: string, at: number, detail?: string) => db.events.push({ id: `ev${++n}`, enrollmentId, campaignId: "c1", kind, at, detail } as never);
  ev("e1", "sent", T0, "first:A:x"); ev("e1", "sent", T0 + D, "follow:A:x"); ev("e1", "open", T0 + 1000); ev("e1", "open", T0 + 2000); ev("e1", "click", T0 + 3000); ev("e1", "reply", T0 + 2 * D);
  ev("e2", "sent", T0, "first:A:x"); ev("e2", "bounce", T0 + 1000);
  const task = (enrollmentId: string, action: string, over: Record<string, unknown> = {}) => db.tasks.push({ id: `t${++n}`, enrollmentId, campaignId: "c1", prospectId: enrollmentId, action, note: "", accountId: "a1", dueAt: 0, doneAt: T0 + 500, ...over } as never);
  task("e1", "connect"); task("e1", "message"); task("e3", "connect"); task("e3", "view-profile"); task("e3", "like-post");
  ev("e3", "reply", T0 + 3 * D);
  return db;
}
const parse = (csv: string) => csv.split("\n").map((l) => (l.match(/"((?:[^"]|"")*)"/g) ?? []).map((c) => c.slice(1, -1).replace(/""/g, '"')));
const range = { from: T0 - D, to: NOW };

describe("the columns", () => {
  it("are the ones in the dialog: Campaign metrics and Recipient's info, with name, email and LinkedIn URL always included", () => {
    expect(CAMPAIGN_COLUMNS).toHaveLength(24);
    expect(RECIPIENT_COLUMNS.map((c) => c.label)).toEqual(["Prospect name", "Email Address", "LinkedIn URL", "Phone", "Industry", "Country", "Location", "Company", "Job position", "Website", "Company HQ phone", "Cluvex URL", "Interest level"]);
    expect(LOCKED_KEYS).toEqual(["name", "email", "linkedin"]);
    expect(new Set(ALL_COLUMN_KEYS).size).toBe(ALL_COLUMN_KEYS.length);
  });
});

describe("the export", () => {
  it("has a row for each recipient reached by email, and always the name, email and LinkedIn link, in the dialog's order", () => {
    const r = exportRecipients(world(), { ...range, tab: "email", columns: ["replied", "campaignName"] }, ORIGIN, NOW);
    expect(r).toMatchObject({ ok: true, rows: 2 });
    if (!r.ok) return;
    const t = parse(r.csv);
    expect(t[0]).toEqual(["Campaign name", "Replied", "Prospect name", "Email Address", "LinkedIn URL"]);
    expect(t.slice(1)).toEqual([["Founders, India", "Yes", "Asha Rao", "asha@acme.test", "https://www.linkedin.com/in/asha"], ["Founders, India", "No", "Bo Rao", "bo@acme.test", "https://www.linkedin.com/in/bo"]]);
  });

  it("counts each recipient's email results: delivered, bounced, opens, clicks, replies", () => {
    const r = exportRecipients(world(), { ...range, tab: "email", columns: ["delivered", "bounced", "opens", "clicks", "replies", "contactedEmail", "contactedLinkedin", "contacted", "unsubscribed"] }, ORIGIN, NOW);
    if (!r.ok) throw new Error(r.error);
    const [head, asha, bo] = parse(r.csv);
    const col = (row: string[], name: string) => row[head.indexOf(name)];
    expect(["Delivered", "Bounced", "Opens", "Clicks", "Replies"].map((k) => col(asha, k))).toEqual(["2", "0", "2", "1", "1"]);
    expect(["Delivered", "Bounced", "Opens", "Clicks", "Replies"].map((k) => col(bo, k))).toEqual(["0", "1", "0", "0", "0"]);
    expect([col(asha, "Contacted by email"), col(asha, "Contacted by LinkedIn"), col(asha, "Contacted"), col(asha, "Unsubscribed")]).toEqual(["Yes", "Yes", "Yes", "No"]);
  });

  it("counts each recipient's LinkedIn results, and splits who replied after what", () => {
    const r = exportRecipients(world(), { ...range, tab: "linkedin", columns: ["connectionRequests", "messagesSent", "profileViews", "likes", "follows", "inmails", "connectionReplies", "messageReplies", "repliedLinkedin", "inmailReplies", "autoReplied"] }, ORIGIN, NOW);
    if (!r.ok) throw new Error(r.error);
    expect(r.rows).toBe(2); // Asha and Cy were reached on LinkedIn
    const [head, asha, cy] = parse(r.csv);
    const col = (row: string[], name: string) => row[head.indexOf(name)];
    expect(["Connection requests", "Messages sent", "Profile views", "Likes", "Follows", "InMails"].map((k) => col(asha, k))).toEqual(["1", "1", "0", "0", "0", "0"]);
    expect(["Connection requests", "Profile views", "Likes"].map((k) => col(cy, k))).toEqual(["1", "1", "1"]);
    expect(col(asha, "Message replies")).toBe("Yes"); // replied after a message
    expect(col(cy, "Connection request replies")).toBe("Yes"); // replied after a request only
    expect(col(cy, "Replied via LinkedIn")).toBe("Yes"); // reached only on LinkedIn
    expect(col(asha, "Replied via LinkedIn")).toBe("No"); // reached on both
    expect(col(asha, "InMail replies")).toBe("No");
    expect(col(asha, "Auto-replied")).toBe(""); // not tracked
  });

  it("describes the recipient: phone, place, company, job, website, interest, and links back to Cluvex; the General tab has either channel", () => {
    const r = exportRecipients(world(), { ...range, tab: "general", columns: RECIPIENT_COLUMNS.map((c) => c.key).concat(["campaignUrl"]) }, ORIGIN, NOW);
    if (!r.ok) throw new Error(r.error);
    expect(r.rows).toBe(3);
    const [head, asha, bo] = parse(r.csv);
    const col = (row: string[], name: string) => row[head.indexOf(name)];
    expect(col(asha, "Phone")).toBe("+919876543210");
    expect([col(asha, "Industry"), col(asha, "Country"), col(asha, "Location"), col(asha, "Company"), col(asha, "Job position"), col(asha, "Website")]).toEqual(["Software", "India", "Pune, Maharashtra, India", "Acme", "Founder", "https://acme.test"]);
    expect(col(asha, "Interest level")).toBe("Interested");
    expect(col(asha, "Cluvex URL")).toBe(`${ORIGIN}/outreach?prospect=p1`);
    expect(col(asha, "Campaign URL")).toBe(`${ORIGIN}/outreach?campaign=c1`);
    expect(col(bo, "Interest level")).toBe("");
    expect(col(bo, "Company HQ phone")).toBe("");
  });

  it("makes a cell that starts like a formula plain text, and quotes a comma", () => {
    const r = exportRecipients(world(), { ...range, tab: "email", columns: ["phone", "campaignName"] }, ORIGIN, NOW);
    if (!r.ok) throw new Error(r.error);
    expect(r.csv).toContain(`"'=cmd|calc"`);
    expect(r.csv).toContain(`"Founders, India"`);
  });

  it("narrows by campaign, by dates and by LinkedIn account, and gives just the header and no rows when nobody was reached", () => {
    expect(exportRecipients(world(), { ...range, tab: "linkedin", liAccountId: "a9", columns: [] }, ORIGIN, NOW)).toMatchObject({ ok: true, rows: 0 });
    expect(exportRecipients(world(), { ...range, tab: "email", campaignId: "none" }, ORIGIN, NOW)).toMatchObject({ ok: true, rows: 0 });
    expect(exportRecipients(world(), { from: NOW + D, to: NOW + 2 * D, tab: "general" }, ORIGIN, NOW)).toMatchObject({ ok: true, rows: 0 });
    const empty = exportRecipients(world(), { ...range, tab: "email", campaignId: "none", columns: ["replied"] }, ORIGIN, NOW);
    expect(empty.ok && empty.csv).toBe('"Replied","Prospect name","Email Address","LinkedIn URL"');
  });

  it("ignores a column it does not know", () => {
    const r = exportRecipients(world(), { ...range, tab: "email", columns: ["replied", "password", 5, "__proto__"] }, ORIGIN, NOW);
    expect(r.ok && parse(r.csv)[0]).toEqual(["Replied", "Prospect name", "Email Address", "LinkedIn URL"]);
  });
});
