// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { accessFor, appKeysFor, hrefsFor } from "@/lib/white-label/tools";
import { toolForPath } from "@/lib/admin/access";
import { addNote, createManualLead, createPipeline, deleteLane, deletePipeline, drainInbox, ensureFunnelPipeline, getCrm, markRecordingSent, moveLead, purgeLead, restoreLead, trashLead, updateLane } from "../store";
import { leadsCsv, personalLink, sourceOf } from "../funnel-crm";
import { FUNNEL_PIPELINE_ID, type CrmLead } from "../types";

const STAGES = ["Joined demo", "Recording sent", "Watched 50%", "Watched full demo", "Trial requested", "Approved account"];
const lanes = () => getCrm().lanes.filter((l) => l.pipelineId === FUNNEL_PIPELINE_ID).sort((a, b) => a.sortOrder - b.sortOrder);
const signUp = (id: string, pipelineId: string) => drainInbox([{ id, input: { pipelineId, name: "Test Lead", email: "t@example.com", phone: "9000000000" } }]);

beforeEach(() => window.localStorage.clear());

describe("Funnel & Website CRM", () => {
  it("creates one system pipeline with its six stages, however often it is asked", () => {
    ensureFunnelPipeline();
    ensureFunnelPipeline();
    expect(getCrm().pipelines.filter((p) => p.system === "funnel")).toHaveLength(1);
    expect(lanes().map((l) => l.name)).toEqual(STAGES);
  });

  it("files a sign-up into Joined demo even when nobody has opened the board yet", () => {
    signUp("cap-first", FUNNEL_PIPELINE_ID);
    const lead = getCrm().leads.find((l) => l.pipelineId === FUNNEL_PIPELINE_ID)!;
    expect(lead.laneId).toBe(lanes()[0].id);
    expect(getCrm().pipelines.find((p) => p.id === FUNNEL_PIPELINE_ID)?.system).toBe("funnel");
  });

  it("leaves a lead-magnet lead on its own pipeline", () => {
    const magnet = createPipeline("Magnet");
    signUp("cap-magnet", magnet.id);
    expect(getCrm().leads.filter((l) => l.pipelineId === FUNNEL_PIPELINE_ID)).toHaveLength(0);
  });

  it("keeps the automatic stages and the pipeline itself", () => {
    ensureFunnelPipeline();
    const [joined, sent] = lanes();
    updateLane(joined.id, { name: "Renamed" });
    expect(lanes()[0].name).toBe("Joined demo");
    expect(deleteLane(joined.id).ok).toBe(false);
    expect(deleteLane(sent.id).ok).toBe(true);
    expect(deletePipeline(FUNNEL_PIPELINE_ID).ok).toBe(false);
  });

  it("opens with the same access switch and the same grant as the Lead Magnet CRM", () => {
    expect(toolForPath("/funnel-crm")).toBe("pipeline");
    expect(accessFor(["pipeline-crm"]).pipeline).toBe(true);
    expect(appKeysFor(["pipeline-crm"])).toEqual(["pipeline-crm", "funnel-crm"]);
    expect(hrefsFor(["pipeline-crm"])).toContain("/funnel-crm");
  });
});

describe("trash bin, recording and export", () => {
  it("takes a lead off the board, restores it with its notes, and deletes it for good", () => {
    signUp("evt_0000000000000001", FUNNEL_PIPELINE_ID);
    const lead = getCrm().leads[0];
    addNote(lead.id, "Call back");
    trashLead(lead.id);
    expect(getCrm().leads).toHaveLength(0);
    expect(getCrm().trash).toMatchObject([{ id: lead.id }]);
    restoreLead(lead.id);
    expect(getCrm().trash).toHaveLength(0);
    expect(getCrm().leads[0].trashedAt).toBeUndefined();
    expect(getCrm().notes.filter((n) => n.leadId === lead.id)).toHaveLength(1);
    expect(purgeLead(lead.id)).toBe(""); // only a binned lead can be deleted for good
    trashLead(lead.id);
    purgeLead(lead.id);
    expect([getCrm().leads.length, getCrm().trash.length, getCrm().notes.length]).toEqual([0, 0, 0]);
  });

  it("restores into the first stage when the old one was deleted", () => {
    signUp("cap-restore", FUNNEL_PIPELINE_ID);
    const lead = getCrm().leads[0];
    const [joined, sent] = lanes();
    moveLead({ leadId: lead.id, toLaneId: sent.id });
    trashLead(lead.id);
    expect(deleteLane(sent.id).ok).toBe(true);
    restoreLead(lead.id);
    expect(getCrm().leads[0].laneId).toBe(joined.id);
  });

  it("moves a card to Recording sent, but never backwards", () => {
    signUp("cap-send", FUNNEL_PIPELINE_ID);
    const id = getCrm().leads[0].id;
    expect(markRecordingSent(id)).toBe(true);
    expect(getCrm().leads[0].laneId).toBe(lanes()[1].id);
    moveLead({ leadId: id, toLaneId: lanes()[4].id });
    expect(markRecordingSent(id)).toBe(false);
    expect(getCrm().leads[0].laneId).toBe(lanes()[4].id);
  });

  it("writes form answers into the CSV without letting a name run as a formula", () => {
    const lead = { name: "=HYPERLINK(1)", phone: "+91 90000 00000", email: "a@x.in", createdAt: 0, sourceMeta: null, formSnapshot: [{ question: "City", fieldType: "text", answer: "Pune, MH", order: 1 }] } as unknown as CrmLead;
    const [head, row] = leadsCsv([lead], { stage: () => "Joined demo", funnel: () => "Launch", percent: () => 69, clicked: () => true }).split("\r\n");
    expect(head.endsWith("Watched %,Clicked button,City")).toBe(true);
    expect(row.startsWith("'=HYPERLINK(1),+91 90000 00000,a@x.in,")).toBe(true);
    expect(row.endsWith('69,Yes,"Pune, MH"')).toBe(true);
  });
});

describe("personal recording links", () => {
  it("tags the link, and gives a lead added by hand an id for it", () => {
    expect(personalLink("https://x.in/demo", "evt_1")).toBe("https://x.in/demo?fl=evt_1");
    expect(personalLink("https://x.in/demo?a=1", "evt_1")).toBe("https://x.in/demo?a=1&fl=evt_1");
    expect(personalLink("", "evt_1")).toBe("");
    ensureFunnelPipeline();
    const lead = createManualLead({ pipelineId: FUNNEL_PIPELINE_ID, name: "Meera", phone: "9000000000", email: "", consentSource: "manual", consentGranted: false })!;
    expect(lead.sourceMeta?.eventId).toMatch(/^[a-f0-9]{32}$/);
    expect(sourceOf(lead)).toBe("Added by hand");
  });
});
