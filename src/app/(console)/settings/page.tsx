"use client";

import { remoteKey } from "@/lib/sync/remote-key";
import { useEffect, useRef, useState } from "react";
import { can, markAlertsRead, setOrgAgentPause, useCrm } from "@/components/pipeline/store";
import { deniedReason, roleOf } from "@/components/pipeline/permissions";
import { timeAgo, toast } from "@/components/pipeline/ui";
import { CalendarSettingsPanel } from "@/components/booking/settings-panel";
import { DEFAULT_BRAND, readBrand, saveBrand, brandKey } from "@/lib/sync/brand";
import { DASHBOARD_COLOURS, DEFAULT_BRAND_COLOUR, safeHex, type DashboardColourKey } from "@/lib/dashboard-colour";
import { useMe } from "@/components/auth/use-me";
import { BrandingThemePanel } from "@/components/theme/branding-theme-panel";
import { cleanPhone, cleanWebsite, validPhone } from "@/lib/ai-audit/contact";
import { GatewayConnections, PaymentsHub } from "@/components/payments/settings";
import { BillingHub } from "@/components/settings/billing-hub";

const LOGO_KEY = "cluvex:branding-logo";
// Stored in InsForge (see lib/sync/remote-key.ts); the old localStorage key is read once to migrate it up.
const logoKey = remoteKey("agency-logo", LOGO_KEY);

// Browser extensions (e.g. ColorPick Eyedropper) inject nodes next to <input type="color"> before React hydrates,
// which causes a hydration mismatch. Render the real input only after mount; until then an identical-size swatch.
function ClientOnlyColorInput({ value, onChange }: { value: string; onChange: (hex: string) => void }) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const box: React.CSSProperties = { width: "2.5rem", height: "2.5rem", borderRadius: "50%", border: "none", flexShrink: 0 };
  if (!mounted) return <span aria-hidden="true" style={{ ...box, display: "inline-block", background: value }} />;
  return <input type="color" value={value} onChange={(e) => onChange(e.target.value.toUpperCase())} style={{ ...box, cursor: "pointer" }} id="primary-color-input" aria-label="My brand colour" />;
}

export default function SettingsPage() {
  const me = useMe();
  const [activeTab, setActiveTab] = useState("branding");
  // "Billing" is what a reseller pays the platform (membership, client portals, white-label clients, credits); only a reseller account has any.
  const tabs = ["Branding", "Integrations", "AI Agents", "Lead Scoring", "Payments", ...(me?.kind === "reseller" && !me.clientOf ? ["Billing"] : []), "Calendar"];
  const [logoUrl, setLogoUrl] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [brandName, setBrandName] = useState(DEFAULT_BRAND.name);
  const [brandSlug, setBrandSlug] = useState(DEFAULT_BRAND.slug);
  const [brandPerson, setBrandPerson] = useState("");
  const [brandPhone, setBrandPhone] = useState("");
  const [brandWebsite, setBrandWebsite] = useState("");
  const [brandWhatsapp, setBrandWhatsapp] = useState("");
  const brandEdited = useRef(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const db = useCrm();
  const orgPause = db.orgAgentPause;
  const canPublish = can("agent.publish");
  const role = roleOf(db);
  const unread = db.alerts.filter((a) => !a.read);

  useEffect(() => {
    const h = window.location.hash.slice(1).toLowerCase();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- deep link: /settings#calendar
    if (["branding", "integrations", "ai agents", "lead scoring", "payments", "billing", "calendar"].includes(decodeURIComponent(h))) setActiveTab(decodeURIComponent(h));
  }, []);

  useEffect(() => {
    try {
      /* eslint-disable react-hooks/set-state-in-effect -- syncing from localStorage */
      setLogoUrl(logoKey.get());
      /* eslint-enable react-hooks/set-state-in-effect */
    } catch {
      /* storage unavailable */
    }
    // Pick up the saved logo once it arrives from the server, or when it changes on another device.
    return logoKey.subscribe(() => setLogoUrl(logoKey.get()));
  }, []);

  useEffect(() => {
    const load = () => {
      if (brandEdited.current) return; // never overwrite what the person is typing
      const b = readBrand();
      setBrandName(b.name);
      setBrandSlug(b.slug);
      setBrandPerson(b.contactPerson);
      setBrandPhone(b.phone);
      setBrandWebsite(b.website);
      setBrandWhatsapp(b.whatsapp);
      setBrandColour(b.brandColour);
      setDashboardColour(b.dashboardColour);
    };
    load();
    return brandKey.subscribe(load);
  }, []);

  const [brandColour, setBrandColour] = useState(DEFAULT_BRAND_COLOUR);
  const [dashboardColour, setDashboardColour] = useState<DashboardColourKey>("brand");
  /** Picks the dashboard colour: it is saved at once and the whole console changes live. */
  const chooseDashboardColour = (key: DashboardColourKey) => {
    setDashboardColour(key);
    saveBrand({ ...readBrand(), dashboardColour: key });
  };

  const saveBranding = () => {
    const name = brandName.trim();
    const slug = brandSlug.trim().toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "");
    if (!name) { toast("Brand name can't be empty.", "error"); return; }
    if (!slug) { toast("Enter a domain slug (letters, numbers, dashes).", "error"); return; }
    const phone = cleanPhone(brandPhone), whatsapp = cleanPhone(brandWhatsapp);
    if (phone && !validPhone(phone)) { toast("Enter a valid phone number (8 to 15 digits).", "error"); return; }
    if (whatsapp && !validPhone(whatsapp)) { toast("Enter a valid WhatsApp number (8 to 15 digits).", "error"); return; }
    const website = brandWebsite.trim() ? cleanWebsite(brandWebsite) : "";
    if (brandWebsite.trim() && !website) { toast("Enter your website address, for example www.yourcompany.com.", "error"); return; }
    const colour = safeHex(brandColour);
    if (!colour) { toast("Enter your brand colour as #RRGGBB, for example #EC4899.", "error"); return; }
    saveBrand({ name: name.slice(0, 60), slug: slug.slice(0, 40), contactPerson: brandPerson.trim().slice(0, 60), phone, whatsapp, website, dashboardColour, brandColour: colour });
    setBrandColour(colour);
    setBrandPhone(phone);
    setBrandWhatsapp(whatsapp);
    setBrandWebsite(website);
    setBrandName(name.slice(0, 60));
    setBrandSlug(slug.slice(0, 40));
    brandEdited.current = false;
    toast("Branding saved", "success");
  };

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
      logoKey.set(dataUrl);
      toast("Logo updated", "success");
    };
    reader.readAsDataURL(file);
  };

  const removeLogo = () => {
    setLogoUrl(null);
    logoKey.set(null);
    if (fileRef.current) fileRef.current.value = "";
    toast("Logo removed", "info");
  };

  const paymentGateways = [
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
            <input className="input" value={brandName} maxLength={60} onChange={(e) => { brandEdited.current = true; setBrandName(e.target.value); }} id="brand-name-input" />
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
                      style={{ fontSize: "0.75rem", color: "var(--rose-500)" }}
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
          {/* Colours are controlled from the admin dashboard: resellers do not see these. */}
          {me?.kind === "admin" ? (<>
          <div style={{ marginBottom: "1.25rem" }}>
            <label style={{ display: "block", fontSize: "0.8rem", fontWeight: 600, color: "var(--text-label)", marginBottom: "0.375rem" }}>My brand colour</label>
            <div style={{ display: "flex", alignItems: "center", gap: "0.75rem" }}>
              <ClientOnlyColorInput value={safeHex(brandColour) || DEFAULT_BRAND_COLOUR} onChange={(hex) => { brandEdited.current = true; setBrandColour(hex); }} />
              <input className="input" value={brandColour} maxLength={7} style={{ flex: 1 }} id="primary-color-hex" aria-label="Brand colour, #RRGGBB" onChange={(e) => { brandEdited.current = true; setBrandColour(e.target.value); }} />
            </div>
            <p style={{ fontSize: "0.7rem", color: "var(--text-muted)", marginTop: "0.25rem" }}>Used when the dashboard colour below is &ldquo;My brand colour&rdquo;. Press Save Branding to keep a new one.</p>
          </div>
          <div style={{ marginBottom: "1.25rem" }} id="dashboard-colour">
            <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: "0.9rem", fontWeight: 700, marginBottom: "0.6rem" }}><span aria-hidden>🎨</span> Dashboard colour</div>
            <div role="group" aria-label="Dashboard colour" style={{ display: "flex", alignItems: "center", gap: "0.6rem", flexWrap: "wrap" }}>
              <button type="button" aria-pressed={dashboardColour === "brand"} onClick={() => chooseDashboardColour("brand")}
                style={{ padding: "0.5rem 1.1rem", borderRadius: 999, fontSize: "0.82rem", fontWeight: 700, cursor: "pointer", background: "transparent", color: "var(--text-primary)", border: dashboardColour === "brand" ? "2px solid var(--text-primary)" : "1px solid var(--border)" }}>
                My brand colour
              </button>
              {DASHBOARD_COLOURS.map((c) => (
                <button key={c.key} type="button" title={c.label} aria-label={c.label} aria-pressed={dashboardColour === c.key} onClick={() => chooseDashboardColour(c.key)}
                  style={{ width: 34, height: 34, borderRadius: "50%", background: c.hex, cursor: "pointer", padding: 0, border: "none", outline: dashboardColour === c.key ? "3px solid var(--text-primary)" : "none", outlineOffset: 2 }} />
              ))}
            </div>
            <p style={{ fontSize: "0.7rem", color: "var(--text-muted)", marginTop: "0.5rem" }}>The accent colour of your dashboard: buttons, highlights and focus rings. It changes as soon as you pick one.</p>
          </div>
          </>) : null}
          <BrandingThemePanel />
          <div style={{ marginBottom: "1.25rem" }}>
            <label style={{ display: "block", fontSize: "0.8rem", fontWeight: 600, color: "var(--text-label)", marginBottom: "0.375rem" }}>Custom domain slug</label>
            <input className="input" value={brandSlug} maxLength={40} onChange={(e) => { brandEdited.current = true; setBrandSlug(e.target.value); }} id="domain-slug-input" />
            <p style={{ fontSize: "0.7rem", color: "var(--text-muted)", marginTop: "0.25rem" }}>Public pages will be at {brandSlug || "your-slug"}.in/f/…</p>
          </div>
          <div style={{ marginBottom: "1.25rem", paddingTop: "1rem", borderTop: "1px solid var(--border)" }}>
            <h3 style={{ fontSize: "0.85rem", fontWeight: 700, margin: "0 0 0.25rem" }}>Contact details on AI Audit and SEO reports</h3>
            <p style={{ fontSize: "0.7rem", color: "var(--text-muted)", margin: "0 0 0.75rem" }}>Printed at the end of every report, with Chat on WhatsApp and Call buttons, so the business owner can reach you. The brand name above is the company name, and the contact person is the account holder.</p>
            <label style={{ display: "block", fontSize: "0.8rem", fontWeight: 600, color: "var(--text-label)", marginBottom: "0.375rem" }} htmlFor="contact-person-input">Contact person</label>
            <input className="input" value={brandPerson} maxLength={60} onChange={(e) => { brandEdited.current = true; setBrandPerson(e.target.value); }} id="contact-person-input" />
            <label style={{ display: "block", fontSize: "0.8rem", fontWeight: 600, color: "var(--text-label)", margin: "0.75rem 0 0.375rem" }} htmlFor="contact-website-input">Website address</label>
            <input className="input" inputMode="url" placeholder="e.g. www.yourcompany.com" value={brandWebsite} maxLength={120} onChange={(e) => { brandEdited.current = true; setBrandWebsite(e.target.value); }} id="contact-website-input" />
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.75rem", marginTop: "0.75rem" }}>
              <div>
                <label style={{ display: "block", fontSize: "0.8rem", fontWeight: 600, color: "var(--text-label)", marginBottom: "0.375rem" }} htmlFor="contact-whatsapp-input">WhatsApp number</label>
                <input className="input" inputMode="tel" placeholder="e.g. 98310 12129" value={brandWhatsapp} maxLength={24} onChange={(e) => { brandEdited.current = true; setBrandWhatsapp(e.target.value); }} id="contact-whatsapp-input" />
              </div>
              <div>
                <label style={{ display: "block", fontSize: "0.8rem", fontWeight: 600, color: "var(--text-label)", marginBottom: "0.375rem" }} htmlFor="contact-phone-input">Phone number</label>
                <input className="input" inputMode="tel" placeholder="e.g. 98310 12129" value={brandPhone} maxLength={24} onChange={(e) => { brandEdited.current = true; setBrandPhone(e.target.value); }} id="contact-phone-input" />
              </div>
            </div>
            <p style={{ fontSize: "0.68rem", color: "var(--text-muted)", margin: "0.4rem 0 0" }}>Indian numbers without a country code get +91.</p>
          </div>
          <button className="btn-primary" style={{ fontSize: "0.875rem" }} id="save-branding-btn" onClick={saveBranding}>Save Branding</button>
        </div>
      )}

      {activeTab === "integrations" && (
        <div className="animate-fade-up" style={{ display: "grid", gap: "1.25rem" }}>
          <GatewayConnections />
          <div style={{ maxWidth: 760 }}>
            <h2 style={{ fontSize: "0.8rem", fontWeight: 700, color: "var(--text-muted)", marginBottom: "0.5rem" }}>More gateways — coming soon</h2>
            <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
              {paymentGateways.map((g) => (
                <span key={g.name} className="badge" style={{ fontSize: "0.72rem", opacity: 0.7 }}>{g.icon} {g.name}</span>
              ))}
            </div>
          </div>
        </div>
      )}

      {activeTab === "ai agents" && (
        <div className="card animate-fade-up" style={{ maxWidth: "560px" }}>
          <h2 style={{ fontSize: "0.9375rem", fontWeight: 700, marginBottom: "0.75rem" }}>AI agent master switch</h2>
          <div
            style={{
              border: `1px solid ${orgPause ? "color-mix(in srgb, var(--rose-500) 40%, transparent)" : "color-mix(in srgb, var(--emerald-500) 35%, transparent)"}`,
              background: orgPause ? "color-mix(in srgb, var(--rose-500) 8%, transparent)" : "color-mix(in srgb, var(--emerald-500) 7%, transparent)",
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
                      border: `1px solid ${a.read ? "var(--border)" : a.severity === "critical" ? "color-mix(in srgb, var(--rose-500) 40%, transparent)" : "color-mix(in srgb, var(--amber-500) 40%, transparent)"}`,
                      background: a.read ? "transparent" : a.severity === "critical" ? "color-mix(in srgb, var(--rose-500) 7%, transparent)" : "color-mix(in srgb, var(--amber-500) 7%, transparent)",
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

      {activeTab === "payments" && <PaymentsHub onGoIntegrations={() => setActiveTab("integrations")} />}

      {activeTab === "billing" && <BillingHub />}

      {activeTab === "calendar" && <CalendarSettingsPanel />}
    </>
  );
}
