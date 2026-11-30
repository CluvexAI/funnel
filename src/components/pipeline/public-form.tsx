"use client";

// The public sign-up page of a published pipeline (/join/[slug]). The visitor's answers go to /api/pf/[slug]/submit, which checks them again and files the lead in the pipeline.

import { useState } from "react";
import type { PublicForm } from "@/lib/pipeline-forms/shared";

const card: React.CSSProperties = { width: "100%", maxWidth: 480, background: "var(--bg-panel, #15151c)", border: "1px solid var(--border, rgba(127,127,127,.25))", borderRadius: 18, padding: "1.6rem 1.5rem", color: "var(--text-primary, #fff)" };
const field: React.CSSProperties = { width: "100%", background: "var(--bg-hover, rgba(127,127,127,.1))", border: "1px solid var(--border, rgba(127,127,127,.25))", borderRadius: 10, padding: "10px 12px", color: "var(--text-primary, #fff)", fontSize: "0.95rem" };
const lab: React.CSSProperties = { display: "block", fontSize: "0.78rem", fontWeight: 600, marginBottom: 5, color: "var(--text-secondary, #bbb)" };

export function PublicPipelineForm({ form }: { form: PublicForm }) {
  const [v, setV] = useState({ name: "", email: "", phone: "", message: "", website: "" });
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState<string | null>(null);
  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setV((x) => ({ ...x, [k]: e.target.value }));
  const mark = (m: string) => (m === "required" ? " *" : m === "optional" ? " (optional)" : "");

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setError("");
    try {
      const res = await fetch(`/api/pf/${encodeURIComponent(form.slug)}/submit`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...v, consent }) });
      const j = (await res.json().catch(() => null)) as { ok?: boolean; error?: string; message?: string } | null;
      if (!res.ok || !j || j.ok === false) setError(j?.error ?? "Something went wrong. Please try again.");
      else setSent(j.message ?? form.successMessage);
    } catch { setError("We could not reach the server. Check your connection and try again."); }
    setBusy(false);
  };

  if (sent !== null) {
    return (
      <div style={{ ...card, textAlign: "center" }} role="status">
        <div style={{ fontSize: "2rem" }} aria-hidden="true">✓</div>
        <h1 style={{ margin: "0.4rem 0", fontSize: "1.3rem" }}>{form.title}</h1>
        <p style={{ margin: 0, color: "var(--text-secondary, #bbb)", lineHeight: 1.6 }}>{sent}</p>
      </div>
    );
  }
  return (
    <form onSubmit={(e) => void submit(e)} style={{ ...card, display: "grid", gap: 14 }} noValidate>
      <div>
        <h1 style={{ margin: 0, fontSize: "1.45rem", lineHeight: 1.25 }}>{form.title}</h1>
        {form.intro ? <p style={{ margin: "0.5rem 0 0", color: "var(--text-secondary, #bbb)", lineHeight: 1.6, whiteSpace: "pre-line" }}>{form.intro}</p> : null}
      </div>
      <div><label htmlFor="pf-name" style={lab}>Your name *</label><input id="pf-name" value={v.name} onChange={set("name")} maxLength={120} autoComplete="name" required style={field} /></div>
      {form.fields.email !== "off" ? <div><label htmlFor="pf-email" style={lab}>Email{mark(form.fields.email)}</label><input id="pf-email" type="email" value={v.email} onChange={set("email")} maxLength={200} autoComplete="email" style={field} /></div> : null}
      {form.fields.phone !== "off" ? <div><label htmlFor="pf-phone" style={lab}>Phone{mark(form.fields.phone)}</label><input id="pf-phone" type="tel" value={v.phone} onChange={set("phone")} maxLength={40} autoComplete="tel" style={field} /></div> : null}
      {form.fields.message !== "off" ? <div><label htmlFor="pf-msg" style={lab}>Message{mark(form.fields.message)}</label><textarea id="pf-msg" rows={4} value={v.message} onChange={set("message")} maxLength={2000} style={{ ...field, resize: "vertical" }} /></div> : null}
      {/* Hidden from people; a bot that fills it is dropped by the server. */}
      <div aria-hidden="true" style={{ position: "absolute", left: "-9999px", height: 0, overflow: "hidden" }}>
        <label>Website<input tabIndex={-1} autoComplete="off" value={v.website} onChange={set("website")} /></label>
      </div>
      {form.consentText ? (
        <label style={{ display: "flex", gap: 8, alignItems: "flex-start", fontSize: "0.82rem", color: "var(--text-secondary, #bbb)", lineHeight: 1.5 }}>
          <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} style={{ marginTop: 3 }} /> <span>{form.consentText}</span>
        </label>
      ) : null}
      {error ? <p role="alert" style={{ margin: 0, color: "#EF4444", fontSize: "0.88rem" }}>{error}</p> : null}
      <button type="submit" className="btn-primary" disabled={busy || !v.name.trim()} style={{ padding: "11px 16px", fontSize: "0.95rem" }}>{busy ? "Sending…" : form.buttonLabel}</button>
    </form>
  );
}
