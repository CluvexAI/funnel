// The Sales Pipeline fills itself: an audit report files one lead in New Leads, sending the report moves it to Report Sent, a card the
// reseller moved is never pulled back, and the same business is never added twice.

import { describe, expect, it } from "vitest";
import type { AuditLeadEvent, LeadStageEvent, LeadWonEvent } from "@/lib/crm/events";
import {
  backfillSalesLeads, createManualLead, fileLeadWon, patchLeadFacts, createPipeline, deleteLane, drainInbox, ensureSalesPipeline, fileAuditLead, fileLeadStage, getCrm, isLockedSalesLane, moveLead, updateLane,
} from "../store";

let n = 0;
const uniq = () => `${Date.now().toString(36)}${++n}`;

const audit = (over: Partial<AuditLeadEvent["business"]> = {}, ev: Partial<AuditLeadEvent> = {}): AuditLeadEvent => {
  const id = uniq();
  return {
    kind: "audit_lead", system: "sales", auditId: `aud_${id}`, leadId: "", score: 58, sentAt: null,
    business: { name: `Cafe ${id}`, phone: "", email: "", website: "", city: "Pune", category: "Cafe", placeId: `place_${id}`, mapsUrl: `https://maps.google.com/?cid=${id}`, rating: 4.2, reviews: 31, ...over },
    ...ev,
  };
};
const stage = (auditId: string, to = "Report Sent", onlyFrom = ["New Leads"]): LeadStageEvent => ({ kind: "lead_stage", system: "sales", auditId, toStage: to, onlyFrom });
const laneName = (leadId: string) => { const db = getCrm(); return db.lanes.find((l) => l.id === db.leads.find((x) => x.id === leadId)!.laneId)!.name; };
const inSales = () => { const db = getCrm(); const p = db.pipelines.find((x) => x.system === "sales")!; return db.leads.filter((l) => l.pipelineId === p.id); };

describe("the Sales Pipeline", () => {
  it("is created once from the Audit outreach preset, with a hint under each stage", () => {
    const a = ensureSalesPipeline();
    const b = ensureSalesPipeline();
    expect(b.id).toBe(a.id);
    expect(getCrm().pipelines.filter((p) => p.system === "sales")).toHaveLength(1);
    const lanes = getCrm().lanes.filter((l) => l.pipelineId === a.id).sort((x, y) => x.sortOrder - y.sortOrder);
    expect(lanes.map((l) => l.name)).toEqual(["New Leads", "Report Sent", "Meeting Booked", "Not Interested", "Won", "Lost"]);
    expect(lanes[0].hint).toBe("Fresh leads land here when you generate an audit report.");
    expect(lanes[2]).toMatchObject({ stageKind: "scheduled", requireDatetime: true });
    expect(lanes[3]).toMatchObject({ stageKind: "parked", requireReason: true });
    expect(lanes[4]).toMatchObject({ stageKind: "won", requireAmount: true });
  });

  it("leaves a reseller's own pipelines alone", () => {
    const mine = createPipeline("My pipeline", "standard");
    ensureSalesPipeline();
    expect(getCrm().pipelines.find((p) => p.id === mine.id)!.system).toBeUndefined();
  });

  it("keeps its first two stages: they cannot be deleted or renamed, but a reseller can still add stages", () => {
    const sales = ensureSalesPipeline();
    const lanes = getCrm().lanes.filter((l) => l.pipelineId === sales.id);
    const newLeads = lanes.find((l) => l.name === "New Leads")!;
    const sent = lanes.find((l) => l.name === "Report Sent")!;
    const meeting = lanes.find((l) => l.name === "Meeting Booked")!;
    expect(isLockedSalesLane(newLeads)).toBe(true);
    expect(deleteLane(newLeads.id).ok).toBe(false);
    expect(deleteLane(sent.id).ok).toBe(false);
    updateLane(newLeads.id, { name: "Fresh", color: "#123456" });
    const after = getCrm().lanes.find((l) => l.id === newLeads.id)!;
    expect(after.name).toBe("New Leads"); // the rename is ignored
    expect(after.color).toBe("#123456"); // other edits still apply
    expect(isLockedSalesLane(meeting)).toBe(false);
    updateLane(meeting.id, { name: "Call booked" });
    expect(getCrm().lanes.find((l) => l.id === meeting.id)!.name).toBe("Call booked");
    updateLane(meeting.id, { name: "Meeting Booked" });
  });
});

describe("audit_lead", () => {
  it("creates one lead in New Leads with the business facts, and never marks consent as granted", () => {
    const ev = audit({ phone: "+91 98765 43210", email: "owner@cafe.in", website: "https://www.cafe-one.in" });
    const r = fileAuditLead(ev)!;
    expect(r.created).toBe(true);
    const l = r.lead;
    expect(laneName(l.id)).toBe("New Leads");
    expect(l).toMatchObject({ name: ev.business.name, phone: "+91 98765 43210", email: "owner@cafe.in", origin: "lead_finder", placeId: ev.business.placeId, auditId: ev.auditId, auditScore: 58, city: "Pune", category: "Cafe" });
    expect(l.sourceMeta?.url).toBe(ev.business.mapsUrl);
    expect(l.flags).toContain("consent_needed");
    expect(getCrm().consentRecords.filter((c) => c.leadId === l.id)).toHaveLength(0);
    expect(getCrm().stageHistory.find((h) => h.leadId === l.id)!.note).toBe("Audit report generated");
  });

  it("still creates a lead for a business with no phone or email, and marks an AI Audit origin when there is no place id", () => {
    const ev = audit({ placeId: "", mapsUrl: "" });
    const l = fileAuditLead(ev)!.lead;
    expect(l.phone).toBe("");
    expect(l.email).toBe("");
    expect(l.origin).toBe("ai_audit");
  });

  it("does not duplicate: the same event twice, or a deep audit of the same business", () => {
    const ev = audit({ phone: "+91 90000 11111" });
    const before = inSales().length;
    const first = fileAuditLead(ev)!;
    const again = fileAuditLead(ev)!;
    const deep = fileAuditLead({ ...ev, auditId: `${ev.auditId}_deep`, score: 71 })!; // same place, a new (deep) audit
    expect(again.created).toBe(false);
    expect(deep.created).toBe(false);
    expect(inSales().length).toBe(before + 1);
    expect(deep.lead.id).toBe(first.lead.id);
    expect(deep.lead.auditId).toBe(`${ev.auditId}_deep`);
    expect(deep.lead.auditScore).toBe(71);
  });

  it("recognises the same business by phone, or by website host, when there is no place id", () => {
    const a = fileAuditLead(audit({ placeId: "", phone: "098765 43210" }))!;
    const byPhone = fileAuditLead(audit({ placeId: "", phone: "+91 98765 43210", name: "Different name" }))!;
    expect(byPhone.lead.id).toBe(a.lead.id);
    const w = fileAuditLead(audit({ placeId: "", website: "https://www.hostcafe.in/menu" }))!;
    const byHost = fileAuditLead(audit({ placeId: "", website: "hostcafe.in" }))!;
    expect(byHost.lead.id).toBe(w.lead.id);
  });

  it("never pulls a card back from a stage the reseller moved it to", () => {
    const ev = audit({ phone: "+91 91111 22222" });
    const lead = fileAuditLead(ev)!.lead;
    const sales = ensureSalesPipeline();
    const meeting = getCrm().lanes.find((l) => l.pipelineId === sales.id && l.name === "Meeting Booked")!;
    expect(moveLead({ leadId: lead.id, toLaneId: meeting.id, dueAt: Date.now() + 86_400_000 }).ok).toBe(true);
    fileAuditLead({ ...ev, auditId: `${ev.auditId}_b` }); // another report for the same business
    expect(laneName(lead.id)).toBe("Meeting Booked");
  });

  it("keeps Pipeline CRM separate: a CRM lead with the same phone is left alone and the audit still gets its own Sales Pipeline lead", () => {
    const mine = createPipeline("Lead Magnet Leads", "standard");
    const own = createManualLead({ pipelineId: mine.id, name: "Own Lead", email: "", phone: "+91 92222 33333", consentSource: "manual", consentGranted: false })!;
    const before = inSales().length;
    const r = fileAuditLead(audit({ placeId: "", phone: "+91 92222 33333", name: "Own Lead" }))!;
    expect(r.created).toBe(true);
    expect(r.lead.id).not.toBe(own.id);
    expect(inSales().length).toBe(before + 1);
    const crm = getCrm().leads.find((l) => l.id === own.id)!;
    expect(crm.pipelineId).toBe(mine.id);
    expect(crm.auditId).toBeUndefined();
  });

  it("files a lead whose report was already sent straight into Report Sent", () => {
    const l = fileAuditLead(audit({}, { sentAt: Date.now() - 1000 }))!.lead;
    expect(laneName(l.id)).toBe("Report Sent");
  });
});

describe("lead_stage", () => {
  it("moves New Leads → Report Sent, and only from New Leads", () => {
    const ev = audit();
    const lead = fileAuditLead(ev)!.lead;
    expect(fileLeadStage(stage(ev.auditId))).toBe("moved");
    expect(laneName(lead.id)).toBe("Report Sent");
    expect(getCrm().stageHistory.filter((h) => h.leadId === lead.id).at(-1)).toMatchObject({ movedByType: "automation", note: "Report sent" });

    // a lead already further along is left where it is
    const ev2 = audit();
    const l2 = fileAuditLead(ev2)!.lead;
    const sales = ensureSalesPipeline();
    const meeting = getCrm().lanes.find((l) => l.pipelineId === sales.id && l.name === "Meeting Booked")!;
    moveLead({ leadId: l2.id, toLaneId: meeting.id, dueAt: Date.now() + 86_400_000 });
    expect(fileLeadStage(stage(ev2.auditId))).toBe("skipped");
    expect(laneName(l2.id)).toBe("Meeting Booked");
  });

  it("does not touch a lead that is not in the Sales Pipeline", () => {
    const mine = createPipeline("Other", "sales_temperature");
    const own = createManualLead({ pipelineId: mine.id, name: "Elsewhere", email: "", phone: "+91 93333 44444", consentSource: "manual", consentGranted: false })!;
    patchLeadFacts(own.id, { auditId: "aud_crm_only" });
    expect(fileLeadStage(stage("aud_crm_only", "Cold", ["New"]))).toBe("missing"); // only Sales Pipeline leads are looked at
    expect(laneName(own.id)).toBe("New");
  });

  it("reports a missing lead, and an unknown target stage is skipped", () => {
    expect(fileLeadStage(stage("aud_nobody"))).toBe("missing");
    const ev = audit();
    fileAuditLead(ev);
    expect(fileLeadStage(stage(ev.auditId, "No Such Stage"))).toBe("skipped");
  });
});

describe("draining the inbox", () => {
  it("files an audit lead before a move for the same audit, whatever the order", () => {
    const ev = audit();
    drainInbox([{ id: `m_${uniq()}`, input: {} as never, event: stage(ev.auditId) }, { id: `a_${uniq()}`, input: {} as never, event: ev }]);
    const l = getCrm().leads.find((x) => x.auditId === ev.auditId)!;
    expect(l).toBeTruthy();
    expect(laneName(l.id)).toBe("Report Sent");
  });

  it("retries a move whose lead is missing once, then drops it without an error", () => {
    const ev = audit();
    const moveItem = { id: `late_${uniq()}`, input: {} as never, event: stage(ev.auditId) };
    drainInbox([moveItem]); // first try: the lead is not here yet
    drainInbox([{ id: `a_${uniq()}`, input: {} as never, event: ev }]); // the lead arrives
    drainInbox([moveItem]); // second try: it is found
    expect(laneName(getCrm().leads.find((x) => x.auditId === ev.auditId)!.id)).toBe("Report Sent");

    const ghost = { id: `ghost_${uniq()}`, input: {} as never, event: stage("aud_ghost") };
    expect(() => { drainInbox([ghost]); drainInbox([ghost]); drainInbox([ghost]); }).not.toThrow();
  });

  it("still files an ordinary public-form capture", () => {
    const sales = ensureSalesPipeline();
    const name = `Form Lead ${uniq()}`;
    drainInbox([{ id: `cap_${uniq()}`, input: { pipelineId: sales.id, name, email: "f@x.in", phone: "", formSnapshot: [], consent: { consented: true, channels: ["email"] } } as never }]);
    expect(getCrm().leads.some((l) => l.name === name)).toBe(true);
  });
});

describe("the one-time backfill", () => {
  const old = (name: string, extra: Record<string, unknown> = {}) => ({ id: `old_${uniq()}`, scores: { overall: 40 }, business: { name, phone: "", website: "", city: "Goa", placeId: `p_${uniq()}` }, ...extra });

  it("files earlier audits (New Leads, or Report Sent when already sent), skips linked ones, and runs once", () => {
    const unsent = old("Backfill A");
    const sent = old("Backfill B", { sentAt: Date.now() - 5000 });
    const own = createManualLead({ pipelineId: ensureSalesPipeline().id, name: "Backfill C", email: "", phone: "+91 94444 55555", consentSource: "manual", consentGranted: false })!;
    const linked = old("Backfill C", { leadId: own.id, business: { name: "Backfill C", phone: "+91 94444 55555" } });
    expect(backfillSalesLeads([unsent, sent, linked] as never)).toBe(2);
    const find = (id: string) => getCrm().leads.find((l) => l.auditId === id)!;
    expect(laneName(find(unsent.id).id)).toBe("New Leads");
    expect(laneName(find(sent.id).id)).toBe("Report Sent");
    expect(find(linked.id).id).toBe(own.id); // attached, not duplicated
    expect(getCrm().salesBackfillAt).toBeTruthy();
    expect(backfillSalesLeads([old("Backfill D")] as never)).toBe(0); // already done for this workspace
  });
});

describe("lead_won: a client portal was created", () => {
  const won = (name: string, over: Partial<LeadWonEvent["business"]> = {}): LeadWonEvent => ({ kind: "lead_won", system: "sales", portalId: `cp_${uniq()}`, business: { name, phone: "", email: "", website: "", city: "", placeId: "", ...over } });
  const lane = (name: string) => { const s = ensureSalesPipeline(); return getCrm().lanes.find((l) => l.pipelineId === s.id && l.name === name)!; };

  it("moves the lead to Won from New Leads or Report Sent, and links the portal", () => {
    const a = audit({ phone: "+91 95555 66666" });
    const lead = fileAuditLead(a)!.lead;
    const ev = won(a.business.name, { phone: "09555566666" });
    expect(fileLeadWon(ev)).toBe("moved");
    expect(laneName(lead.id)).toBe("Won");
    const after = getCrm().leads.find((l) => l.id === lead.id)!;
    expect(after.portalId).toBe(ev.portalId);
    expect(after.wonAt).toBeTruthy();
    expect(getCrm().stageHistory.filter((h) => h.leadId === lead.id).at(-1)).toMatchObject({ movedByType: "automation" });
    expect(getCrm().stageHistory.filter((h) => h.leadId === lead.id).at(-1)!.note).toContain("Client portal created");

    const b = audit();
    const l2 = fileAuditLead(b)!.lead;
    fileLeadStage(stage(b.auditId)); // Report Sent
    expect(laneName(l2.id)).toBe("Report Sent");
    expect(fileLeadWon(won(b.business.name, { placeId: b.business.placeId }))).toBe("moved");
    expect(laneName(l2.id)).toBe("Won");
  });

  it("finds the lead by place id, email, website host, or the exact business name", () => {
    const byEmail = fileAuditLead(audit({ placeId: "", email: "boss@shop.in" }))!.lead;
    expect(fileLeadWon(won("Totally Different", { email: "BOSS@shop.in" }))).toBe("moved");
    expect(laneName(byEmail.id)).toBe("Won");
    const byHost = fileAuditLead(audit({ placeId: "", website: "https://www.hostwon.in" }))!.lead;
    expect(fileLeadWon(won("x", { website: "hostwon.in/about" }))).toBe("moved");
    expect(laneName(byHost.id)).toBe("Won");
    const nm = `Exact Name ${uniq()}`;
    const byName = fileAuditLead(audit({ placeId: "", name: nm }))!.lead;
    expect(fileLeadWon(won(`  ${nm.toUpperCase()} `))).toBe("moved");
    expect(laneName(byName.id)).toBe("Won");
  });

  it("brings back a lead that was marked Not Interested (they became a client after all), but leaves a Won or Lost one alone", () => {
    const ni = fileAuditLead(audit({ phone: "+91 96666 77777" }))!.lead;
    moveLead({ leadId: ni.id, toLaneId: lane("Not Interested").id, reason: "Busy" });
    expect(fileLeadWon(won("n", { phone: "+91 96666 77777" }))).toBe("moved");
    expect(laneName(ni.id)).toBe("Won");
    expect(fileLeadWon(won("n", { phone: "+91 96666 77777" }))).toBe("skipped"); // already Won

    const lost = fileAuditLead(audit({ phone: "+91 97777 88888" }))!.lead;
    moveLead({ leadId: lost.id, toLaneId: lane("Lost").id, reason: "Chose another agency" });
    expect(fileLeadWon(won("l", { phone: "+91 97777 88888" }))).toBe("skipped");
    expect(laneName(lost.id)).toBe("Lost");
  });

  it("does nothing for a business that was never a Sales Pipeline lead, and never touches a Pipeline CRM lead", () => {
    const crm = createPipeline("Lead Magnet Leads", "standard");
    const own = createManualLead({ pipelineId: crm.id, name: "Form Person", email: "form@x.in", phone: "+91 98888 99999", consentSource: "form" as never, consentGranted: false })!;
    expect(fileLeadWon(won("Form Person", { email: "form@x.in", phone: "+91 98888 99999" }))).toBe("missing");
    expect(getCrm().leads.find((l) => l.id === own.id)!.laneId).toBe(own.laneId);
    expect(fileLeadWon(won(`Never A Lead ${uniq()}`))).toBe("missing");
  });

  it("is retried once through the inbox, then dropped without an error", () => {
    const a = audit({ phone: "+91 94000 11111" });
    const item = { id: `won_${uniq()}`, input: {} as never, event: won("late", { phone: "+91 94000 11111" }) };
    drainInbox([item]); // lead not there yet
    drainInbox([{ id: `a_${uniq()}`, input: {} as never, event: a }]);
    drainInbox([item]); // found now
    expect(laneName(getCrm().leads.find((l) => l.auditId === a.auditId)!.id)).toBe("Won");
    const ghost = { id: `gw_${uniq()}`, input: {} as never, event: won(`Ghost ${uniq()}`) };
    expect(() => { drainInbox([ghost]); drainInbox([ghost]); drainInbox([ghost]); }).not.toThrow();
  });
});
