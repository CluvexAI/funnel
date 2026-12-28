"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "@/components/pipeline/ui";
import { AUDITS_CHANGED_EVENT } from "@/components/nav/use-unlock-facts";
import type { FoundBusiness } from "@/lib/lead-finder/search";
import { gradeFor } from "@/lib/ai-audit/analyze";
import { auditBusiness, saveForAudit } from "@/components/lead-finder/run-audit";
import { BusinessDetails, ResultFilters, useResultFilters } from "@/components/lead-finder/business-details";
import { SavedLeads } from "@/components/lead-finder/saved-leads";
import { LeadSearchForm, useLeadSearch } from "@/components/lead-finder/search-panel";
import { GmbEverywhereCard } from "@/components/ai-audit/gmb-everywhere-card";
import { OpenMausBotBrowser } from "@/components/ai-audit/openmausbot-browser";
import { AuditProgress } from "@/components/ai-audit/audit-progress";
import { SmoothBadge } from "@/components/ai-audit/use-smooth-percent";

interface Row { id: string; createdAt: number; business: { name: string; website: string; city?: string }; scores: { overall: number }; leadId: string | null; status?: string; percent?: number; stage?: string; fame?: number | null }

const tone = (score: number) => (score >= 70 ? "badge-success" : score >= 45 ? "badge-warning" : "badge-danger");

function AuditForm() {
  const router = useRouter();
  const search = useLeadSearch();
  const filters = useResultFilters();
  const shown = filters.apply(search.found);
  const [auditing, setAuditing] = useState<string | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const toggle = (id: string) => setPicked((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const saveSelected = async () => {
    const r = await saveForAudit(search.found.filter((b) => picked.has(b.placeId)));
    toast(r.message, r.ok ? "success" : "error");
    if (r.ok) setPicked(new Set());
  };
  const auditNow = async (b: FoundBusiness, depth: "quick" | "deep" = "quick") => {
    setAuditing(b.placeId);
    const r = await auditBusiness(b, null, undefined, depth);
    if ("error" in r) { setAuditing(null); return toast(r.error, "error"); }
    router.push(`/ai-audit/${r.id}`);
  };
  const [rows, setRows] = useState<Row[] | null>(null);
  const load = useCallback(async () => {
    const r = await fetch("/api/ai-audit", { cache: "no-store" }).then((x) => x.json()).catch(() => null);
    setRows(r?.ok ? r.audits : []);
  }, []);
  useEffect(() => { void load(); }, [load]);
  // Audits still being analysed update themselves, and a new one shows up as soon as it starts (not only after the report page has loaded).
  useEffect(() => {
    if (!rows?.some((r) => r.status === "analysing")) return;
    const t = setTimeout(() => void load(), 2000);
    return () => clearTimeout(t);
  }, [rows, load]);
  useEffect(() => {
    const on = () => void load();
    window.addEventListener(AUDITS_CHANGED_EVENT, on);
    return () => window.removeEventListener(AUDITS_CHANGED_EVENT, on);
  }, [load]);

  const remove = async (id: string) => {
    await fetch(`/api/ai-audit/${id}`, { method: "DELETE" });
    window.dispatchEvent(new Event(AUDITS_CHANGED_EVENT));
    void load();
  };

  return (
    <>
      <div className="animate-fade-up" style={{ marginBottom: "1.5rem", display: "flex", alignItems: "flex-start", gap: "0.75rem" }}>
        <Link
          href="/apps"
          aria-label="Back to Apps"
          title="Back to Apps"
          style={{
            width: "34px",
            height: "34px",
            borderRadius: "50%",
            background: "var(--bg-elevated)",
            border: "1px solid var(--border)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            color: "var(--text-primary)",
            fontSize: "1rem",
            flexShrink: 0,
          }}
        >
          ←
        </Link>
        <div>
          <h1 className="page-title">AI Audit</h1>
          <p className="page-subtitle">Check a prospect's website and Google listing, then get a report and an opening message you can send.</p>
        </div>
      </div>

      <GmbEverywhereCard />
      <AuditProgress rows={rows} />
      <OpenMausBotBrowser />

      <LeadSearchForm search={search} />

      {search.found.length > 0 ? (
        <div className="card animate-fade-up" style={{ marginBottom: "2rem" }}>
          <div style={{ display: "flex", gap: "0.6rem", alignItems: "center", flexWrap: "wrap", marginBottom: "0.75rem" }}>
            <h3 style={{ fontSize: "0.9rem", fontWeight: 700, margin: 0 }}>{search.found.length} businesses found</h3>
            <span style={{ flex: 1 }} />
            <button type="button" className="btn-ghost" style={{ fontSize: "0.75rem" }} onClick={() => setPicked(picked.size === shown.length ? new Set() : new Set(shown.map((b) => b.placeId)))}>{picked.size === shown.length && shown.length > 0 ? "Clear" : "Select all"}</button>
            <button type="button" className="btn-primary" style={{ fontSize: "0.78rem" }} disabled={picked.size === 0} onClick={() => void saveSelected()}>Save {picked.size || ""} selected for later</button>
          </div>
          <ResultFilters filters={filters} shown={shown.length} total={search.found.length} />
          <div style={{ display: "flex", flexDirection: "column", gap: "0.5rem" }}>
            {shown.map((b) => {
              return (
                <div key={b.placeId} style={{ display: "flex", alignItems: "center", gap: "0.75rem", border: "1px solid var(--border)", borderRadius: "var(--radius-md)", padding: "0.6rem 0.9rem", flexWrap: "wrap" }}>
                  <input type="checkbox" aria-label={`Select ${b.name}`} checked={picked.has(b.placeId)} onChange={() => toggle(b.placeId)} />
                  <span style={{ flex: 1, minWidth: 200 }}>
                    <b>{b.name}</b>
                    <BusinessDetails b={b} />
                  </span>
                  <button type="button" className="btn-secondary" style={{ fontSize: "0.72rem" }} disabled={auditing !== null} onClick={() => void auditNow(b)}>{auditing === b.placeId ? "Auditing… (up to 30s)" : `Quick audit · ${search.info?.auditPrice ?? 5} credits`}</button>
                  <button type="button" className="btn-primary" style={{ fontSize: "0.72rem" }} disabled={auditing !== null} title="Also reads the website, checks technical health, SEO and AI-search readiness, and Google rankings and backlinks" onClick={() => void auditNow(b, "deep")}>{`Deep audit · ${search.info?.deepPrice ?? 15} credits`}</button>
                </div>
              );
            })}
          </div>
        </div>
      ) : null}

      <SavedLeads price={search.info?.auditPrice ?? 5} onAudited={() => void load()} />

      <div className="card animate-fade-up">
        <h3 style={{ fontSize: "0.9rem", fontWeight: 700, marginBottom: "0.75rem" }}>Past audits</h3>
        {rows === null ? <p style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>Loading…</p>
          : rows.length === 0 ? <p style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>No audits yet. Search for businesses above and audit one, or start from a business in Lead Finder.</p>
          : (
            <div style={{ display: "flex", flexDirection: "column", gap: "0.5rem" }}>
              {rows.map((a) => (
                <div key={a.id} style={{ display: "flex", alignItems: "center", gap: "0.75rem", border: "1px solid var(--border)", borderRadius: "var(--radius-md)", padding: "0.6rem 0.9rem", flexWrap: "wrap" }}>
                  {a.status === "analysing"
                    ? <SmoothBadge percent={a.percent} />
                    : a.status === "failed"
                      ? <span className="badge badge-danger" style={{ minWidth: 56, textAlign: "center" }}>failed</span>
                      : <span className={`badge ${tone(a.fame ?? a.scores.overall)}`} style={{ minWidth: 56, textAlign: "center" }}>{a.fame ?? a.scores.overall}{a.fame == null ? ` · ${gradeFor(a.scores.overall)}` : ""}</span>}
                  <Link href={`/ai-audit/${a.id}`} style={{ flex: 1, fontWeight: 600, color: "var(--text-primary)", textDecoration: "none" }}>
                    {a.business.name}
                    <span style={{ fontWeight: 400, color: "var(--text-muted)", fontSize: "0.75rem" }}> {a.business.website || "no website"} · {new Date(a.createdAt).toLocaleDateString("en-IN")}</span>
                  </Link>
                  <button className="btn-ghost" style={{ fontSize: "0.72rem" }} onClick={() => remove(a.id)}>Delete</button>
                </div>
              ))}
            </div>
          )}
      </div>
    </>
  );
}

export default function AiAuditPage() {
  return <Suspense fallback={null}><AuditForm /></Suspense>;
}
