// Cluvex AI Assistant: the real search, audit store, pipeline copy and credits behind the tools (see tools.ts). Server only.

import { listAudits, sanitizeBusiness, startAudit } from "@/lib/ai-audit/store";
import type { Audit } from "@/lib/ai-audit/store";
import { creditsFor, metered } from "@/lib/credits/meter";
import { appendInternal, readCrm } from "@/lib/crm/store";
import { searchBusinesses } from "@/lib/lead-finder/search";
import { buildFunnel } from "@/lib/websites/funnels/build";
import { indiaDay } from "./limits";
import { actionsRanOn } from "./store";
import type { AuditView, ToolDeps } from "./tools";

const view = (a: Audit): AuditView => ({ id: a.id, createdAt: a.createdAt, name: a.business.name, status: a.status ?? "ready", percent: a.percent ?? (a.status === "ready" || !a.status ? 100 : 0), score: a.scores?.overall ?? null, slug: a.slug ?? "" });

export function realDeps(ws: string | null, userName: string, now = Date.now()): ToolDeps {
  return {
    now,
    prices: () => { const c = creditsFor(ws, "lead-finder"); return { find: c.price, quick: c.auditPrice, deep: c.deepPrice }; },
    business: (raw) => { const r = sanitizeBusiness(raw); return r as unknown as Record<string, unknown>; },
    search: async (i) => searchBusinesses(i),
    startAudit: (biz, depth) => {
      const audit = startAudit(biz as never, null, userName || "Your consultant", now, depth);
      // The Sales Pipeline fills itself, as it does when an audit is started from the AI Audit page.
      try {
        const b = audit.business;
        appendInternal(ws, { kind: "audit_lead", system: "sales", auditId: audit.id, leadId: "", score: audit.scores?.overall ?? null, business: { name: b.name, phone: b.phone ?? "", email: b.email ?? "", website: b.website, city: b.city ?? "", category: b.category ?? "", placeId: b.placeId ?? "", mapsUrl: b.mapsUrl ?? "", rating: b.rating ?? null, reviews: b.reviews ?? null } }, now);
      } catch { /* a lead that could not be queued never fails the audit */ }
      return view(audit);
    },
    audits: () => listAudits().map(view),
    crm: () => readCrm(ws).doc,
    actionsRanToday: () => actionsRanOn(indiaDay(now)),
    buildFunnel: (spec) => buildFunnel(spec, now),
    charge: async (tool, units, run) => {
      const out = await metered(ws, tool, run, { now, units });
      return out.ok ? { ok: true, value: out.value } : { ok: false, error: out.error };
    },
  };
}
