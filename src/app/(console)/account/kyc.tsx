"use client";

import { useCallback, useEffect, useState } from "react";
import { Field, toast } from "@/components/pipeline/ui";
import { confirmDialog } from "@/components/ui/dialogs";

interface Masked {
  resellerId: string; legalName: string; pan: string;
  bank: { holderName: string; account: string; ifsc: string };
  documents: { panCard: string | null; bankProof: string | null };
  verification: { pan: string; bank: string; method: string };
  status: "submitted" | "approved" | "rejected" | "needs_info";
  duplicatePan: boolean; submittedAt: number; reviewNote: string; retainUntil: number; erased: boolean;
}

const STATUS_LABEL: Record<Masked["status"], { label: string; cls: string }> = {
  submitted: { label: "Under review", cls: "badge-warning" },
  approved: { label: "Approved", cls: "badge-success" },
  rejected: { label: "Rejected", cls: "badge-danger" },
  needs_info: { label: "More information needed", cls: "badge-warning" },
};

const fmt = (t: number) => new Date(t).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });

async function json(url: string, init?: RequestInit) {
  const res = await fetch(url, init);
  return (await res.json().catch(() => ({ ok: false, error: "Something went wrong." }))) as { ok: boolean; error?: string; [k: string]: unknown };
}
const post = (url: string, body: object) => json(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

/** Open a stored document through a one-minute, single-use link. */
async function openDocument(fileId: string) {
  const r = await post(`/api/private-files/${fileId}/link`, {});
  if (!r.ok) return toast(String(r.error ?? "Could not open the document."), "error");
  window.open(String(r.url), "_blank", "noopener,noreferrer");
}

async function upload(file: File, kind: string, ownerId?: string): Promise<string | null> {
  const form = new FormData();
  form.set("file", file);
  form.set("kind", kind);
  if (ownerId) form.set("ownerId", ownerId);
  const res = await fetch("/api/private-files", { method: "POST", body: form });
  const r = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string; file?: { id: string } };
  if (!res.ok || !r.file) { toast(r.error ?? "Upload failed.", "error"); return null; }
  return r.file.id;
}

// ─── Reseller: submit and see status ────────────────────────────────────────

export function KycCard() {
  const [rec, setRec] = useState<Masked | null | undefined>(undefined);
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState({ legalName: "", pan: "", holderName: "", accountNumber: "", ifsc: "", consent: false });
  const [files, setFiles] = useState<{ panCard: File | null; bankProof: File | null }>({ panCard: null, bankProof: null });
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const r = await json("/api/kyc", { cache: "no-store" });
    setRec(r.ok ? ((r.record as Masked | null) ?? null) : null);
  }, []);
  useEffect(() => { void load(); }, [load]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const documents: { panCard?: string; bankProof?: string } = {};
      if (files.panCard) { const id = await upload(files.panCard, "pan_card"); if (!id) return; documents.panCard = id; }
      if (files.bankProof) { const id = await upload(files.bankProof, "bank_proof"); if (!id) return; documents.bankProof = id; }
      const r = await post("/api/kyc", { ...form, documents });
      if (!r.ok) return toast(String(r.error), "error");
      toast("Submitted. We'll review it shortly.", "success");
      setForm({ legalName: "", pan: "", holderName: "", accountNumber: "", ifsc: "", consent: false });
      setFiles({ panCard: null, bankProof: null });
      setEditing(false);
      await load();
    } finally {
      setBusy(false);
    }
  };

  if (rec === undefined) return null;
  const showForm = editing || rec === null || rec.status === "rejected" || rec.status === "needs_info";

  return (
    <div className="card" style={{ display: "grid", gap: "0.8rem" }}>
      <h3 style={{ fontSize: "0.9rem", fontWeight: 700 }}>Payout details (PAN &amp; bank account)</h3>

      {rec ? (
        <div style={{ fontSize: "0.82rem", display: "grid", gap: 4 }}>
          <div><span className={`badge ${STATUS_LABEL[rec.status].cls}`} style={{ fontSize: "0.65rem" }}>{STATUS_LABEL[rec.status].label}</span> <span style={{ color: "var(--text-muted)" }}>submitted {fmt(rec.submittedAt)}</span></div>
          <div>{rec.legalName} · PAN {rec.pan}</div>
          <div>{rec.bank.holderName} · account {rec.bank.account} · {rec.bank.ifsc}</div>
          {rec.reviewNote ? <div style={{ color: "var(--text-secondary)" }}>Note from reviewer: {rec.reviewNote}</div> : null}
          {rec.status === "approved" || rec.status === "submitted" ? <button className="btn-ghost" style={{ fontSize: "0.72rem", justifySelf: "start" }} onClick={() => setEditing(true)}>Update details</button> : null}
        </div>
      ) : (
        <p style={{ fontSize: "0.8rem", color: "var(--text-secondary)" }}>We need your PAN and bank account to pay your commission and deduct tax correctly. We don't ask for Aadhaar.</p>
      )}

      {showForm ? (
        <form onSubmit={submit} style={{ display: "grid", gap: "0.6rem" }} aria-busy={busy}>
          <Field label="Name as on your PAN card" htmlFor="kyc-name"><input id="kyc-name" className="input" value={form.legalName} onChange={(e) => setForm({ ...form, legalName: e.target.value })} required autoComplete="name" /></Field>
          <Field label="PAN" htmlFor="kyc-pan" hint="10 characters, like ABCPE1234F"><input id="kyc-pan" className="input" value={form.pan} onChange={(e) => setForm({ ...form, pan: e.target.value.toUpperCase() })} maxLength={10} required autoComplete="off" /></Field>
          <Field label="Bank account holder name" htmlFor="kyc-holder"><input id="kyc-holder" className="input" value={form.holderName} onChange={(e) => setForm({ ...form, holderName: e.target.value })} required autoComplete="off" /></Field>
          <div style={{ display: "grid", gap: "0.6rem", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))" }}>
            <Field label="Account number" htmlFor="kyc-acct"><input id="kyc-acct" className="input" inputMode="numeric" value={form.accountNumber} onChange={(e) => setForm({ ...form, accountNumber: e.target.value })} required autoComplete="off" /></Field>
            <Field label="IFSC" htmlFor="kyc-ifsc"><input id="kyc-ifsc" className="input" value={form.ifsc} onChange={(e) => setForm({ ...form, ifsc: e.target.value.toUpperCase() })} maxLength={11} required autoComplete="off" /></Field>
          </div>
          <Field label="PAN card copy (optional)" htmlFor="kyc-pan-file" hint="PDF, JPG or PNG, up to 5 MB"><input id="kyc-pan-file" type="file" accept="application/pdf,image/jpeg,image/png,image/webp" onChange={(e) => setFiles({ ...files, panCard: e.target.files?.[0] ?? null })} /></Field>
          <Field label="Cancelled cheque or bank statement page (optional)" htmlFor="kyc-bank-file"><input id="kyc-bank-file" type="file" accept="application/pdf,image/jpeg,image/png,image/webp" onChange={(e) => setFiles({ ...files, bankProof: e.target.files?.[0] ?? null })} /></Field>
          <label style={{ fontSize: "0.78rem", display: "flex", gap: "0.5rem", alignItems: "flex-start" }}>
            <input type="checkbox" checked={form.consent} onChange={(e) => setForm({ ...form, consent: e.target.checked })} style={{ marginTop: 3 }} />
            <span>I agree that Cluvex Digital Solutions may use these details only to pay my commission and meet tax rules (TDS). They are stored encrypted, seen only by authorised staff, and deleted when no longer needed. I can ask for them to be corrected or erased.</span>
          </label>
          <div style={{ display: "flex", gap: "0.5rem" }}>
            <button className="btn-primary" type="submit" disabled={busy || !form.consent} style={{ fontSize: "0.8rem" }}>{busy ? "Submitting…" : "Submit for review"}</button>
            {rec && editing ? <button className="btn-ghost" type="button" style={{ fontSize: "0.8rem" }} onClick={() => setEditing(false)}>Cancel</button> : null}
          </div>
        </form>
      ) : null}
    </div>
  );
}

// ─── Admin: review queue ────────────────────────────────────────────────────

export function KycReviewCard() {
  const [records, setRecords] = useState<Masked[] | null>(null);
  const [checks, setChecks] = useState<Record<string, { pan: boolean; bank: boolean; note: string }>>({});
  const [revealed, setRevealed] = useState<{ id: string; pan: string; accountNumber: string; ifsc: string; holderName: string } | null>(null);

  const load = useCallback(async () => {
    const r = await json("/api/kyc", { cache: "no-store" });
    setRecords(r.ok ? (r.records as Masked[]) : []);
  }, []);
  useEffect(() => { void load(); }, [load]);

  const act = async (id: string, action: "approve" | "reject" | "needs_info") => {
    const c = checks[id] ?? { pan: false, bank: false, note: "" };
    const r = await post(`/api/kyc/${id}`, { action, note: c.note, panChecked: c.pan, bankChecked: c.bank });
    if (!r.ok) return toast(String(r.error), "error");
    toast(action === "approve" ? "Approved." : action === "reject" ? "Rejected." : "Asked for more information.", "success");
    await load();
  };
  const reveal = async (id: string) => {
    const r = await post(`/api/kyc/${id}`, { action: "reveal" });
    if (!r.ok) return toast(String(r.error), "error");
    setRevealed({ id, pan: String(r.pan), accountNumber: String(r.accountNumber), ifsc: String(r.ifsc), holderName: String(r.holderName) });
  };
  const erase = async (id: string) => {
    if (!(await confirmDialog("Erase this reseller's PAN, bank details and document copies? This cannot be undone."))) return;
    const r = await post(`/api/kyc/${id}`, { action: "erase" });
    if (!r.ok) return toast(String(r.error), "error");
    toast("Erased.", "info");
    await load();
  };

  if (records === null) return null;
  return (
    <div className="card" style={{ display: "grid", gap: "0.8rem" }}>
      <h3 style={{ fontSize: "0.9rem", fontWeight: 700 }}>Reseller KYC reviews</h3>
      <p style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>No verification provider is connected, so check each PAN and bank account yourself (against the documents, or with a rupee-drop) before approving. Full numbers are shown only for approved records and every view is logged.</p>
      {records.length === 0 ? <p style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>Nothing submitted yet.</p> : records.map((r) => {
        const c = checks[r.resellerId] ?? { pan: false, bank: false, note: "" };
        const set = (patch: Partial<typeof c>) => setChecks({ ...checks, [r.resellerId]: { ...c, ...patch } });
        return (
          <div key={r.resellerId} style={{ border: "1px solid var(--border)", borderRadius: "var(--radius-md)", padding: "0.7rem 0.85rem", display: "grid", gap: "0.4rem", fontSize: "0.8rem" }}>
            <div style={{ display: "flex", gap: "0.5rem", alignItems: "center", flexWrap: "wrap" }}>
              <b>{r.legalName}</b> <span style={{ color: "var(--text-muted)" }}>({r.resellerId})</span>
              <span className={`badge ${STATUS_LABEL[r.status].cls}`} style={{ fontSize: "0.62rem" }}>{STATUS_LABEL[r.status].label}</span>
              {r.duplicatePan ? <span className="badge badge-danger" style={{ fontSize: "0.62rem" }}>same PAN on another account</span> : null}
            </div>
            <div>PAN {r.pan} · {r.bank.holderName} · {r.bank.account} · {r.bank.ifsc}</div>
            <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
              {r.documents.panCard ? <button className="btn-secondary" style={{ fontSize: "0.7rem", padding: "0.25rem 0.55rem" }} onClick={() => openDocument(r.documents.panCard!)}>View PAN card</button> : <span style={{ color: "var(--text-muted)" }}>No PAN card copy</span>}
              {r.documents.bankProof ? <button className="btn-secondary" style={{ fontSize: "0.7rem", padding: "0.25rem 0.55rem" }} onClick={() => openDocument(r.documents.bankProof!)}>View bank proof</button> : <span style={{ color: "var(--text-muted)" }}>No bank proof</span>}
            </div>
            {r.status === "submitted" || r.status === "needs_info" ? (
              <>
                <label style={{ display: "flex", gap: 6, alignItems: "center" }}><input type="checkbox" checked={c.pan} onChange={(e) => set({ pan: e.target.checked })} /> I checked the PAN matches this person</label>
                <label style={{ display: "flex", gap: 6, alignItems: "center" }}><input type="checkbox" checked={c.bank} onChange={(e) => set({ bank: e.target.checked })} /> I checked the bank account is theirs</label>
                <input className="input" placeholder="Note to the reseller (optional)" value={c.note} onChange={(e) => set({ note: e.target.value })} />
                <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap" }}>
                  <button className="btn-primary" style={{ fontSize: "0.72rem" }} disabled={!c.pan || !c.bank} onClick={() => act(r.resellerId, "approve")}>Approve</button>
                  <button className="btn-secondary" style={{ fontSize: "0.72rem" }} onClick={() => act(r.resellerId, "needs_info")}>Ask for more</button>
                  <button className="btn-ghost" style={{ fontSize: "0.72rem" }} onClick={() => act(r.resellerId, "reject")}>Reject</button>
                </div>
              </>
            ) : null}
            <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap" }}>
              {r.status === "approved" ? <button className="btn-secondary" style={{ fontSize: "0.72rem" }} onClick={() => reveal(r.resellerId)}>Show full details for payout</button> : null}
              <button className="btn-ghost" style={{ fontSize: "0.72rem", color: "var(--red-400)" }} onClick={() => erase(r.resellerId)}>Erase</button>
            </div>
            {revealed?.id === r.resellerId ? (
              <div role="status" style={{ border: "1px solid var(--border-accent)", borderRadius: "var(--radius-md)", padding: "0.6rem", fontFamily: "monospace" }}>
                {revealed.holderName} · PAN {revealed.pan} · A/c {revealed.accountNumber} · {revealed.ifsc}
                <button className="btn-ghost" style={{ fontSize: "0.7rem", marginLeft: 8 }} onClick={() => setRevealed(null)}>Hide</button>
              </div>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}
