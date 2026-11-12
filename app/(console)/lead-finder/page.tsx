"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "@/components/pipeline/ui";
import { auditBusiness, saveForAudit } from "@/components/lead-finder/run-audit";
import { BusinessDetails, ResultFilters, useResultFilters } from "@/components/lead-finder/business-details";
import { LeadSearchForm, useLeadSearch } from "@/components/lead-finder/search-panel";
import { captureLead, usePipelines } from "@/components/pipeline/store";
import type { FoundBusiness } from "@/lib/lead-finder/search";

export default function LeadFinderPage() {
  const pipelines = usePipelines();
  const router = useRouter();
  const search = useLeadSearch();
  const [auditing, setAuditing] = useState<string | null>(null);
  const { found, searched, notConfigured } = search;
  const filters = useResultFilters();
  const shown = filters.apply(found);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [added, setAdded] = useState<Map<string, string>>(new Map()); // placeId -> CRM lead id
  const [pipelineId, setPipelineId] = useState("");

  const targetPipeline = pipelineId || pipelines[0]?.id || "";

  const toggle = (id: string) => setPicked((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });

  const addSelected = () => {
    if (!targetPipeline) return toast("Create a pipeline in Pipeline CRM first.", "error");
    let n = 0, dup = 0;
    const nextAdded = new Map(added);
    for (const b of found.filter((x) => picked.has(x.placeId) && !added.has(x.placeId))) {
      const { lead, duplicate } = captureLead({
        pipelineId: targetPipeline,
        name: b.name,
        email: b.email ?? "",
        phone: b.phone,
        sourceMeta: { pageTitle: "Lead Finder", referrer: "lead-finder", url: b.mapsUrl },
        dedupeWindowHours: 24 * 365,
      });
      if (lead) { nextAdded.set(b.placeId, lead.id); duplicate ? dup++ : n++; }
    }
    setAdded(nextAdded);
    setPicked(new Set());
    toast(`${n} lead${n === 1 ? "" : "s"} added to your pipeline${dup ? ` (${dup} already existed)` : ""}.`, "success");
  };

  const saveForLater = async () => {
    const r = await saveForAudit(found.filter((b) => picked.has(b.placeId)));
    toast(r.message, r.ok ? "success" : "error");
    if (r.ok) setPicked(new Set());
  };

  const audit = async (b: FoundBusiness) => {
    setAuditing(b.placeId);
    const r = await auditBusiness(b, added.get(b.placeId));
    if ("error" in r) { setAuditing(null); return toast(r.error, "error"); }
    router.push(`/ai-audit/${r.id}`);
  };

  return (
    <>
      <div className="animate-fade-up" style={{ marginBottom: "1.5rem" }}>
        <h1 className="page-title">Lead Finder</h1>
        <p className="page-subtitle">Find local businesses that need your services. Businesses with no website or few reviews rank first.</p>
      </div>

      <LeadSearchForm search={search} />

      {notConfigured ? (
        <div className="card" role="status">
          <b>The Maps scraper isn't connected.</b>
          <p style={{ fontSize: "0.82rem", color: "var(--text-secondary)", marginTop: "0.4rem" }}>
            Set <code>GMAPS_ENGINE_URL</code> (for example <code>http://127.0.0.1:8081</code>) on the server and start the engine with <code>npm run engine:start</code>.
            {" "}You can still add leads by hand in Pipeline CRM.
          </p>
        </div>
      ) : searched && found.length === 0 ? (
        <div className="card"><p style={{ fontSize: "0.85rem" }}>No open businesses matched. Try a broader type or another area.</p></div>
      ) : found.length > 0 ? (
        <div className="card">
          <div style={{ display: "flex", gap: "0.75rem", alignItems: "center", flexWrap: "wrap", marginBottom: "0.75rem" }}>
            <b style={{ fontSize: "0.85rem" }}>{found.length} businesses</b>
            <span style={{ flex: 1 }} />
            <label style={{ fontSize: "0.78rem" }}>Add to pipeline{" "}
              <select className="input" style={{ width: "auto", fontSize: "0.78rem" }} value={targetPipeline} onChange={(e) => setPipelineId(e.target.value)}>
                {pipelines.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </label>
            <button className="btn-primary" style={{ fontSize: "0.8rem" }} disabled={picked.size === 0} onClick={addSelected}>Add {picked.size || ""} selected</button>
            <button className="btn-secondary" style={{ fontSize: "0.8rem" }} disabled={picked.size === 0} onClick={() => void saveForLater()}>Save {picked.size || ""} for AI Audit</button>
          </div>
          <ResultFilters filters={filters} shown={shown.length} total={found.length} />
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.78rem" }}>
              <thead>
                <tr style={{ textAlign: "left", color: "var(--text-muted)", fontSize: "0.68rem", textTransform: "uppercase" }}>
                  <th style={{ padding: "0.4rem" }} scope="col"><span className="sr-only">Select</span></th>
                  <th style={{ padding: "0.4rem" }} scope="col">Business</th>
                  <th style={{ padding: "0.4rem" }} scope="col">Opportunity</th><th style={{ padding: "0.4rem" }} scope="col" />
                </tr>
              </thead>
              <tbody>
                {shown.map((b) => (
                  <tr key={b.placeId} style={{ borderTop: "1px solid var(--border)" }}>
                    <td style={{ padding: "0.5rem 0.4rem" }}>
                      <input type="checkbox" aria-label={`Select ${b.name}`} checked={picked.has(b.placeId)} disabled={added.has(b.placeId)} onChange={() => toggle(b.placeId)} />
                    </td>
                    <td style={{ padding: "0.5rem 0.4rem", minWidth: 280 }}>
                      <div style={{ fontWeight: 600, marginBottom: "0.2rem" }}>{b.name}</div>
                      <BusinessDetails b={b} />
                    </td>
                    <td style={{ padding: "0.5rem 0.4rem" }}>
                      <span className={`badge ${b.score >= 65 ? "badge-success" : b.score >= 40 ? "badge-warning" : "badge-neutral"}`} style={{ fontSize: "0.62rem" }}>{b.score}</span>{" "}
                      <span style={{ fontSize: "0.72rem", color: "var(--text-secondary)" }}>{b.opportunities.join(" · ")}</span>
                    </td>
                    <td style={{ padding: "0.5rem 0.4rem", whiteSpace: "nowrap" }}>
                      {added.has(b.placeId) ? <span className="badge badge-accent" style={{ fontSize: "0.62rem" }}>in pipeline</span> : null}{" "}
                      <button type="button" className="btn-secondary" style={{ fontSize: "0.68rem", padding: "0.25rem 0.55rem" }} disabled={auditing !== null} onClick={() => void audit(b)}>{auditing === b.placeId ? "Auditing… (up to 30s)" : "Audit"}</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}
    </>
  );
}
