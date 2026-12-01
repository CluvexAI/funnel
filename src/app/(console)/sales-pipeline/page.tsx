"use client";

// Sales Pipeline. It fills itself: generate an audit report (Lead Finder or AI Audit) and the lead appears in New Leads; send the report and
// it moves to Report Sent. From there you drag cards across stages, or remove them. It is NOT the Pipeline CRM: that one holds lead-magnet
// and form leads. See components/pipeline/sales-board.tsx.

import Link from "next/link";
import { useEffect, useState } from "react";
import { SalesBoard } from "@/components/pipeline/sales-board";
import { backfillSalesLeads, ensureSalesPipeline, isCrmLoaded, leadsOf, useCrm, type BackfillAudit } from "@/components/pipeline/store";
import { toast } from "@/components/pipeline/ui";
import { useNow } from "@/components/reselling/store";

const tile = (bg: string, border?: string): React.CSSProperties => ({ width: 40, height: 40, borderRadius: 12, background: bg, border: border ?? "none", display: "grid", placeItems: "center", fontSize: "1.1rem", flex: "none" });

export default function SalesPipelinePage() {
  // Cache Components forbids reading the clock during render; useNow() supplies it after mount.
  const now = useNow();
  const db = useCrm();
  const sales = db.pipelines.find((p) => p.system === "sales") ?? null;
  const ready = isCrmLoaded();
  const [howOpen, setHowOpen] = useState(false);

  // The Sales Pipeline is made the first time it is needed (never before the CRM has loaded, so it cannot overwrite a saved one).
  useEffect(() => {
    if (ready && !sales) ensureSalesPipeline();
  }, [ready, sales]);

  // One time per workspace: file the audits made before this feature existed. Safe to repeat: one lead per audit and per business.
  const backfillDone = !!db.salesBackfillAt;
  useEffect(() => {
    if (!ready || !sales || backfillDone) return;
    let alive = true;
    void fetch("/api/ai-audit", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { audits?: BackfillAudit[] } | null) => {
        if (!alive || !d?.audits) return;
        const n = backfillSalesLeads(d.audits);
        if (n > 0) toast(`${n} earlier audit${n === 1 ? "" : "s"} added to your Sales Pipeline.`, "success");
      })
      .catch(() => undefined);
    return () => { alive = false; };
  }, [ready, sales, backfillDone]);

  const count = sales ? leadsOf(db, sales.id).length : 0;

  const banner = count === 0 ? (
    <div role="status" style={{ display: "flex", gap: "0.9rem", alignItems: "flex-start", padding: "1rem 1.1rem", marginBottom: "1.1rem", borderRadius: 18, background: "color-mix(in srgb, var(--accent) 9%, transparent)", border: "1px solid color-mix(in srgb, var(--accent) 30%, transparent)" }}>
      <span aria-hidden="true" style={tile("color-mix(in srgb, var(--accent) 22%, transparent)")}>📋</span>
      <div style={{ flex: 1, minWidth: 0 }}>
        <b style={{ fontSize: "0.95rem" }}>Your pipeline fills up automatically</b>
        <p style={{ margin: "0.3rem 0 0.7rem", fontSize: "0.82rem", color: "var(--text-secondary)", lineHeight: 1.6 }}>
          Leads land in <b>New Leads</b> when you generate an audit report for a business. Head to <b>Lead Finder</b>, find a business, and click <b>Generate Audit Report</b>. From here you can drag leads across stages or remove them.
        </p>
        <Link href="/lead-finder" className="btn-secondary" style={{ fontSize: "0.8rem", textDecoration: "none", borderRadius: 12, borderColor: "var(--accent)", color: "var(--accent-light)", fontWeight: 700 }}>Go to Lead Finder</Link>
      </div>
    </div>
  ) : (
    <div style={{ marginBottom: "0.9rem" }}>
      <button type="button" className="btn-ghost" style={{ fontSize: "0.74rem" }} aria-expanded={howOpen} onClick={() => setHowOpen((o) => !o)}>{howOpen ? "Hide" : "How this fills"}</button>
      {howOpen ? <p style={{ fontSize: "0.78rem", color: "var(--text-secondary)", margin: "0.3rem 0 0", maxWidth: 640, lineHeight: 1.6 }}>Generating an audit report adds the business to New Leads. Sending the report moves it to Report Sent. Everything after that is yours: drag cards, or remove them.</p> : null}
    </div>
  );

  return (
    <>
      <div style={{ display: "flex", alignItems: "center", gap: "0.85rem", paddingBottom: "1rem", marginBottom: "1.1rem", borderBottom: "1px solid var(--border)" }} className="animate-fade-up">
        <Link href="/apps" className="btn-secondary" style={{ fontSize: "0.8rem", textDecoration: "none", borderRadius: 12 }}>← Back</Link>
        <span aria-hidden="true" style={tile("color-mix(in srgb, var(--amber-500) 18%, transparent)", "1px solid color-mix(in srgb, var(--amber-500) 35%, transparent)")}>📞</span>
        <div>
          <div style={{ fontWeight: 800, fontSize: "0.95rem" }}>Sales Pipeline</div>
          <div style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>Track every conversation and follow-up to close faster.</div>
        </div>
      </div>

      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "1rem", flexWrap: "wrap", marginBottom: "1.1rem" }} className="animate-fade-up">
        <div style={{ display: "flex", alignItems: "center", gap: "0.8rem" }}>
          <span aria-hidden="true" style={tile("color-mix(in srgb, var(--accent) 28%, transparent)")}>📊</span>
          <div>
            <h1 className="page-title" style={{ margin: 0, fontSize: "1.45rem" }}>Pipeline</h1>
            <p className="page-subtitle" style={{ margin: 0 }}>{count} total lead{count === 1 ? "" : "s"} · drag cards to move stages</p>
          </div>
        </div>
        <Link href="/lead-finder" className="btn-secondary" style={{ fontSize: "0.82rem", textDecoration: "none", borderRadius: 14, borderColor: "var(--accent)", color: "var(--accent-light)", fontWeight: 700 }}>+ Find Leads</Link>
      </div>

      {sales ? <SalesBoard pipeline={sales} now={now} banner={banner} /> : <p style={{ color: "var(--text-muted)", fontSize: "0.85rem" }}>Setting up your pipeline…</p>}
    </>
  );
}
