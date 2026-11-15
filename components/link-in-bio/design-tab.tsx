"use client";

// The Design tab: the Profile card (logo and its Shown toggle, brand name and its toggle, bio, logo size) and the accent colour row.

import { useState } from "react";
import { toast } from "@/components/pipeline/ui";
import { uploadFile } from "@/components/courses/upload";
import { LOGO_MAX, LOGO_MIN, MAX_BIO, safeAccent } from "@/lib/link-in-bio/shared";
import { templateByKey } from "@/lib/link-in-bio/templates";

export interface DesignDraft { name: string; bio: string; avatarUrl: string; template: string; accent: string; logoSize: number; showLogo: boolean; showName: boolean }

/** The ten swatches from the reference design. */
const SWATCHES = ["#8b5cf6", "#ec4899", "#f43f5e", "#f97316", "#eab308", "#10b981", "#06b6d4", "#3b82f6", "#a855f7", "#111827"];

function Toggle({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={`${label}: ${on ? "shown" : "hidden"}`} onClick={() => onChange(!on)} className={on ? "badge badge-success" : "badge badge-neutral"} style={{ cursor: "pointer", fontSize: "0.68rem", border: 0 }}>
      {on ? "👁 Shown" : "Hidden"}
    </button>
  );
}

export function DesignTab({ draft, onChange }: { draft: DesignDraft; onChange: (patch: Partial<DesignDraft>) => void }) {
  const [busy, setBusy] = useState(false);
  const tpl = templateByKey(draft.template);
  const current = safeAccent(draft.accent) || tpl.palette.accent;

  const upload = async (f: File | undefined) => {
    if (!f) return;
    setBusy(true);
    try { onChange({ avatarUrl: await uploadFile(f, "image") }); } catch (e) { toast(e instanceof Error ? e.message : "Could not upload that picture.", "error"); } finally { setBusy(false); }
  };

  return (
    <div style={{ display: "grid", gap: "1.2rem" }}>
      <section>
        <h3 style={{ margin: "0 0 0.5rem", fontSize: "0.72rem", letterSpacing: "0.08em", color: "var(--text-muted)" }}>PROFILE</h3>
        <div className="card" style={{ display: "grid", gap: "0.9rem" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "0.8rem" }}>
            {draft.avatarUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={draft.avatarUrl} alt="" width={56} height={56} style={{ objectFit: "cover", borderRadius: 14, border: "1px solid var(--border)", flex: "none" }} />
            ) : <div aria-hidden="true" style={{ width: 56, height: 56, borderRadius: 14, background: "var(--accent-glow)", display: "grid", placeItems: "center", fontSize: "1.3rem", flex: "none" }}>🖼</div>}
            <div style={{ flex: 1, minWidth: 0 }}>
              <b style={{ fontSize: "0.86rem" }}>Logo / profile picture</b>
              <div style={{ marginTop: 6 }}>
                <label className="btn-secondary" style={{ fontSize: "0.76rem", cursor: "pointer" }}>{busy ? "Uploading…" : "⬆ Upload image"}<input type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden disabled={busy} onChange={(e) => void upload(e.target.files?.[0])} /></label>
                {draft.avatarUrl ? <button type="button" className="btn-ghost" style={{ fontSize: "0.72rem", marginLeft: 6 }} onClick={() => onChange({ avatarUrl: "" })}>Remove</button> : null}
              </div>
            </div>
            <Toggle on={draft.showLogo} onChange={(v) => onChange({ showLogo: v })} label="Logo" />
          </div>

          <div>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 5 }}>
              <label htmlFor="bio-brand" style={{ fontSize: "0.78rem", fontWeight: 600, color: "var(--text-secondary)" }}>👤 Brand name</label>
              <Toggle on={draft.showName} onChange={(v) => onChange({ showName: v })} label="Brand name" />
            </div>
            <input id="bio-brand" className="input" maxLength={80} value={draft.name} onChange={(e) => onChange({ name: e.target.value })} />
          </div>

          <div>
            <label htmlFor="bio-bio" style={{ display: "block", fontSize: "0.78rem", fontWeight: 600, color: "var(--text-secondary)", marginBottom: 5 }}>Bio</label>
            <textarea id="bio-bio" className="input" rows={2} maxLength={MAX_BIO} placeholder="A short line about you" value={draft.bio} onChange={(e) => onChange({ bio: e.target.value })} />
            <div style={{ textAlign: "right", fontSize: "0.68rem", color: "var(--text-muted)" }}>{draft.bio.length}/{MAX_BIO}</div>
          </div>

          <div>
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.78rem", fontWeight: 600, color: "var(--text-secondary)" }}>
              <label htmlFor="bio-logo-size">Logo size</label><span style={{ color: "var(--accent-light)" }}>{draft.logoSize}px</span>
            </div>
            <input id="bio-logo-size" type="range" min={LOGO_MIN} max={LOGO_MAX} step={2} value={draft.logoSize} onChange={(e) => onChange({ logoSize: Number(e.target.value) })} style={{ width: "100%" }} />
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.66rem", color: "var(--text-muted)" }}><span>Small</span><span>Large</span></div>
          </div>
        </div>
      </section>

      <section>
        <h3 style={{ margin: "0 0 0.5rem", fontSize: "0.72rem", letterSpacing: "0.08em", color: "var(--text-muted)" }}>ACCENT COLOR</h3>
        <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", alignItems: "center" }} role="group" aria-label="Accent colour">
          {SWATCHES.map((c) => (
            <button key={c} type="button" aria-label={`Accent ${c}`} aria-pressed={current === c} onClick={() => onChange({ accent: c })} style={{ width: 30, height: 30, borderRadius: 99, background: c, border: current === c ? "2px solid var(--text-primary)" : "2px solid transparent", outline: "1px solid var(--border)", cursor: "pointer", padding: 0 }} />
          ))}
          <label title="Pick any colour" style={{ position: "relative", width: 30, height: 30, borderRadius: 99, background: "conic-gradient(red, yellow, lime, aqua, blue, magenta, red)", cursor: "pointer", display: "block" }}>
            <input type="color" aria-label="Custom accent colour" value={current} onChange={(e) => onChange({ accent: safeAccent(e.target.value) })} style={{ position: "absolute", inset: 0, opacity: 0, cursor: "pointer", width: "100%", height: "100%" }} />
          </label>
          {draft.accent ? <button type="button" className="btn-ghost" style={{ fontSize: "0.72rem" }} onClick={() => onChange({ accent: "" })}>Use the template&apos;s colour</button> : null}
        </div>
      </section>

      <div className="card" style={{ fontSize: "0.8rem", color: "var(--text-secondary)", display: "flex", gap: "0.5rem", alignItems: "center" }}>
        <span aria-hidden="true">▦</span> Pick a template from the panel on the left to change your page style.
      </div>
    </div>
  );
}
