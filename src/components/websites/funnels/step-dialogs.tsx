"use client";

import { useEffect, useState } from "react";
import { STEP_LABEL, STEP_TYPES, type StepType } from "@/lib/websites/funnels/graph";
import { Modal } from "../modal";
import type { CanvasPage } from "./funnel-canvas";

const STEP_INFO: Record<StepType, { text: string; colour: string }> = {
  landing: { text: "First impression and main offer", colour: "#3B82F6" },
  optin: { text: "Capture a name and email", colour: "#8B5CF6" },
  sales: { text: "Pitch and checkout", colour: "#10B981" },
  upsell: { text: "Offer an upgrade after purchase", colour: "#F59E0B" },
  downsell: { text: "A lower-priced alternative", colour: "#F43F5E" },
  webinar: { text: "Registration and live event", colour: "#06B6D4" },
  thankyou: { text: "Confirmation and next steps", colour: "#22C55E" },
  page: { text: "A blank page", colour: "#64748B" },
};

const choice: React.CSSProperties = { display: "flex", gap: 10, alignItems: "center", width: "100%", textAlign: "left", padding: "0.7rem 0.8rem", borderRadius: 10, border: "1px solid var(--border)", background: "transparent", color: "var(--text-primary)", cursor: "pointer", font: "inherit" };
const sub: React.CSSProperties = { display: "block", fontSize: "0.75rem", color: "var(--text-muted)" };

/** The "+ Add page" button and its list of page types. */
export function AddPageMenu({ disabled, onPick }: { disabled: boolean; onPick: (t: StepType) => void }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [open]);
  return (
    <div style={{ position: "relative" }}>
      <button type="button" className="btn btn-primary" disabled={disabled} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>+ Add page</button>
      {open ? (
        <>
          <div aria-hidden onClick={() => setOpen(false)} style={{ position: "fixed", inset: 0, zIndex: 20 }} />
          <div role="menu" aria-label="Funnel pages" style={{ position: "absolute", top: "100%", left: 0, marginTop: 6, zIndex: 21, width: 280, maxHeight: "60vh", overflowY: "auto", padding: 6, borderRadius: 12, border: "1px solid var(--border)", background: "var(--bg-panel)", boxShadow: "0 12px 32px rgba(0,0,0,0.3)" }}>
            <div style={{ ...sub, fontWeight: 800, letterSpacing: "0.08em", padding: "4px 8px" }}>FUNNEL PAGES</div>
            {STEP_TYPES.map((t) => (
              <button key={t} type="button" role="menuitem" onClick={() => { setOpen(false); onPick(t); }} style={{ ...choice, border: "none", padding: "0.45rem 0.5rem" }}>
                <span aria-hidden style={{ width: 28, height: 28, borderRadius: 8, background: STEP_INFO[t].colour, flexShrink: 0 }} />
                <span><span style={{ display: "block", fontSize: "0.85rem", fontWeight: 600 }}>{STEP_LABEL[t]}</span><span style={sub}>{STEP_INFO[t].text}</span></span>
              </button>
            ))}
          </div>
        </>
      ) : null}
    </div>
  );
}

/** Create a new page for the step, or connect one the website already has. */
export function AddPageDialog({ stepType, free, busy, onCreate, onConnect, onClose }: {
  stepType: StepType; free: CanvasPage[]; busy: boolean; onCreate: () => void; onConnect: (pageId: string) => void; onClose: () => void;
}) {
  const [connecting, setConnecting] = useState(false);
  return (
    <Modal title={`Add ${STEP_LABEL[stepType]}`} onClose={onClose} footer={<>
      {connecting ? <button type="button" className="btn btn-secondary" onClick={() => setConnecting(false)}>Back</button> : null}
      <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
    </>}>
      <div style={{ display: "grid", gap: 8 }}>
        {connecting ? free.map((p) => (
          <button key={p.id} type="button" disabled={busy} style={choice} onClick={() => onConnect(p.id)}><span><b>{p.name}</b><span style={sub}>/{p.slug}</span></span></button>
        )) : (
          <>
            <p style={{ margin: 0, fontSize: "0.85rem", color: "var(--text-muted)" }}>Create a new page for this step, or connect a page that already exists on this website.</p>
            <button type="button" disabled={busy} style={choice} onClick={onCreate}><span><b>{busy ? "Creating page…" : "Create a new page"}</b><span style={sub}>A starter page will be added to the website, ready to edit.</span></span></button>
            <button type="button" disabled={busy || !free.length} style={{ ...choice, opacity: free.length ? 1 : 0.5 }} onClick={() => setConnecting(true)}><span><b>Connect an existing page</b><span style={sub}>{free.length ? "Link a page already built on this website." : "Every page of this website is already in the funnel."}</span></span></button>
          </>
        )}
      </div>
    </Modal>
  );
}

/** Add a split-test variant: a copy of the page with its own address. */
export function VariantDialog({ name, suggestion, busy, onCreate, onClose }: { name: string; suggestion: string; busy: boolean; onCreate: (slug: string) => void; onClose: () => void }) {
  const [slug, setSlug] = useState(suggestion);
  const clean = slug.trim().replace(/^\/+/, "").replace(/\.html?$/i, "");
  return (
    <Modal title="Split-test variant" onClose={onClose} footer={<>
      <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
      <button type="button" className="btn btn-primary" disabled={busy || clean.length < 1} onClick={() => onCreate(clean)}>{busy ? "Creating…" : "Create variant"}</button>
    </>}>
      <div style={{ display: "grid", gap: "0.8rem" }}>
        <p style={{ margin: 0, fontSize: "0.85rem", color: "var(--text-muted)" }}>Makes a copy of <strong>{name}</strong> to test against it. It is a page of its own: edit it separately, and change only what you want to compare. Visitors from the campaign link are shared between the page and its variants; the split window sets each one&apos;s share.</p>
        <div>
          <label htmlFor="var-slug" style={{ display: "block", fontSize: "0.78rem", fontWeight: 600, color: "var(--text-label)", marginBottom: "0.3rem" }}>Variant URL path</label>
          <input id="var-slug" autoFocus className="input" style={{ width: "100%", boxSizing: "border-box" }} maxLength={60} value={slug} onChange={(e) => setSlug(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && clean) onCreate(clean); }} />
          <span style={{ display: "block", marginTop: 4, fontSize: "0.75rem", color: "var(--text-muted)" }}>Each variant is served at its own address, so traffic can be split.</span>
        </div>
      </div>
    </Modal>
  );
}

/** Point a step at a different page of the website. */
export function RelinkDialog({ name, free, busy, onPick, onClose }: { name: string; free: CanvasPage[]; busy: boolean; onPick: (pageId: string) => void; onClose: () => void }) {
  return (
    <Modal title="Link a different page" onClose={onClose} footer={<button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>}>
      <div style={{ display: "grid", gap: 8 }}>
        <p style={{ margin: 0, fontSize: "0.85rem", color: "var(--text-muted)" }}>Choose the page this step should show instead of <strong>{name}</strong>. The old page stays on the website.</p>
        {free.length ? free.map((p) => (
          <button key={p.id} type="button" disabled={busy} style={choice} onClick={() => onPick(p.id)}><span><b>{p.name}</b><span style={sub}>/{p.slug}</span></span></button>
        )) : <p style={{ margin: 0, fontSize: "0.85rem" }}>Every page of this website is already a step. Add a page to the website first, then link it here.</p>}
      </div>
    </Modal>
  );
}

export function DeleteStepDialog({ name, busy, onDelete, onClose }: { name: string; busy: boolean; onDelete: (deletePage: boolean) => void; onClose: () => void }) {
  return (
    <Modal title="Delete step?" onClose={onClose} footer={<>
      <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
      <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => onDelete(false)}>Remove from funnel only</button>
      <button type="button" className="btn btn-primary" disabled={busy} style={{ background: "var(--danger, #EF4444)", borderColor: "var(--danger, #EF4444)" }} onClick={() => onDelete(true)}>Delete page too</button>
    </>}>
      <p style={{ margin: 0 }}>Keep the page <strong>{name}</strong> on the website, or delete it as well? Deleting the page can&apos;t be undone, and other funnels using it will show it as missing.</p>
    </Modal>
  );
}

export function QrDialog({ name, url, onClose }: { name: string; url: string; onClose: () => void }) {
  const [src, setSrc] = useState("");
  useEffect(() => {
    let off = false;
    if (url) void import("qrcode").then((m) => m.toDataURL(url, { margin: 1, width: 320 })).then((u) => { if (!off) setSrc(u); }).catch(() => undefined);
    return () => { off = true; };
  }, [url]);
  return (
    <Modal title={`QR code: ${name}`} onClose={onClose} footer={<>
      {src ? <a className="btn btn-primary" href={src} download={`${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-qr.png`}>Download PNG</a> : null}
      <button type="button" className="btn btn-secondary" onClick={onClose}>Close</button>
    </>}>
      {url ? (
        <div style={{ display: "grid", gap: 8, justifyItems: "center", textAlign: "center" }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {src ? <img src={src} alt={`QR code for ${url}`} width={240} height={240} style={{ borderRadius: 8, background: "#fff" }} /> : <p>Making the code…</p>}
          <code style={{ fontSize: "0.78rem", wordBreak: "break-all" }}>{url}</code>
        </div>
      ) : <p style={{ margin: 0 }}>This page isn&apos;t live yet. Publish the website, then the QR code will point to the page.</p>}
    </Modal>
  );
}
