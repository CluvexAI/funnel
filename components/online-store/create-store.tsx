"use client";

// Create an Online Store: (1) name, what it sells, city → (2) choose a template → (3) business details with the WhatsApp number that
// receives the orders. One request builds the store (no credits, no access code, no emails, no long build) and it opens on Your Store.
import { useEffect, useMemo, useRef, useState } from "react";
import { Field, Modal } from "@/components/pipeline/ui";
import { listSnapshots, type SnapshotPublic } from "@/components/client-portals/api";
import type { PortalCard } from "@/lib/client-portals/types";
import { COUNTRY_DIAL, defaultDialFor, joinPhone } from "@/lib/phone";

// The template grid keeps its rows at their natural height (gridAutoRows: max-content) and scrolls: with a height limit and cards that hide
// overflow, the browser would otherwise squash every card into a thin line.
const newKey = () => `os-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

export function CreateStoreFlow({ onClose, onCreated }: { onClose: () => void; onCreated: (store: PortalCard) => void }) {
  const [step, setStep] = useState(0);
  const [storeName, setStoreName] = useState("");
  const [sells, setSells] = useState("");
  const [city, setCity] = useState("");
  const [snapshots, setSnapshots] = useState<SnapshotPublic[] | null>(null);
  const [query, setQuery] = useState("");
  const [snapshotId, setSnapshotId] = useState("snap_blank");
  const [dial, setDial] = useState(defaultDialFor("INR"));
  const [number, setNumber] = useState("");
  const [ownerName, setOwnerName] = useState("");
  const [email, setEmail] = useState("");
  const [address, setAddress] = useState("");
  const [starter, setStarter] = useState(true); // start with products: prepared from what the shop sells, else the template's samples
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const key = useRef(newKey());

  useEffect(() => {
    let live = true;
    listSnapshots("system", "").then((r) => { if (live) setSnapshots(r.snapshots); }).catch(() => { if (live) setSnapshots([]); });
    return () => { live = false; };
  }, []);
  // The seller owns the shop: their own name and email fill the contact details.
  useEffect(() => {
    let live = true;
    fetch("/api/auth/me", { cache: "no-store" }).then((r) => r.json()).then((d: { user?: { name?: string; email?: string } | null }) => {
      if (!live || !d.user) return;
      setOwnerName((x) => x || d.user?.name || "");
      setEmail((x) => x || d.user?.email || "");
    }).catch(() => undefined);
    return () => { live = false; };
  }, []);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (snapshots ?? []).filter((s) => !q || s.name.toLowerCase().includes(q) || s.category.toLowerCase().includes(q));
  }, [snapshots, query]);

  const whatsapp = joinPhone(dial, number);

  const create = async () => {
    setError("");
    if (!storeName.trim()) { setStep(0); return setError("Give the store a name."); }
    if (!whatsapp) return setError("Enter the WhatsApp number that receives the orders, with its country code.");
    if (!ownerName.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return setError("Your name and a valid email are required.");
    setBusy(true);
    try {
      const res = await fetch("/api/online-store", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ snapshotId, storeName, sells, city, address, whatsapp, ownerName, email, starterProducts: starter, idempotencyKey: key.current }),
      });
      const d = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string; store?: PortalCard };
      if (!res.ok || !d.ok || !d.store) { setBusy(false); key.current = newKey(); return setError(d.error ?? "Couldn't create the store."); }
      onCreated(d.store);
    } catch {
      setBusy(false);
      setError("Couldn't reach the server. Check your connection.");
    }
  };

  const next = () => { setError(""); if (step === 0) { if (!storeName.trim()) return setError("Give the store a name."); } setStep(step + 1); };

  const footer = (
    <>
      {step === 0 ? <button type="button" className="btn-secondary" style={{ fontSize: "0.82rem" }} onClick={onClose}>Cancel</button> : <button type="button" className="btn-secondary" style={{ fontSize: "0.82rem" }} onClick={() => { setError(""); setStep(step - 1); }} disabled={busy}>Back</button>}
      {step < 2
        ? <button type="button" className="btn-primary" style={{ fontSize: "0.82rem" }} disabled={step === 0 && !storeName.trim()} onClick={next}>{step === 0 ? "Create store" : "Continue"}</button>
        : <button type="button" className="btn-primary" style={{ fontSize: "0.82rem" }} disabled={busy} onClick={() => void create()}>{busy ? (starter ? "Preparing your shop…" : "Creating…") : "Create store"}</button>}
    </>
  );

  return (
    <Modal
      id="create-online-store"
      title={step === 0 ? "Create a new store" : step === 1 ? "Choose a template" : "Business details"}
      subtitle={step === 0 ? "We'll set up a ready-made shop you can edit straight away." : `Step ${step + 1} of 3 · New Online Store`}
      onClose={onClose} width={step === 1 ? 960 : 520} maxHeight={step === 1 ? "94vh" : undefined} footer={footer}
    >
      {step === 0 ? (
        <form onSubmit={(e) => { e.preventDefault(); next(); }} style={{ display: "grid", gap: "0.9rem" }}>
          <Field label="Store name" htmlFor="os-name"><input id="os-name" className="input" value={storeName} maxLength={80} placeholder="Sharma Sweets" autoFocus onChange={(e) => setStoreName(e.target.value)} /></Field>
          <Field label="What does it sell? (optional)" htmlFor="os-sells"><input id="os-sells" className="input" value={sells} maxLength={80} placeholder="Sweets, clothing, salon..." onChange={(e) => setSells(e.target.value)} /></Field>
          <Field label="City (optional)" htmlFor="os-city"><input id="os-city" className="input" value={city} maxLength={60} placeholder="Pune" onChange={(e) => setCity(e.target.value)} /></Field>
          <button type="submit" hidden aria-hidden="true" tabIndex={-1} />
        </form>
      ) : null}

      {step === 1 ? (
        <div style={{ display: "grid", gap: "0.8rem" }}>
          <input className="input" aria-label="Search templates" placeholder="Search templates…" value={query} onChange={(e) => setQuery(e.target.value)} />
          {snapshots === null ? <p style={{ color: "var(--text-muted)" }}>Loading templates…</p> : (
            <div style={{ display: "grid", gap: "0.8rem", gridTemplateColumns: "repeat(auto-fill, minmax(170px, 1fr))", gridAutoRows: "max-content", alignContent: "start", maxHeight: "58vh", overflowY: "auto", paddingRight: 4 }}>
              {shown.map((s) => (
                <button key={s.id} type="button" aria-pressed={snapshotId === s.id} onClick={() => setSnapshotId(s.id)}
                  style={{ textAlign: "left", padding: 0, borderRadius: 14, overflow: "hidden", minHeight: 170, display: "block", cursor: "pointer", background: "var(--bg-panel)", color: "inherit", border: snapshotId === s.id ? "2px solid var(--accent)" : "1px solid var(--border)" }}>
                  <div style={{ height: 110, background: "var(--bg-hover)", display: "grid", placeItems: "center", fontSize: "2rem" }}>
                    {s.thumbnailUrl ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={s.thumbnailUrl} alt="" loading="lazy" style={{ width: "100%", height: "100%", objectFit: "cover" }} /> : <span aria-hidden>{s.icon || "🛍️"}</span>}
                  </div>
                  <div style={{ padding: "0.55rem 0.65rem" }}>
                    <b style={{ fontSize: "0.82rem", display: "block", overflowWrap: "anywhere" }}>{s.id === "snap_blank" ? "Blank store" : s.name}</b>
                    <span style={{ fontSize: "0.7rem", color: "var(--text-muted)" }}>{s.category}</span>
                  </div>
                </button>
              ))}
              {!shown.length ? <p style={{ color: "var(--text-muted)", gridColumn: "1 / -1" }}>No templates match.</p> : null}
            </div>
          )}
        </div>
      ) : null}

      {step === 2 ? (
        <div style={{ display: "grid", gap: "0.85rem" }}>
          <Field label="Store name" htmlFor="os-d-name"><input id="os-d-name" className="input" value={storeName} maxLength={80} onChange={(e) => setStoreName(e.target.value)} /></Field>
          <Field label="WhatsApp number for orders *" hint="Customers order from your shop and each order arrives on this WhatsApp number.">
            <div style={{ display: "flex", gap: 8 }}>
              <select className="input" style={{ width: 150, flexShrink: 0 }} aria-label="Country code" value={dial} onChange={(e) => setDial(e.target.value)}>
                {COUNTRY_DIAL.map(([country, code]) => <option key={country} value={code}>{country} +{code}</option>)}
              </select>
              <input className="input" aria-label="WhatsApp number" type="tel" inputMode="tel" placeholder="98765 43210" value={number} onChange={(e) => setNumber(e.target.value)} />
            </div>
          </Field>
          <Field label="Your name" htmlFor="os-d-owner"><input id="os-d-owner" className="input" value={ownerName} maxLength={120} onChange={(e) => setOwnerName(e.target.value)} /></Field>
          <Field label="Email" htmlFor="os-d-email"><input id="os-d-email" className="input" type="email" value={email} maxLength={200} onChange={(e) => setEmail(e.target.value)} /></Field>
          <label style={{ display: "flex", gap: 8, alignItems: "flex-start", fontSize: "0.82rem", cursor: "pointer" }}>
            <input type="checkbox" checked={starter} onChange={(e) => setStarter(e.target.checked)} style={{ marginTop: 3 }} />
            <span><b>Add starter products and categories for my shop</b><span style={{ display: "block", fontSize: "0.74rem", color: "var(--text-muted)" }}>We look up your business and prepare products with photos, prices and categories from what you sell{sells.trim() ? ` (${sells.trim()})` : ""}. Edit, delete or replace them in Store Studio → Products.</span></span>
          </label>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.8rem" }}>
            <Field label="City" htmlFor="os-d-city"><input id="os-d-city" className="input" value={city} maxLength={60} onChange={(e) => setCity(e.target.value)} /></Field>
            <Field label="Address (optional)" htmlFor="os-d-addr"><input id="os-d-addr" className="input" value={address} maxLength={240} onChange={(e) => setAddress(e.target.value)} /></Field>
          </div>
        </div>
      ) : null}

      {busy && starter ? <div role="status" style={{ color: "var(--text-muted)", fontSize: "0.78rem", marginTop: "0.7rem" }}>Looking up your business and preparing products. This can take up to a minute.</div> : null}
      {error ? <div role="alert" style={{ color: "var(--red-400)", fontSize: "0.82rem", marginTop: "0.7rem" }}>{error}</div> : null}
    </Modal>
  );
}
