"use client";

// Leads saved from searches, waiting for an audit. Audit one, or tick several and audit them in a row.

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { toast } from "@/components/pipeline/ui";
import type { SavedLead } from "@/lib/ai-audit/saved";
import { auditBusiness, SAVED_CHANGED_EVENT } from "./run-audit";

export function SavedLeads({ price, onAudited }: { price: number; onAudited: () => void }) {
  const [leads, setLeads] = useState<SavedLead[] | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [running, setRunning] = useState<{ done: number; total: number } | null>(null);

  const load = useCallback(async () => {
    const r = await fetch("/api/ai-audit/saved", { cache: "no-store" }).then((x) => x.json()).catch(() => null);
    setLeads(r?.ok ? r.leads : []);
  }, []);
  useEffect(() => {
    void load();
    window.addEventListener(SAVED_CHANGED_EVENT, load);
    return () => window.removeEventListener(SAVED_CHANGED_EVENT, load);
  }, [load]);

  if (!leads || leads.length === 0) return null;
  const waiting = leads.filter((l) => !l.auditId);
  const toggle = (id: string) => setPicked((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const selectedWaiting = waiting.filter((l) => picked.has(l.id));

  const auditMany = async (list: SavedLead[]) => {
    if (list.length === 0) return;
    setRunning({ done: 0, total: list.length });
    let done = 0;
    for (const l of list) {
      const r = await auditBusiness({ name: l.name, website: l.website, phone: l.phone, rating: l.rating, reviews: l.reviews, city: l.city, category: l.category, thumbnail: l.thumbnail }, null, l.id);
      if ("error" in r) { toast(`${done} audited. Stopped at ${l.name}: ${r.error}`, "error"); break; }
      done++;
      setRunning({ done, total: list.length });
    }
    setRunning(null);
    setPicked(new Set());
    if (done) toast(`${done} audit${done === 1 ? "" : "s"} finished.`, "success");
    onAudited();
    void load();
  };

  const remove = async (ids: string[]) => {
    await fetch("/api/ai-audit/saved", { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ ids }) });
    setPicked(new Set());
    void load();
  };

  return (
    <div className="card animate-fade-up" style={{ marginBottom: "2rem" }}>
      <div style={{ display: "flex", gap: "0.6rem", alignItems: "center", flexWrap: "wrap", marginBottom: "0.75rem" }}>
        <h3 style={{ fontSize: "0.9rem", fontWeight: 700, margin: 0 }}>Saved leads <span style={{ color: "var(--text-muted)", fontWeight: 400 }}>· {waiting.length} waiting for an audit</span></h3>
        <span style={{ flex: 1 }} />
        <button type="button" className="btn-ghost" style={{ fontSize: "0.75rem" }} disabled={running !== null}
          onClick={() => setPicked(picked.size === waiting.length ? new Set() : new Set(waiting.map((l) => l.id)))}>
          {picked.size === waiting.length && waiting.length > 0 ? "Clear" : "Select all waiting"}
        </button>
        <button type="button" className="btn-primary" style={{ fontSize: "0.78rem" }} disabled={running !== null || selectedWaiting.length === 0} onClick={() => void auditMany(selectedWaiting)}>
          {running ? `Auditing ${running.done + 1} of ${running.total}…` : `Audit ${selectedWaiting.length || ""} selected${selectedWaiting.length ? ` (${selectedWaiting.length * price} credits)` : ""}`}
        </button>
        <button type="button" className="btn-secondary" style={{ fontSize: "0.78rem" }} disabled={running !== null || picked.size === 0} onClick={() => void remove([...picked])}>Remove selected</button>
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: "0.5rem" }}>
        {leads.map((l) => (
          <div key={l.id} style={{ display: "flex", alignItems: "center", gap: "0.75rem", border: "1px solid var(--border)", borderRadius: "var(--radius-md)", padding: "0.55rem 0.9rem", flexWrap: "wrap" }}>
            <input type="checkbox" aria-label={`Select ${l.name}`} checked={picked.has(l.id)} disabled={running !== null} onChange={() => toggle(l.id)} />
            <span style={{ flex: 1, minWidth: 200 }}>
              <b>{l.name}</b>
              <span style={{ display: "block", color: "var(--text-muted)", fontSize: "0.72rem" }}>
                {[l.category, l.phone, l.website ? l.website.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "") : "no website", l.rating != null ? `★ ${l.rating.toFixed(1)}` : ""].filter(Boolean).join(" · ")}
              </span>
            </span>
            {l.auditId
              ? <Link href={`/ai-audit/${l.auditId}`} className="badge badge-success" style={{ textDecoration: "none" }}>Audited · view report</Link>
              : <button type="button" className="btn-secondary" style={{ fontSize: "0.72rem" }} disabled={running !== null} onClick={() => void auditMany([l])}>Audit</button>}
          </div>
        ))}
      </div>
    </div>
  );
}
