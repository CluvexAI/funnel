// The AI Audit routes feed the Sales Pipeline: a lead event only after a successful, charged audit; "report sent" only after the audit
// was really marked sent. (A route handler cannot run outside a request, so the order is checked on the source.)

import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { sanitizeBusiness } from "../store";

const root = path.resolve(__dirname, "../../..");
const src = (p: string) => readFileSync(path.join(root, p), "utf8");

describe("POST /api/ai-audit", () => {
  const s = src("app/api/ai-audit/route.ts");
  it("appends the lead event only after the audit succeeded (after metered), never on a failed or refunded one", () => {
    const failedReturn = s.indexOf("if (!out.ok) return failure(");
    const append = s.indexOf("appendInternal(");
    expect(failedReturn).toBeGreaterThan(0);
    expect(append).toBeGreaterThan(failedReturn);
    expect(s.indexOf("metered(")).toBeLessThan(failedReturn);
    expect(s.match(/appendInternal\(/g)).toHaveLength(1); // exactly one event per audit
    expect(s).toContain('kind: "audit_lead"');
    expect(s).toContain("catch { /* the audit is done");  // queuing can never fail the audit
  });
});

describe("PATCH /api/ai-audit/[id]", () => {
  const s = src("app/api/ai-audit/[id]/route.ts");
  it("moves the lead to Report Sent only after the audit was marked sent, and only from New Leads", () => {
    const marked = s.indexOf("markSent(id, phone)");
    const notFound = s.indexOf('if (!audit) return failure({ error: "Audit not found."', marked);
    const append = s.indexOf("appendInternal(");
    expect(marked).toBeGreaterThan(0);
    expect(notFound).toBeGreaterThan(marked);
    expect(append).toBeGreaterThan(notFound);
    expect(s).toContain("toStage: REPORT_SENT");
    expect(s).toContain("onlyFrom: [NEW_LEADS]");
  });
});

describe("the business an audit is about", () => {
  it("keeps the Google place id, the Maps link and a valid email, and drops junk", () => {
    const ok = sanitizeBusiness({ name: "Asha Cafe", website: "", placeId: "ChIJabc", mapsUrl: "https://maps.google.com/?cid=1", email: "owner@cafe.in" });
    expect(ok).toMatchObject({ placeId: "ChIJabc", mapsUrl: "https://maps.google.com/?cid=1", email: "owner@cafe.in" });
    const bad = sanitizeBusiness({ name: "Asha Cafe", website: "", mapsUrl: "javascript:alert(1)", email: "not-an-email" });
    expect(bad).not.toHaveProperty("mapsUrl", expect.anything());
    expect((bad as { mapsUrl?: string }).mapsUrl).toBeUndefined();
    expect((bad as { email?: string }).email).toBeUndefined();
  });
});
