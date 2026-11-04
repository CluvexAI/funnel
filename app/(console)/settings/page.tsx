"use client";

import { useEffect, useRef, useState } from "react";
import { can, markAlertsRead, setOrgAgentPause, useCrm } from "@/components/pipeline/store";
import { deniedReason, roleOf } from "@/components/pipeline/permissions";
import { timeAgo, toast } from "@/components/pipeline/ui";

const LOGO_KEY = "cluvex:branding-logo";

export default function SettingsPage() {
  const [activeTab, setActiveTab] = useState("branding");
  const tabs = ["Branding", "Integrations", "AI Agents", "Lead Scoring", "Payments", "Calendar"];
  const [logoUrl, setLogoUrl] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const db = useCrm();
  const orgPause = db.orgAgentPause;
  const canPublish = can("agent.publish");
  const role = roleOf(db);
  const unread = db.alerts.filter((a) => !a.read);

  useEffect(() => {
    try {
      /* eslint-disable react-hooks/set-state-in-effect -- syncing from localStorage */
      setLogoUrl(localStorage.getItem(LOGO_KEY));
      /* eslint-enable react-hooks/set-state-in-effect */
    } catch {
      /* storage unavailable */
    }
  }, []);

  const applyFile = (file: File | undefined | null) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      toast("Please pick an image file (PNG, SVG, JPG, WebP).", "error");
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      toast("Logo must be under 2 MB.", "error");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || "");
      setLogoUrl(dataUrl);
      try {
        localStorage.setItem(LOGO_KEY, dataUrl);
        toast("Logo updated", "success");
      } catch {
        toast("Logo is too large to save in this browser.", "error");
      }
    };
    reader.readAsDataURL(file);
  };

  const removeLogo = () => {
    setLogoUrl(null);
    try {
      localStorage.removeItem(LOGO_KEY);
    } catch {
      /* ignore */
    }
    if (fileRef.current) fileRef.current.value = "";
    toast("Logo removed", "info");
  };

  const paymentGateways = [
    { name: "PayPal", icon: "🅿️", connected: false },
    { name: "Authorize.Net", icon: "🔐", connected: false },
    { name: "Adyen", icon: "💳", connected: false },
    { name: "Cybersource", icon: "🌐", connected: false },
  ];

  return (
    <>
      <div className="page-header animate-fade-up">
        <h1 className="page-title">Settings</h1>
        <p className="page-subtitle">Org branding, integrations, billing, and platform configuration</p>
      </div>

      <div className="cat-tabs animate-fade-up" style={{ marginBottom: "1.5rem" }}>
        {tabs.map((t) => (
          <button
            key={t}
            className={`cat-tab${activeTab === t.toLowerCase() ? " active" : ""}`}
            onClick={() => setActiveTab(t.toLowerCase())}
            id={`settings-tab-${t.toLowerCase()}`}
          >
            {t}
          </button>
        ))}
      </div>

      {activeTab === "branding" && (
        <div className="card animate-fade-up" style={{ maxWidth: "560px" }}>
          <h2 style={{ fontSize: "0.9375rem", fontWeight: 700, marginBottom: "1.25rem" }}>White-label Branding</h2>
          <div style={{ marginBottom: "1rem" }}>
            <label style={{ display: "block", fontSize: "0.8rem", fontWeight: 600, color: "var(--text-label)", marginBottom: "0.375rem" }}>Brand Name</label>
            <input className="input" defaultValue="Cluvex Digital Solutions" id="brand-name-input" />
          </div>
          <div style={{ marginBottom: "1rem" }}>
            <label style={{ display: "block", fontSize: "0.8rem", fontWeight: 600, color: "var(--text-label)", marginBottom: "0.375rem" }}>
              Logo
            </label>
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragOver(true);
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragOver(false);
                applyFile(e.dataTransfer.files?.[0]);
              }}
              style={{
                border: `1px dashed ${dragOver ? "var(--accent)" : "var(--border)"}`,
                background: dragOver ? "color-mix(in srgb, var(--accent) 8%, transparent)" : "var(--bg-elevated)",
                borderRadius: "var(--radius-md)",
                padding: "1rem",
                display: "flex",
                alignItems: "center",
                gap: "0.9rem",
              }}
            >
              <div
                style={{
                  width: 64,
                  height: 64,
                  borderRadius: "var(--radius-md)",
                  border: "1px solid var(--border)",
                  background: "var(--bg-panel)",
                  display: "grid",
                  placeItems: "center",
                  overflow: "hidden",
                  flexShrink: 0,
                }}
              >
                {logoUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={logoUrl}
                    alt="Brand logo preview"
                    style={{ width: "100%", height: "100%", objectFit: "contain" }}
                  />
                ) : (
                  <span style={{ fontSize: "1.4rem" }}>🏢</span>
                )}
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", marginBottom: "0.35rem" }}>
                  <button
                    type="button"
                    id="logo-upload-btn"
                    className="btn-secondary"
                    style={{ fontSize: "0.75rem" }}
                    onClick={() => fileRef.current?.click()}
                  >
                    {logoUrl ? "Replace logo" : "Upload logo"}
                  </button>
                  {logoUrl ? (
                    <button
                      type="button"
                      id="logo-remove-btn"
                      className="btn-ghost"
                      style={{ fontSize: "0.75rem", color: "#F43F5E" }}
                      onClick={removeLogo}
                    >
                      Remove
                    </button>
                  ) : null}
                </div>
                <p style={{ fontSize: "0.68rem", color: "var(--text-muted)", lineHeight: 1.5 }}>
                  PNG, SVG, JPG or WebP · up to 2 MB · square works best. Drag &amp; drop also works.
                </p>
                <input
                  ref={fileRef}
                  type="file"
                  id="logo-upload-input"
                  accept="image/png,image/svg+xml,image/jpeg,image/webp"
                  style={{ display: "none" }}
                  onChange={(e) => applyFile(e.target.files?.[0])}
                />
              </div>
            </div>
          </div>
          <div style={{ marginBottom: "1.25rem" }}>
            <label style={{ display: "block", fontSize: "0.8rem", fontWeight: 600, color: "var(--text-label)", marginBottom: "0.375rem" }}>Primary accent color</label>
            <div style={{ display: "flex", alignItems: "center", gap: "0.75rem" }}>
              <input type="color" defaultValue="#EC4899" style={{ width: "2.5rem", height: "2.5rem", borderRadius: "50%", border: "none", cursor: "pointer" }} id="primary-color-input" />
              <input className="input" defaultValue="#EC4899" style={{ flex: 1 }} id="primary-color-hex" />
            </div>
          </div>
          <div style={{ marginBottom: "1.25rem" }}>
            <label style={{ display: "block", fontSize: "0.8rem", fontWeight: 600, color: "var(--text-label)", marginBottom: "0.375rem" }}>Custom domain slug</label>
            <input className="input" defaultValue="cluvexdigital" id="domain-slug-input" />
            <p style={{ fontSize: "0.7rem", color: "var(--text-muted)", marginTop: "0.25rem" }}>Public pages will be at cluvexdigital.in/f/…</p>
          </div>
          <button className="btn-primary" style={{ fontSize: "0.875rem" }} id="save-branding-btn">Save Branding</button>
        </div>
      )}

      {activeTab === "integrations" && (
        <div className="animate-fade-up">
          <h2 style={{ fontSize: "0.9375rem", fontWeight: 700, marginBottom: "1rem" }}>Payment Gateways</h2>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: "1rem" }}>
            {paymentGateways.map((g, i) => (
              <div key={g.name} className={`card animate-delay-${(i + 1) * 100}`} style={{ display: "flex", alignItems: "center", gap: "0.875rem" }}>
                <span style={{ fontSize: "1.5rem" }}>{g.icon}</span>
                <div style={{ flex: 1 }}>
                  <div style={{ fontWeight: 600, fontSize: "0.85rem" }}>{g.name}</div>
                  <div style={{ fontSize: "0.7rem", color: "var(--text-muted)" }}>Not connected</div>
                </div>
                <button className="btn-secondary" style={{ fontSize: "0.72rem", padding: "0.3rem 0.625rem" }} id={`connect-${g.name.toLowerCase().replace(".", "").replace(" ", "-")}`}>
                  Connect
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {activeTab === "ai agents" && (
        <div className="card animate-fade-up" style={{ maxWidth: "560px" }}>
          <h2 style={{ fontSize: "0.9375rem", fontWeight: 700, marginBottom: "0.75rem" }}>AI agent master switch</h2>
          <div
            style={{
              border: `1px solid ${orgPause ? "rgba(244,63,94,0.4)" : "rgba(16,185,129,0.35)"}`,
              background: orgPause ? "rgba(244,63,94,0.08)" : "rgba(16,185,129,0.07)",
              borderRadius: "var(--radius-md, 12px)",
              padding: "0.875rem",
              marginBottom: "1.25rem",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", marginBottom: "0.35rem" }}>
              <span
                className={`badge ${orgPause ? "badge-danger" : "badge-success"}`}
                style={{ fontSize: "0.625rem" }}
                data-testid="org-agent-status"
              >
                {orgPause ? "Paused org-wide" : "Running"}
              </span>
              <span style={{ fontSize: "0.8rem", fontWeight: 700 }}>
                {orgPause ? "Every AI agent is paused" : "AI agents are allowed to run"}
              </span>
            </div>
            <p style={{ fontSize: "0.72rem", color: "var(--text-muted)", lineHeight: 1.55, margin: 0 }}>
              {orgPause
                ? `Paused by ${orgPause.by} on ${new Date(orgPause.at).toLocaleString()} — ${orgPause.reason}. Every lead reports the stop reason “agent_paused_org” until it is lifted.`
                : "While this switch is on, no AI agent in any pipeline sends a message, places a call or moves a lead. Individual pipelines can still be paused from their own kill switch."}
            </p>
          </div>

          <div style={{ display: "flex", gap: "0.6rem", flexWrap: "wrap" }}>
            <button
              type="button"
              className={orgPause ? "btn-primary" : "btn-danger"}
              id="org-agent-toggle"
              disabled={!canPublish}
              title={canPublish ? "Pause or resume every AI agent in this workspace" : deniedReason("agent.publish", role)}
              style={{ fontSize: "0.875rem", opacity: canPublish ? 1 : 0.5, cursor: canPublish ? "pointer" : "not-allowed" }}
              onClick={() => {
                const res = setOrgAgentPause(!orgPause, orgPause ? "Resumed from settings" : "Paused from settings");
                toast(res.ok ? (orgPause ? "AI agents resumed" : "All AI agents paused") : res.error ?? "Action denied", res.ok ? "success" : "error");
              }}
            >
              {orgPause ? "Resume all AI agents" : "Pause all AI agents"}
            </button>
          </div>
          {!canPublish ? (
            <p style={{ fontSize: "0.7rem", color: "var(--text-muted)", marginTop: "0.75rem" }}>{deniedReason("agent.publish", role)}</p>
          ) : null}

          <div style={{ borderTop: "1px solid var(--border)", marginTop: "1.25rem", paddingTop: "1rem" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", marginBottom: "0.5rem" }}>
              <span style={{ fontSize: "0.8rem", fontWeight: 700 }}>Alerts</span>
              {unread.length ? (
                <span className="badge badge-danger" id="alerts-unread-count" style={{ fontSize: "0.6rem" }}>
                  {unread.length} unread
                </span>
              ) : (
                <span className="badge badge-success" id="alerts-unread-count" style={{ fontSize: "0.6rem" }}>
                  all clear
                </span>
              )}
              <div style={{ flex: 1 }} />
              {unread.length ? (
                <button
                  type="button"
                  className="btn-ghost"
                  id="alerts-mark-read"
                  style={{ fontSize: "0.7rem", padding: "0.25rem 0.6rem" }}
                  onClick={() => {
                    markAlertsRead();
                    toast("Alerts marked as read", "success");
                  }}
                >
                  Mark all read
                </button>
              ) : null}
            </div>
            {db.alerts.length === 0 ? (
              <p style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>
                Nothing yet — consent anomalies, channel failures and budget pauses land here.
              </p>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: "0.4rem" }}>
                {db.alerts.slice(0, 12).map((a) => (
                  <div
                    key={a.id}
                    data-testid={`alert-${a.kind}`}
                    style={{
                      display: "flex",
                      gap: "0.5rem",
                      alignItems: "baseline",
                      border: `1px solid ${a.read ? "var(--border)" : a.severity === "critical" ? "rgba(244,63,94,0.4)" : "rgba(245,158,11,0.4)"}`,
                      background: a.read ? "transparent" : a.severity === "critical" ? "rgba(244,63,94,0.07)" : "rgba(245,158,11,0.07)",
                      borderRadius: "var(--radius-md)",
                      padding: "0.5rem 0.6rem",
                      opacity: a.read ? 0.65 : 1,
                    }}
                  >
                    <span
                      className={`badge ${a.severity === "critical" ? "badge-danger" : a.severity === "warning" ? "badge-warning" : "badge-neutral"}`}
                      style={{ fontSize: "0.55rem" }}
                    >
                      {a.kind.replace(/_/g, " ")}
                    </span>
                    <span style={{ flex: 1, fontSize: "0.72rem", color: "var(--text-primary)" }}>
                      <strong>{a.title}</strong>
                      <span style={{ color: "var(--text-muted)" }}> — {a.detail}</span>
                    </span>
                    <span style={{ fontSize: "0.62rem", color: "var(--text-muted)", whiteSpace: "nowrap" }}>{timeAgo(a.at)}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {activeTab === "lead scoring" && (
        <div className="card animate-fade-up" style={{ maxWidth: "480px" }}>
          <h2 style={{ fontSize: "0.9375rem", fontWeight: 700, marginBottom: "1rem" }}>Lead Scoring Settings</h2>
          <div style={{ marginBottom: "1.25rem" }}>
            <label style={{ fontSize: "0.8rem", fontWeight: 600, color: "var(--text-label)", display: "block", marginBottom: "0.5rem" }}>Quality Score range (letter grade)</label>
            <div style={{ display: "flex", gap: "0.75rem", alignItems: "center" }}>
              <input className="input" defaultValue="F" placeholder="Least" style={{ width: "80px" }} id="quality-least" />
              <span style={{ color: "var(--text-muted)" }}>→</span>
              <input className="input" defaultValue="A" placeholder="Greatest" style={{ width: "80px" }} id="quality-greatest" />
            </div>
          </div>
          <div style={{ marginBottom: "1.25rem" }}>
            <label style={{ fontSize: "0.8rem", fontWeight: 600, color: "var(--text-label)", display: "block", marginBottom: "0.5rem" }}>Engagement Score range (numeric)</label>
            <div style={{ display: "flex", gap: "0.75rem", alignItems: "center" }}>
              <input className="input" defaultValue="1" type="number" placeholder="Least" style={{ width: "80px" }} id="engagement-least" />
              <span style={{ color: "var(--text-muted)" }}>→</span>
              <input className="input" defaultValue="100" type="number" placeholder="Greatest" style={{ width: "80px" }} id="engagement-greatest" />
            </div>
          </div>
          <button className="btn-primary" id="save-lead-scoring-btn">Save</button>
        </div>
      )}

      {activeTab === "payments" && (
        <div className="card animate-fade-up" style={{ maxWidth: "540px" }}>
          <h2 style={{ fontSize: "0.9375rem", fontWeight: 700, marginBottom: "1rem" }}>Billing Settings</h2>
          <div
            style={{
              background: "rgba(239,68,68,0.08)",
              border: "1px solid rgba(239,68,68,0.25)",
              borderRadius: "var(--radius-md)",
              padding: "0.875rem",
              fontSize: "0.8rem",
              color: "#FCA5A5",
              marginBottom: "1.25rem",
            }}
          >
            ⚠ You don&apos;t have any billing integrations enabled yet. Connect a gateway in Integrations first.
          </div>
          <div style={{ marginBottom: "1rem" }}>
            <label style={{ fontSize: "0.8rem", fontWeight: 600, color: "var(--text-label)", display: "block", marginBottom: "0.5rem" }}>Cancel plan refund policy</label>
            {["No Refund", "Prorated Refund", "Full Refund"].map((opt) => (
              <label key={opt} style={{ display: "flex", alignItems: "center", gap: "0.5rem", marginBottom: "0.375rem", fontSize: "0.8rem", cursor: "pointer" }}>
                <input type="radio" name="refund-policy" value={opt.toLowerCase().replace(" ", "_")} defaultChecked={opt === "No Refund"} />
                {opt}
              </label>
            ))}
          </div>
          <div style={{ marginBottom: "1rem" }}>
            <label style={{ fontSize: "0.8rem", fontWeight: 600, color: "var(--text-label)", display: "block", marginBottom: "0.5rem" }}>Payment authorization mode</label>
            {["Auto-capture (instant)", "Manual capture (authorize then capture)"].map((opt) => (
              <label key={opt} style={{ display: "flex", alignItems: "center", gap: "0.5rem", marginBottom: "0.375rem", fontSize: "0.8rem", cursor: "pointer" }}>
                <input type="radio" name="auth-mode" value={opt} defaultChecked={opt.startsWith("Auto")} />
                {opt}
              </label>
            ))}
          </div>
          <button className="btn-primary" id="save-billing-btn">Save Settings</button>
        </div>
      )}

      {activeTab === "calendar" && (
        <div className="card animate-fade-up" style={{ textAlign: "center", padding: "3rem" }}>
          <div style={{ fontSize: "2rem", marginBottom: "0.75rem" }}>📅</div>
          <p style={{ color: "var(--text-muted)", fontSize: "0.875rem" }}>Calendar integration settings — navigate to the Calendar page for full setup</p>
        </div>
      )}
    </>
  );
}
