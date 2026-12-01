"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { confirmDialog, Field, fmtMoney, toast } from "@/components/pipeline/ui";
import { moveLead, useLanes, usePipelineLeads } from "@/components/pipeline/store";
import {
  addClient,
  findReseller,
  previewSplit,
  recordSale,
  resellerCan,
  resellerTree,
  RESELLER_STATUS_LABEL,
  effectiveResellerStatus,
  useNow,
  useReselling,
} from "@/components/reselling/store";

function RecordSale() {
  const params = useSearchParams();
  const db = useReselling();
  const now = useNow();
  const leads = usePipelineLeads();

  const [mode, setMode] = useState<"lead" | "client">(params.get("lead") ? "lead" : "client");
  const [leadId, setLeadId] = useState(params.get("lead") ?? "");
  const [clientId, setClientId] = useState("");
  const [resellerId, setResellerId] = useState("");
  const [busy, setBusy] = useState(false);

  const lead = leads.find((l) => l.id === leadId);
  const lanes = useLanes(lead?.pipelineId ?? "");
  const client = db.clients.find((c) => c.id === clientId);

  const eligible = resellerTree(db).filter(({ reseller }) => resellerCan(db, reseller.id, "recordSales", now));
  const sellerId = mode === "client" ? client?.resellerId ?? "" : resellerId || eligible[0]?.reseller.id || "";
  const seller = findReseller(db, sellerId);
  const split = sellerId && seller ? previewSplit(db, sellerId, now) : null;
  const canSell = !!sellerId && resellerCan(db, sellerId, "recordSales", now);

  const openLeads = leads.filter((l) => l.wonAt == null);
  const nameOf = (id: string) => findReseller(db, id)?.name ?? "Unknown";
  const ready = mode === "lead" ? !!lead && !!split && canSell : !!client && !!split && canSell;

  const submit = async () => {
    if (!split || !seller) return;
    const who = mode === "lead" ? lead?.name : client?.name;
    const upline = split.overrides.map((o) => `${nameOf(o.resellerId)} ${fmtMoney(o.amount)}`).join(", ");
    const ok = await confirmDialog(
      `Record a ${fmtMoney(split.plan.saleAmount)} sale for ${who}? ${seller.name} keeps ${fmtMoney(split.keep)}${upline ? `; sponsors: ${upline}` : ""}; ${fmtMoney(split.adminShare)} goes to admin.`,
      { title: "Record Sale", confirmLabel: "Record Sale" },
    );
    if (!ok) return;
    setBusy(true);
    try {
      let targetClientId = clientId;
      if (mode === "lead" && lead) {
        // Reuse the reselling client from an earlier attempt (same name + contact under the same seller) instead of duplicating it.
        const contact = lead.phone || lead.email;
        const existing = db.clients.find((c) => c.resellerId === sellerId && c.name === lead.name && c.contact === contact);
        targetClientId = existing?.id ?? addClient({ name: lead.name, contact, status: "lead", resellerId: sellerId })?.id ?? "";
      }
      const entry = targetClientId ? recordSale(targetClientId) : null;
      if (!entry) return toast("Could not record the sale. Check the reseller's status.", "error");

      // Close the deal in the CRM too, so both views agree.
      if (mode === "lead" && lead) {
        const wonLane = lanes.find((l) => l.stageKind === "won");
        const moved = wonLane ? moveLead({ leadId: lead.id, toLaneId: wonLane.id, amount: entry.saleAmount, movedByType: "user" }) : null;
        if (!moved) toast("Sale recorded. This pipeline has no 'Won' stage, so the lead was not moved.", "info");
        else if (!moved.ok) toast("Sale recorded, but the lead couldn't be moved to Won — move it on the board.", "info");
        else toast(`Sale recorded for ${lead.name} — lead moved to ${wonLane!.name}.`, "success");
      } else {
        toast(`Sale recorded for ${entry.clientName}.`, "success");
      }
      setLeadId("");
      setClientId("");
    } finally {
      setBusy(false);
    }
  };

  const recent = db.ledger.slice(0, 8);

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
          <h1 className="page-title">Record Sale</h1>
          <p className="page-subtitle">Log a conversion, split the commission across the sponsor chain, and close the deal in the pipeline.</p>
        </div>
      </div>

      <div className="card animate-fade-up" style={{ maxWidth: 680, display: "grid", gap: "0.9rem", marginBottom: "1.5rem" }}>
        <div className="cat-tabs" role="tablist">
          <button role="tab" aria-selected={mode === "lead"} className={`cat-tab${mode === "lead" ? " active" : ""}`} onClick={() => setMode("lead")}>From a pipeline lead</button>
          <button role="tab" aria-selected={mode === "client"} className={`cat-tab${mode === "client" ? " active" : ""}`} onClick={() => setMode("client")}>Existing client</button>
        </div>

        {mode === "lead" ? (
          <>
            <Field label="Lead" htmlFor="rs-lead" hint={openLeads.length === 0 ? "No open leads. Add some with Lead Finder." : undefined}>
              <select id="rs-lead" className="input" value={leadId} onChange={(e) => setLeadId(e.target.value)}>
                <option value="">Choose a lead…</option>
                {openLeads.map((l) => <option key={l.id} value={l.id}>{l.name}{l.phone ? ` · ${l.phone}` : ""}</option>)}
              </select>
            </Field>
            <Field label="Sold by (reseller)" htmlFor="rs-seller" hint="The reseller who keeps the commission on this sale.">
              <select id="rs-seller" className="input" value={sellerId} onChange={(e) => setResellerId(e.target.value)}>
                {eligible.map(({ reseller, depth }) => <option key={reseller.id} value={reseller.id}>{`${"- ".repeat(depth)}${reseller.name}`}</option>)}
              </select>
            </Field>
          </>
        ) : (
          <Field label="Client" htmlFor="rs-client" hint={db.clients.length === 0 ? "No clients yet — record from a lead instead." : undefined}>
            <select id="rs-client" className="input" value={clientId} onChange={(e) => setClientId(e.target.value)}>
              <option value="">Choose a client…</option>
              {db.clients.map((c) => <option key={c.id} value={c.id}>{c.name} · {nameOf(c.resellerId)}</option>)}
            </select>
          </Field>
        )}

        {seller && !canSell ? (
          <p role="alert" style={{ fontSize: "0.8rem", color: "var(--red-400)" }}>
            {seller.name} is {RESELLER_STATUS_LABEL[effectiveResellerStatus(seller, now)]} and can't record sales. Update their status in the Reselling Program.
          </p>
        ) : null}

        {split && ready ? (
          <div style={{ border: "1px solid var(--border-accent)", background: "var(--accent-glow)", borderRadius: "var(--radius-md)", padding: "0.75rem 0.9rem", fontSize: "0.82rem" }}>
            <b>{fmtMoney(split.plan.saleAmount)} plan sale</b>
            <div style={{ marginTop: 4 }}>{seller!.name} keeps <b>{fmtMoney(split.keep)}</b></div>
            {split.overrides.map((o) => <div key={o.level}>L{o.level} sponsor {nameOf(o.resellerId)}: <b>{fmtMoney(o.amount)}</b></div>)}
            <div>Admin share: <b>{fmtMoney(split.adminShare)}</b></div>
          </div>
        ) : null}

        <div><button className="btn-primary" disabled={!ready || busy} onClick={submit} style={{ fontSize: "0.85rem" }}>{busy ? "Recording…" : "Record sale"}</button></div>
      </div>

      <div className="card animate-fade-up" style={{ maxWidth: 680 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "0.6rem" }}>
          <h3 style={{ fontSize: "0.9rem", fontWeight: 700 }}>Recent sales</h3>
          <Link href="/reselling" style={{ fontSize: "0.75rem", color: "var(--accent-light)" }}>Commission ledger →</Link>
        </div>
        {recent.length === 0 ? <p style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>No sales recorded yet.</p> : (
          <div style={{ display: "flex", flexDirection: "column", gap: "0.4rem" }}>
            {recent.map((e) => (
              <div key={e.id} style={{ display: "flex", justifyContent: "space-between", gap: "1rem", fontSize: "0.8rem", borderTop: "1px solid var(--border)", paddingTop: "0.4rem" }}>
                <span><b>{e.clientName}</b> <span style={{ color: "var(--text-muted)" }}>· {nameOf(e.resellerId)}</span></span>
                <span>{fmtMoney(e.saleAmount)} <span className={`badge ${e.status === "paid" ? "badge-success" : "badge-warning"}`} style={{ fontSize: "0.6rem" }}>{e.status}</span></span>
              </div>
            ))}
          </div>
        )}
      </div>
    </>
  );
}

export default function RecordSalePage() {
  return <Suspense fallback={null}><RecordSale /></Suspense>;
}

