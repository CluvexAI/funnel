// Content Studio — Brand Profile (plan §8, §13). Voice, audience, guardrails
// (banned topics/claims used by the Policy Guard), hashtags, CTA defaults, languages,
// and the learnings written back by the analytics loop.

"use client";

import { useState } from "react";
import { toast } from "@/components/pipeline/ui";
import type { StudioSnapshot } from "./types";
import { saveBrandProfile } from "./api";

function ListField({
  label,
  hint,
  values,
  onChange,
  placeholder,
}: {
  label: string;
  hint: string;
  values: string[];
  onChange: (next: string[]) => void;
  placeholder: string;
}) {
  const [draft, setDraft] = useState("");
  return (
    <div style={{ display: "grid", gap: "0.35rem" }}>
      <label style={{ fontSize: "0.78rem", fontWeight: 600 }}>
        {label}
        <div style={{ fontWeight: 400, color: "var(--text-muted)", fontSize: "0.7rem" }}>{hint}</div>
      </label>
      <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap" }}>
        {values.map((v) => (
          <span key={v} className="badge badge-neutral" style={{ cursor: "pointer" }} onClick={() => onChange(values.filter((x) => x !== v))} title="Click to remove">
            {v} ✕
          </span>
        ))}
      </div>
      <div style={{ display: "flex", gap: "0.4rem" }}>
        <input
          className="input"
          value={draft}
          placeholder={placeholder}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && draft.trim()) {
              e.preventDefault();
              onChange([...values, draft.trim()]);
              setDraft("");
            }
          }}
        />
        <button
          className="btn-secondary"
          onClick={() => {
            if (draft.trim()) {
              onChange([...values, draft.trim()]);
              setDraft("");
            }
          }}
        >
          Add
        </button>
      </div>
    </div>
  );
}

export function BrandProfileView({
  portalId,
  snapshot,
  refresh,
}: {
  portalId: string;
  snapshot: StudioSnapshot;
  refresh: () => Promise<void>;
}) {
  const [form, setForm] = useState({ ...snapshot.brandProfile });
  const [busy, setBusy] = useState(false);

  async function save() {
    setBusy(true);
    try {
      await saveBrandProfile(portalId, form);
      toast("Brand profile saved — the Policy Guard uses it from now on.", "success");
      await refresh();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Save failed.", "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: "1rem" }}>
      <div className="card" style={{ padding: "1.1rem", display: "grid", gap: "0.8rem" }}>
        <h3 style={{ fontWeight: 700, fontSize: "0.95rem" }}>Voice & audience</h3>
        <label style={{ fontSize: "0.78rem", fontWeight: 600 }}>
          Industry
          <input className="input" value={form.industry} onChange={(e) => setForm({ ...form, industry: e.target.value })} placeholder="e.g. family dental clinic" style={{ display: "block", marginTop: "0.3rem" }} />
        </label>
        <label style={{ fontSize: "0.78rem", fontWeight: 600 }}>
          Audience
          <input className="input" value={form.audience} onChange={(e) => setForm({ ...form, audience: e.target.value })} placeholder="e.g. young families in Berlin" style={{ display: "block", marginTop: "0.3rem" }} />
        </label>
        <label style={{ fontSize: "0.78rem", fontWeight: 600 }}>
          Voice
          <textarea className="input" value={form.voice} onChange={(e) => setForm({ ...form, voice: e.target.value })} rows={3} placeholder="e.g. warm, practical, no jargon; second person; light humor" style={{ display: "block", marginTop: "0.3rem" }} />
        </label>
        <ListField
          label="Default hashtags"
          hint="Injected into Instagram drafts and offered on other platforms."
          values={form.hashtags}
          onChange={(hashtags) => setForm({ ...form, hashtags })}
          placeholder="#yourbrand"
        />
        <ListField
          label="CTA defaults"
          hint="First entry is used as the default call-to-action; GBP uses its CTA button list."
          values={form.ctaDefaults}
          onChange={(ctaDefaults) => setForm({ ...form, ctaDefaults })}
          placeholder="e.g. Book a free consult"
        />
        <ListField
          label="Languages"
          hint="Used in research and generation prompts."
          values={form.languages}
          onChange={(languages) => setForm({ ...form, languages })}
          placeholder="en"
        />
      </div>

      <div className="card" style={{ padding: "1.1rem", display: "grid", gap: "0.8rem", alignContent: "start" }}>
        <h3 style={{ fontWeight: 700, fontSize: "0.95rem" }}>Guardrails (Policy Guard)</h3>
        <div style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>
          Failing drafts land in pending_approval with the reason — never straight to publish. The guard runs again before every publish.
        </div>
        <ListField
          label="Banned topics"
          hint="Any caption/hashtag containing these is blocked (e.g. competitors, political topics)."
          values={form.bannedTopics}
          onChange={(bannedTopics) => setForm({ ...form, bannedTopics })}
          placeholder="e.g. politics"
        />
        <ListField
          label="Banned claims"
          hint="Claims that must never appear (e.g. medical guarantees, price promises)."
          values={form.bannedClaims}
          onChange={(bannedClaims) => setForm({ ...form, bannedClaims })}
          placeholder="e.g. guaranteed results"
        />
        <button className="btn-primary" onClick={save} disabled={busy} style={{ justifySelf: "start" }}>
          {busy ? "Saving…" : "Save brand profile"}
        </button>
      </div>

      <div className="card" style={{ padding: "1.1rem", display: "grid", gap: "0.6rem", alignContent: "start" }}>
        <h3 style={{ fontWeight: 700, fontSize: "0.95rem" }}>Learnings (feedback loop)</h3>
        <div style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>
          Written weekly from performance data and fed into the next research and generation prompts (plan §11).
        </div>
        {form.learnings.length === 0 ? (
          <div style={{ color: "var(--text-muted)", fontSize: "0.8rem" }}>No learnings yet — they appear after published posts collect metrics.</div>
        ) : (
          form.learnings.map((l, i) => (
            <div key={i} style={{ fontSize: "0.78rem", color: "var(--text-secondary)", borderLeft: "3px solid var(--accent)", paddingLeft: "0.6rem" }}>
              {l.text}
            </div>
          ))
        )}
      </div>
    </div>
  );
}
