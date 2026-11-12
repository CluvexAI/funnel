// Content Studio — Settings (plan §9, §10, §12). Autonomy level (per client and per
// platform), research cadence + budget, posting frequency, time windows, timezone
// handling, alert channel, and the security/audit status.

"use client";

import { useState } from "react";
import { toast } from "@/components/pipeline/ui";
import type { AutonomyLevel, Platform, StudioSnapshot } from "./types";
import { saveSettings } from "./api";

const AUTONOMY_HELP: Record<AutonomyLevel, string> = {
  draft_only: "AI drafts only — nothing publishes without explicit scheduling.",
  approve_then_publish: "Every variant needs owner approval, then publishing is automatic (recommended default).",
  autonomous: "Approved-by-policy drafts publish within guardrails without per-item approval.",
};

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function SettingsView({
  portalId,
  snapshot,
  refresh,
}: {
  portalId: string;
  snapshot: StudioSnapshot;
  refresh: () => Promise<void>;
}) {
  const [form, setForm] = useState({ ...snapshot.settings });
  const [busy, setBusy] = useState(false);

  async function save() {
    setBusy(true);
    try {
      await saveSettings(portalId, form);
      toast("Settings saved.", "success");
      await refresh();
    } catch (e) {
      toast(e instanceof Error ? e.message : "Save failed.", "error");
    } finally {
      setBusy(false);
    }
  }

  function toggleDay(d: number) {
    setForm((f) => ({
      ...f,
      postingDays: f.postingDays.includes(d) ? f.postingDays.filter((x) => x !== d) : [...f.postingDays, d].sort(),
    }));
  }

  return (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: "1rem" }}>
      {/* Autonomy */}
      <div className="card" style={{ padding: "1.1rem", display: "grid", gap: "0.7rem", alignContent: "start" }}>
        <h3 style={{ fontWeight: 700, fontSize: "0.95rem" }}>Autonomy level</h3>
        {(["draft_only", "approve_then_publish", "autonomous"] as AutonomyLevel[]).map((level) => (
          <label key={level} style={{ display: "flex", gap: "0.55rem", alignItems: "flex-start", cursor: "pointer" }}>
            <input type="radio" checked={form.autonomyLevel === level} onChange={() => setForm({ ...form, autonomyLevel: level })} style={{ marginTop: "0.2rem" }} />
            <span style={{ fontSize: "0.8rem" }}>
              <strong>{level.replace(/_/g, " ")}</strong>
              <div style={{ color: "var(--text-muted)", fontSize: "0.72rem" }}>{AUTONOMY_HELP[level]}</div>
            </span>
          </label>
        ))}
        <div style={{ fontSize: "0.75rem", fontWeight: 600, marginTop: "0.3rem" }}>Per-platform override</div>
        {(["facebook", "instagram", "gbp", "linkedin"] as Platform[]).map((p) => (
          <select
            key={p}
            className="input"
            value={form.perPlatformAutonomy[p] ?? ""}
            onChange={(e) =>
              setForm({
                ...form,
                perPlatformAutonomy: { ...form.perPlatformAutonomy, [p]: (e.target.value || undefined) as AutonomyLevel | undefined },
              })
            }
          >
            <option value="">Default ({form.autonomyLevel.replace(/_/g, " ")})</option>
            <option value="draft_only">draft only</option>
            <option value="approve_then_publish">approve then publish</option>
            <option value="autonomous">autonomous</option>
          </select>
        ))}
      </div>

      {/* Schedule */}
      <div className="card" style={{ padding: "1.1rem", display: "grid", gap: "0.7rem", alignContent: "start" }}>
        <h3 style={{ fontWeight: 700, fontSize: "0.95rem" }}>Frequency & time windows</h3>
        <label style={{ fontSize: "0.78rem" }}>
          Posts per day (default cap)
          <input className="input" type="number" min={0} max={10} value={form.postsPerDay} onChange={(e) => setForm({ ...form, postsPerDay: Number(e.target.value) })} style={{ display: "block", marginTop: "0.25rem" }} />
        </label>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.6rem" }}>
          <label style={{ fontSize: "0.78rem" }}>
            Window start (hour)
            <input className="input" type="number" min={0} max={23} value={form.postingWindowStartHour} onChange={(e) => setForm({ ...form, postingWindowStartHour: Number(e.target.value) })} style={{ display: "block", marginTop: "0.25rem" }} />
          </label>
          <label style={{ fontSize: "0.78rem" }}>
            Window end (hour)
            <input className="input" type="number" min={1} max={24} value={form.postingWindowEndHour} onChange={(e) => setForm({ ...form, postingWindowEndHour: Number(e.target.value) })} style={{ display: "block", marginTop: "0.25rem" }} />
          </label>
        </div>
        <div>
          <div style={{ fontSize: "0.78rem", marginBottom: "0.3rem" }}>Posting days</div>
          <div style={{ display: "flex", gap: "0.3rem", flexWrap: "wrap" }}>
            {WEEKDAYS.map((label, d) => (
              <button key={label} className={`badge ${form.postingDays.includes(d) ? "badge-accent" : "badge-neutral"}`} style={{ cursor: "pointer" }} onClick={() => toggleDay(d)}>
                {label}
              </button>
            ))}
          </div>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.6rem" }}>
          <label style={{ fontSize: "0.78rem" }}>
            Client timezone
            <input className="input" value={form.timezone} onChange={(e) => setForm({ ...form, timezone: e.target.value })} style={{ display: "block", marginTop: "0.25rem" }} />
          </label>
          <label style={{ fontSize: "0.78rem" }}>
            Owner timezone
            <input className="input" value={form.ownerTimezone} onChange={(e) => setForm({ ...form, ownerTimezone: e.target.value })} style={{ display: "block", marginTop: "0.25rem" }} />
          </label>
        </div>
        <div style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>
          Times are stored in UTC and displayed in the selected timezone (plan §9). Smart slots suggest posting times from historical performance inside the window.
        </div>
      </div>

      {/* Research + alerts + security */}
      <div className="card" style={{ padding: "1.1rem", display: "grid", gap: "0.7rem", alignContent: "start" }}>
        <h3 style={{ fontWeight: 700, fontSize: "0.95rem" }}>Research & alerts</h3>
        <label style={{ fontSize: "0.78rem" }}>
          Research cadence (days)
          <input className="input" type="number" min={1} max={30} value={form.researchCadenceDays} onChange={(e) => setForm({ ...form, researchCadenceDays: Number(e.target.value) })} style={{ display: "block", marginTop: "0.25rem" }} />
        </label>
        <label style={{ fontSize: "0.78rem" }}>
          Perplexity model
          <input className="input" value={form.perplexityModel} onChange={(e) => setForm({ ...form, perplexityModel: e.target.value })} style={{ display: "block", marginTop: "0.25rem" }} />
        </label>
        <label style={{ fontSize: "0.78rem" }}>
          Monthly research budget (USD)
          <input className="input" type="number" min={0} max={1000} value={form.researchBudgetUsd} onChange={(e) => setForm({ ...form, researchBudgetUsd: Number(e.target.value) })} style={{ display: "block", marginTop: "0.25rem" }} />
        </label>
        <label style={{ fontSize: "0.78rem" }}>
          Failure alert channel
          <select className="input" value={form.alertChannel} onChange={(e) => setForm({ ...form, alertChannel: e.target.value as "email" | "slack" | "whatsapp" })} style={{ display: "block", marginTop: "0.25rem" }}>
            <option value="email">Email</option>
            <option value="slack">Slack</option>
            <option value="whatsapp">WhatsApp</option>
          </select>
        </label>

        <div style={{ borderTop: "1px solid var(--border)", paddingTop: "0.7rem", display: "grid", gap: "0.35rem" }}>
          <div style={{ fontSize: "0.78rem", fontWeight: 600 }}>Security & audit</div>
          <div style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>
            Access: OWNER only (server-side role check on every route) · tenant-scoped by client id.
          </div>
          <div style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>
            Tokens: AES-256-GCM encrypted at rest, never returned to the browser.
          </div>
          <div style={{ fontSize: "0.72rem" }}>
            Audit chain:{" "}
            <span className={`badge ${snapshot.auditChain.ok ? "badge-success" : "badge-danger"}`}>
              {snapshot.auditChain.ok ? `intact (${snapshot.auditChain.checked} entries)` : `TAMPERED at ${snapshot.auditChain.brokenAt}`}
            </span>
          </div>
          <div style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>
            LLM providers configured: {snapshot.llmProviders.join(", ") || "builtin only"}
          </div>
        </div>

        <button className="btn-primary" onClick={save} disabled={busy} style={{ justifySelf: "start" }}>
          {busy ? "Saving…" : "Save settings"}
        </button>
      </div>
    </div>
  );
}
