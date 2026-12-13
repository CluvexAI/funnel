"use client";

// Pipelines > Publish: turns a pipeline into a public sign-up page (/join/<address>). Whoever fills it in becomes a lead in the pipeline's first stage.

import { useCallback, useEffect, useState } from "react";
import { FIELD_MODES, FORM_LIMITS, slugify, type FieldMode, type PipelineForm } from "@/lib/pipeline-forms/shared";
import { confirmDialog } from "@/components/ui/dialogs";

const card: React.CSSProperties = { background: "var(--bg-panel)", border: "1px solid var(--border)", borderRadius: 16 };
const muted: React.CSSProperties = { color: "var(--text-muted)", fontSize: "0.84rem", lineHeight: 1.6 };
const input: React.CSSProperties = { width: "100%", background: "var(--bg-hover, rgba(127,127,127,.1))", border: "1px solid var(--border)", borderRadius: 10, padding: "9px 11px", color: "var(--text-primary)", fontSize: "0.88rem" };
const label: React.CSSProperties = { fontSize: "0.7rem", letterSpacing: "0.06em", textTransform: "uppercase", color: "var(--text-muted)", fontWeight: 600, marginBottom: 6, display: "block" };

function Modal({ title, onClose, children, width = 640 }: { title: string; onClose: () => void; children: React.ReactNode; width?: number }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div role="dialog" aria-modal="true" aria-label={title} onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }} style={{ position: "fixed", inset: 0, zIndex: 80, background: "rgba(0,0,0,.6)", display: "grid", placeItems: "center", padding: 16, overflowY: "auto" }}>
      <div style={{ ...card, width: "100%", maxWidth: width, padding: "1.2rem 1.3rem", maxHeight: "calc(100dvh - 32px)", overflowY: "auto" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "0.9rem" }}>
          <h2 style={{ margin: 0, fontSize: "1.1rem" }}>{title}</h2>
          <button type="button" className="btn-secondary" aria-label="Close" onClick={onClose} style={{ padding: "2px 10px" }}>✕</button>
        </div>
        {children}
      </div>
    </div>
  );
}

const MODE_LABEL: Record<FieldMode, string> = { required: "Required", optional: "Optional", off: "Don't ask" };

async function call<T>(url: string, init?: RequestInit): Promise<{ ok: true; data: T } | { ok: false; error: string }> {
  try {
    const res = await fetch(url, { cache: "no-store", ...init, headers: init?.body ? { "Content-Type": "application/json" } : undefined });
    const j = (await res.json().catch(() => null)) as ({ ok?: boolean; error?: string } & T) | null;
    if (!res.ok || !j || j.ok === false) return { ok: false, error: j?.error ?? "Something went wrong. Try again." };
    return { ok: true, data: j as T };
  } catch { return { ok: false, error: "Could not reach the server. Check your connection and try again." }; }
}

export function PublishDialog({ pipelineId, pipelineName, firstStage, onClose, onChange }: { pipelineId: string; pipelineName: string; firstStage: string; onClose: () => void; onChange?: (published: boolean) => void }) {
  const [loaded, setLoaded] = useState(false);
  const [form, setForm] = useState<PipelineForm | null>(null);
  const [v, setV] = useState({ title: pipelineName, intro: "", buttonLabel: "Submit", successMessage: "Thank you! We will be in touch soon.", slug: "", consentText: "", email: "required" as FieldMode, phone: "optional" as FieldMode, message: "off" as FieldMode });
  const [origin, setOrigin] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [copied, setCopied] = useState(false);

  const fill = useCallback((f: PipelineForm) => setV({ title: f.title, intro: f.intro, buttonLabel: f.buttonLabel, successMessage: f.successMessage, slug: f.slug, consentText: f.consentText, email: f.fields.email, phone: f.fields.phone, message: f.fields.message }), []);

  useEffect(() => {
    setOrigin(window.location.origin);
    void call<{ form: PipelineForm | null; suggestedSlug: string }>(`/api/crm/forms/${encodeURIComponent(pipelineId)}?name=${encodeURIComponent(pipelineName)}`).then((r) => {
      if (!r.ok) setError(r.error);
      else if (r.data.form) { setForm(r.data.form); fill(r.data.form); }
      else setV((x) => ({ ...x, slug: r.data.suggestedSlug }));
      setLoaded(true);
    });
  }, [pipelineId, pipelineName, fill]);

  const save = async (published: boolean) => {
    setBusy(true); setError(""); setNote("");
    const r = await call<{ form: PipelineForm }>(`/api/crm/forms/${encodeURIComponent(pipelineId)}`, {
      method: "PUT",
      body: JSON.stringify({ pipelineName, title: v.title, intro: v.intro, buttonLabel: v.buttonLabel, successMessage: v.successMessage, slug: v.slug, consentText: v.consentText, published, fields: { email: v.email, phone: v.phone, message: v.message } }),
    });
    setBusy(false);
    if (!r.ok) { setError(r.error); return; }
    setForm(r.data.form); fill(r.data.form);
    setNote(published ? "Your page is live." : "Your page is offline. Nobody can open it until you publish again.");
    onChange?.(published);
  };

  const remove = async () => {
    if (!(await confirmDialog("Delete this page? Its address stops working. Leads that already came in stay in the pipeline."))) return;
    setBusy(true); setError("");
    const r = await call<object>(`/api/crm/forms/${encodeURIComponent(pipelineId)}`, { method: "DELETE" });
    setBusy(false);
    if (!r.ok) { setError(r.error); return; }
    setForm(null); setNote("The page was deleted.");
    onChange?.(false);
    const s = await call<{ suggestedSlug: string }>(`/api/crm/forms/${encodeURIComponent(pipelineId)}?name=${encodeURIComponent(pipelineName)}`);
    if (s.ok) setV((x) => ({ ...x, slug: s.data.suggestedSlug }));
  };

  const url = form ? `${origin}/join/${form.slug}` : "";
  const copy = async () => { try { await navigator.clipboard.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { setError("Copy did not work. Select the link and copy it."); } };
  const mode = (id: string, name: string, key: "email" | "phone" | "message") => (
    <div><label htmlFor={id} style={label}>{name}</label><select id={id} value={v[key]} onChange={(e) => setV({ ...v, [key]: e.target.value as FieldMode })} style={input}>{FIELD_MODES.map((m) => <option key={m} value={m}>{MODE_LABEL[m]}</option>)}</select></div>
  );

  return (
    <Modal title={`Publish ${pipelineName}`} onClose={onClose} width={620}>
      {!loaded ? <p style={muted}>Loading…</p> : (
        <div style={{ display: "grid", gap: 12 }}>
          <p style={{ ...muted, margin: 0 }}>Share a public page where people can sign up. Each person who does becomes a new lead in the first stage of this pipeline{firstStage ? <> (<b>{firstStage}</b>)</> : null}.</p>

          {form ? (
            <div style={{ ...card, padding: "0.8rem 1rem", display: "grid", gap: 6 }} data-testid="publish-status">
              <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                <b style={{ color: form.published ? "#22C55E" : "#EAB308" }}>{form.published ? "● Live" : "● Offline"}</b>
                <span style={muted}>{form.submissions} lead{form.submissions === 1 ? "" : "s"} so far</span>
              </div>
              {form.published ? (
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                  <input readOnly aria-label="Page link" value={url} onFocus={(e) => e.currentTarget.select()} style={{ ...input, flex: 1, minWidth: 200 }} />
                  <button type="button" className="btn-secondary" onClick={() => void copy()}>{copied ? "Copied" : "Copy link"}</button>
                  <a className="btn-secondary" href={url} target="_blank" rel="noopener noreferrer" style={{ textDecoration: "none" }}>Open</a>
                </div>
              ) : null}
            </div>
          ) : null}

          <div><label htmlFor="pf-title" style={label}>Page title</label><input id="pf-title" value={v.title} maxLength={FORM_LIMITS.title} onChange={(e) => setV({ ...v, title: e.target.value })} style={input} /></div>
          <div><label htmlFor="pf-intro" style={label}>Short introduction (optional)</label><textarea id="pf-intro" rows={3} value={v.intro} maxLength={FORM_LIMITS.intro} onChange={(e) => setV({ ...v, intro: e.target.value })} style={{ ...input, resize: "vertical" }} /></div>
          <div style={{ display: "grid", gap: 10, gridTemplateColumns: "repeat(auto-fit,minmax(150px,1fr))" }}>
            <div><label style={label}>Name</label><input value="Required" disabled aria-label="Name field" style={input} /></div>
            {mode("pf-email", "Email", "email")}
            {mode("pf-phone", "Phone", "phone")}
            {mode("pf-msg", "Message", "message")}
          </div>
          <div style={{ display: "grid", gap: 10, gridTemplateColumns: "repeat(auto-fit,minmax(220px,1fr))" }}>
            <div><label htmlFor="pf-btn" style={label}>Button text</label><input id="pf-btn" value={v.buttonLabel} maxLength={FORM_LIMITS.button} onChange={(e) => setV({ ...v, buttonLabel: e.target.value })} style={input} /></div>
            <div><label htmlFor="pf-ok" style={label}>Thank-you message</label><input id="pf-ok" value={v.successMessage} maxLength={FORM_LIMITS.success} onChange={(e) => setV({ ...v, successMessage: e.target.value })} style={input} /></div>
          </div>
          <div><label htmlFor="pf-consent" style={label}>Consent text (optional)</label><input id="pf-consent" value={v.consentText} maxLength={FORM_LIMITS.consent} placeholder="I agree to be contacted about my enquiry." onChange={(e) => setV({ ...v, consentText: e.target.value })} style={input} /><div style={{ ...muted, fontSize: "0.74rem", marginTop: 3 }}>If you add text, people must tick a box before they can send, and their consent is saved with the lead.</div></div>
          <div>
            <label htmlFor="pf-slug" style={label}>Page address</label>
            <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
              <span style={muted}>{origin}/join/</span>
              <input id="pf-slug" value={v.slug} maxLength={FORM_LIMITS.slug} onChange={(e) => setV({ ...v, slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "-") })} onBlur={() => setV((x) => ({ ...x, slug: slugify(x.slug) }))} style={{ ...input, flex: 1, minWidth: 160 }} />
            </div>
          </div>

          {error ? <p role="alert" style={{ color: "#EF4444", fontSize: "0.86rem", margin: 0 }}>{error}</p> : null}
          {note ? <p role="status" style={{ ...muted, margin: 0 }}>{note}</p> : null}
          <div style={{ display: "flex", gap: 8, justifyContent: "space-between", flexWrap: "wrap", marginTop: 4 }}>
            <div style={{ display: "flex", gap: 8 }}>
              {form ? <button type="button" className="btn-secondary" disabled={busy} onClick={() => void remove()}>Delete page</button> : null}
              {form?.published ? <button type="button" className="btn-secondary" disabled={busy} onClick={() => void save(false)}>Unpublish</button> : null}
            </div>
            <div style={{ display: "flex", gap: 8 }}>
              <button type="button" className="btn-secondary" onClick={onClose}>Close</button>
              <button type="button" className="btn-primary" disabled={busy || !v.title.trim() || !v.slug.trim()} onClick={() => void save(true)}>{busy ? "Saving…" : form?.published ? "Save changes" : "Publish"}</button>
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
}
