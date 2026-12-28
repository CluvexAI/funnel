"use client";

// The reseller's view of one audit: progress while the AI agent works, then the report, the pitch scripts and the share link
// (which can be sent to the business owner on WhatsApp).

import { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { toast } from "@/components/pipeline/ui";
import { useBrand } from "@/lib/sync/brand";
import { gradeFor } from "@/lib/ai-audit/analyze";
import { METRIC_LABEL, fameLabel, inr, whatsappDigits, type Metrics } from "@/lib/ai-audit/local";
import type { Audit } from "@/lib/ai-audit/store";
import { DeepSections } from "@/components/ai-audit/deep-sections";
import { useSmoothPercent } from "@/components/ai-audit/use-smooth-percent";
import { ProfilePoints } from "@/components/ai-audit/profile-points";
import { OpenMausBotBrowser } from "@/components/ai-audit/openmausbot-browser";
import { SignalSections } from "@/components/ai-audit/signal-sections";
import { contactReady } from "@/lib/ai-audit/contact";

const SEV: Record<string, { label: string; cls: string }> = {
  critical: { label: "Critical", cls: "badge-danger" },
  warning: { label: "Warning", cls: "badge-warning" },
  note: { label: "Note", cls: "badge-neutral" },
  info: { label: "Nice to have", cls: "badge-neutral" },
  good: { label: "Working", cls: "badge-success" },
};
const STEPS = ["Checking online presence", "Crawling website structure", "Checking Google rankings and competitors", "Auditing SEO, AI-search readiness and Google profile", "Finding revenue gaps", "Writing pitch scripts", "Building portal proposal"];
const KEYS = ["search", "wordOfMouth", "reviewsBuzz", "referral"] as const;

const tone = (n: number) => (n >= 65 ? "var(--green-400)" : n >= 40 ? "var(--yellow-400)" : "var(--red-400)");

function Ring({ value }: { value: number }) {
  const r = 44, c = 2 * Math.PI * r;
  return (
    <svg width="112" height="112" viewBox="0 0 112 112" role="img" aria-label={`Score ${value} out of 100`}>
      <circle cx="56" cy="56" r={r} fill="none" stroke="var(--bg-hover)" strokeWidth="9" />
      <circle cx="56" cy="56" r={r} fill="none" stroke={tone(value)} strokeWidth="9" strokeLinecap="round" strokeDasharray={`${(c * value) / 100} ${c}`} transform="rotate(-90 56 56)" />
      <text x="56" y="62" textAnchor="middle" fontSize="26" fontWeight="800" fill="var(--text-primary)">{value}</text>
    </svg>
  );
}

function Bar({ value, color }: { value: number; color: string }) {
  return <div style={{ background: "var(--bg-hover)", borderRadius: 99, height: 7 }} role="img" aria-label={`${value} out of 100`}><div style={{ width: `${value}%`, height: 7, borderRadius: 99, background: color }} /></div>;
}

function Progress({ audit }: { audit: Audit }) {
  const at = Math.max(0, STEPS.indexOf(audit.stage ?? ""));
  const pct = useSmoothPercent(audit.percent);
  return (
    <div className="card" style={{ maxWidth: 640, textAlign: "center", padding: "2rem 1.5rem" }} role="status">
      <style>{`@keyframes aud-spin { to { transform: rotate(360deg); } }`}</style>
      <div aria-hidden="true" style={{ width: 34, height: 34, margin: "0 auto 1rem", borderRadius: "50%", border: "3px solid var(--bg-hover)", borderTopColor: "var(--accent)", animation: "aud-spin 0.9s linear infinite" }} />
      <h2 style={{ fontSize: "1.05rem", fontWeight: 800, margin: 0 }}>Analysing {audit.business.name}…</h2>
      <p style={{ color: "var(--text-muted)", fontSize: "0.8rem", margin: "0.3rem 0 1.25rem" }}>{audit.stage || "Starting"}</p>
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.65rem", letterSpacing: "0.08em", textTransform: "uppercase", color: "var(--text-muted)", marginBottom: "0.3rem" }}><span>Building your report</span><span style={{ fontVariantNumeric: "tabular-nums" }}>{pct}%</span></div>
      <div style={{ background: "var(--bg-hover)", borderRadius: 99, height: 8 }}><div style={{ width: `${pct}%`, height: 8, borderRadius: 99, background: "var(--accent)", transition: "width 1s linear" }} /></div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: "0.4rem", justifyContent: "center", marginTop: "1.1rem" }}>
        {STEPS.map((s, i) => <span key={s} className={`badge ${i < at ? "badge-success" : i === at ? "badge-accent" : "badge-neutral"}`} style={{ fontSize: "0.68rem" }}>{i < at ? "✓ " : ""}{s}</span>)}
      </div>
    </div>
  );
}

function Report() {
  const { id } = useParams<{ id: string }>();
  const brand = useBrand();
  const [audit, setAudit] = useState<Audit | null>(null);
  const [error, setError] = useState("");
  const [tab, setTab] = useState<"report" | "scripts">("report");
  const [phone, setPhone] = useState("");

  const load = useCallback(async () => {
    const r = await fetch(`/api/ai-audit/${id}`, { cache: "no-store" }).then((x) => x.json()).catch(() => null);
    if (!r?.ok) return setError(String(r?.error ?? "Could not load the audit."));
    setAudit(r.audit as Audit);
    return r.audit as Audit;
  }, [id]);

  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      const a = await load();
      if (alive && a && a.status === "analysing") timer = setTimeout(tick, 2000);
    };
    void tick();
    return () => { alive = false; clearTimeout(timer); };
  }, [load]);

  useEffect(() => { if (audit && !phone && audit.business.phone) setPhone(audit.business.phone); }, [audit, phone]);

  if (error) return <div className="card"><p>{error}</p><Link href="/ai-audit">Back to audits</Link></div>;
  if (!audit) return <p style={{ color: "var(--text-muted)" }}>Loading…</p>;

  const b = audit.business;
  const header = (
    <div style={{ marginBottom: "1.25rem" }}>
      <span className="badge badge-accent" style={{ fontSize: "0.62rem", letterSpacing: "0.08em" }}>PORTAL AUDIT</span>
      <h1 className="page-title" style={{ margin: "0.5rem 0 0.2rem" }}>{b.name}</h1>
      <p className="page-subtitle" style={{ margin: 0 }}>{[b.category, b.city].filter(Boolean).join(" · ") || b.website || "Local business"}</p>
      <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap", marginTop: "0.6rem" }}>
        <span className={`badge ${b.website ? "badge-success" : "badge-danger"}`}>{b.website ? "Has website" : "✗ No Online Portal"}</span>
        {b.rating != null ? <span className="badge badge-warning">★ {b.rating} ({b.reviews ?? 0} reviews)</span> : null}
        {b.phone ? <span className="badge badge-accent">Has Phone</span> : null}
      </div>
    </div>
  );

  // While the agent works, the Google profile it is auditing is on screen in the OpenMausBot browser, under the progress bar.
  if (audit.status === "analysing") return <div style={{ maxWidth: 860 }}>{header}<Progress audit={audit} /><div style={{ marginTop: "1rem" }}><OpenMausBotBrowser /></div></div>;
  if (audit.status === "failed") return <div style={{ maxWidth: 860 }}>{header}<div className="card" role="alert"><p>{audit.stage || "The analysis failed."}</p><Link className="btn-secondary" href="/ai-audit" style={{ textDecoration: "none" }}>Back to AI Audit</Link></div></div>;

  const link = audit.slug ? `${window.location.origin}/audit/${audit.slug}` : "";
  const scripts = audit.scripts;
  const fill = (t: string) => t.replace(/\{link\}/g, link);
  const copy = async (text: string, what: string) => { try { await navigator.clipboard.writeText(text); toast(`${what} copied.`, "success"); } catch { toast(text, "info"); } };
  const digits = whatsappDigits(phone);
  const waHref = scripts && link && digits.length >= 10 ? `https://wa.me/${digits}?text=${encodeURIComponent(fill(scripts.whatsapp))}` : "";
  const updateContact = async () => {
    const r = await fetch(`/api/ai-audit/${audit.id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "contact" }) }).then((x) => x.json()).catch(() => null);
    if (!r?.ok) return toast(String(r?.error ?? "Could not update."), "error");
    await load();
    toast(contactReady(r.contact) ? "Contact details updated on this report." : "Still no contact details: save them in Settings → Branding first.", contactReady(r.contact) ? "success" : "info");
  };
  const openVsl = async () => {
    const r = await fetch("/api/vsl", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ auditId: audit.id, reuse: true }) }).then((x) => x.json()).catch(() => null);
    if (!r?.ok) return toast(String(r?.error ?? "Could not start the video sales letter."), "error");
    window.location.assign(`/vsl?open=${encodeURIComponent(String(r.project.id))}`);
  };
  const markSent = () => {
    void fetch(`/api/ai-audit/${audit.id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "sent", phone }) }).then(() => load());
  };
  const fame = audit.fame ?? audit.scores.overall;
  const findings = audit.localFindings ?? [];

  return (
    <div style={{ maxWidth: 860 }} className="audit-report">
      <style>{`@media print { .no-print { display: none !important; } .audit-report { max-width: none; } body { background: var(--white) !important; } }`}</style>
      <div className="no-print" style={{ display: "flex", gap: "0.5rem", justifyContent: "flex-end", marginBottom: "0.75rem", flexWrap: "wrap" }}>
        <Link href="/ai-audit" className="btn-secondary" style={{ fontSize: "0.78rem", textDecoration: "none" }}>⟳ New Report</Link>
        {link ? <button className="btn-primary" style={{ fontSize: "0.78rem" }} onClick={() => void copy(link, "Link")}>Copy Link</button> : null}
      </div>
      {header}

      <div className="no-print" role="tablist" aria-label="Report sections" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 4, padding: 4, border: "1px solid var(--border)", borderRadius: "var(--radius-md)", marginBottom: "0.9rem" }}>
        {([["report", "Audit Report"], ["scripts", "Pitch Scripts"]] as const).map(([k, t]) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)}
            style={{ padding: "0.55rem", borderRadius: "var(--radius-sm)", fontWeight: 700, fontSize: "0.8rem", cursor: "pointer", color: tab === k ? "var(--accent-light)" : "var(--text-muted)", border: "1px solid " + (tab === k ? "var(--border-accent)" : "transparent"), background: tab === k ? "var(--accent-glow)" : "transparent" }}>{t}</button>
        ))}
      </div>

      <div className="card" style={{ marginBottom: "0.9rem", fontSize: "0.78rem", color: "var(--text-muted)" }}>
        Prepared by <b style={{ color: "var(--text-primary)" }}>{audit.contact?.company || audit.preparedBy || brand.name}</b>
        {audit.contact?.person ? <> · Contact: <b style={{ color: "var(--text-primary)" }}>{audit.contact.person}</b></> : <> · Business Portal Consultant</>}
        {audit.contact?.whatsapp ? <> · WhatsApp {audit.contact.whatsapp}</> : null}{audit.contact?.phone ? <> · Phone {audit.contact.phone}</> : null}
      </div>
      {!contactReady(audit.contact) ? (
        <div className="card no-print" role="alert" style={{ marginBottom: "0.9rem", borderColor: "var(--border-warning, var(--border-accent))" }}>
          <b style={{ fontSize: "0.85rem" }}>No contact details on this report</b>
          <p style={{ fontSize: "0.78rem", color: "var(--text-secondary)", margin: "0.3rem 0 0.7rem" }}>The business owner sees &ldquo;Prepared by&rdquo; at the end of the report, but cannot message or call you from it. Add your company, WhatsApp and phone number in Settings, then update this report.</p>
          <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
            <Link href="/settings#branding" className="btn-secondary" style={{ fontSize: "0.78rem", textDecoration: "none" }}>Open Settings → Branding</Link>
            <button className="btn-primary" style={{ fontSize: "0.78rem" }} onClick={() => void updateContact()}>Update contact on this report</button>
          </div>
        </div>
      ) : null}

      {link ? (
        <div className="card no-print" style={{ marginBottom: "0.9rem", borderColor: "var(--border-accent)" }}>
          <div style={{ display: "flex", gap: "0.75rem", alignItems: "center", flexWrap: "wrap" }}>
            <div style={{ flex: 1, minWidth: 220 }}>
              <b style={{ color: "var(--green-400)", fontSize: "0.85rem" }}>Share Link Ready!</b>
              <div style={{ fontSize: "0.72rem", color: "var(--text-muted)", wordBreak: "break-all" }}>{link}</div>
            </div>
            <button className="btn-secondary" style={{ fontSize: "0.78rem" }} onClick={() => void copy(link, "Link")}>Copy</button>
            <a className="btn-secondary" style={{ fontSize: "0.78rem", textDecoration: "none" }} href={link} target="_blank" rel="noopener noreferrer">Preview</a>
          </div>
          <div style={{ display: "flex", gap: "0.6rem", alignItems: "flex-end", flexWrap: "wrap", marginTop: "0.9rem", paddingTop: "0.9rem", borderTop: "1px solid var(--border)" }}>
            <label style={{ flex: 1, minWidth: 200, fontSize: "0.72rem", color: "var(--text-muted)" }}>Owner&apos;s WhatsApp number
              <input className="input" inputMode="tel" placeholder="e.g. 98310 12129" value={phone} onChange={(e) => setPhone(e.target.value)} />
            </label>
            <button type="button" className="btn-secondary" style={{ fontSize: "0.8rem" }} onClick={() => void openVsl()}>Make a video sales letter</button>
            <a className="btn-primary" aria-disabled={!waHref} style={{ fontSize: "0.8rem", textDecoration: "none", opacity: waHref ? 1 : 0.5, pointerEvents: waHref ? "auto" : "none" }}
              href={waHref || undefined} target="_blank" rel="noopener noreferrer" onClick={markSent}>Send on WhatsApp</a>
          </div>
          <p style={{ fontSize: "0.68rem", color: "var(--text-muted)", margin: "0.5rem 0 0" }}>
            {audit.sentAt ? `Last sent to ${audit.sentTo} on ${new Date(audit.sentAt).toLocaleString("en-IN")}. ` : ""}This opens WhatsApp with the message and link ready; you press send. Indian numbers without a country code get +91.
          </p>
        </div>
      ) : null}

      {tab === "scripts" ? (
        <div style={{ display: "grid", gap: "0.9rem" }}>
          {scripts ? ([["WhatsApp message", scripts.whatsapp], ["Call script", scripts.call], ["Email", scripts.email]] as const).map(([title, text]) => (
            <div className="card" key={title}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "0.5rem" }}>
                <h3 style={{ fontSize: "0.9rem", fontWeight: 700, margin: 0 }}>{title}</h3>
                <button className="btn-secondary" style={{ fontSize: "0.72rem" }} onClick={() => void copy(fill(text), title)}>Copy</button>
              </div>
              <p style={{ whiteSpace: "pre-wrap", fontSize: "0.85rem", lineHeight: 1.55, margin: 0 }}>{fill(text)}</p>
            </div>
          )) : <div className="card"><p style={{ margin: 0 }}>This audit was made before pitch scripts existed. Run a new audit to get them.</p></div>}
          {audit.proposal ? <div className="card"><h3 style={{ fontSize: "0.9rem", fontWeight: 700, marginBottom: "0.5rem" }}>Portal proposal</h3><p style={{ fontSize: "0.85rem", lineHeight: 1.55, margin: 0 }}>{audit.proposal}</p></div> : null}
          <p style={{ fontSize: "0.7rem", color: "var(--text-muted)", margin: 0 }}>Written by {audit.narrative.engine === "builtin" ? "the built-in writer" : `the AI agent (${audit.narrative.engine === "opencode" ? "OpenCode" : "Claude"})`} from the measured facts.{audit.aiProblem ? ` The AI could not be used for this audit: ${audit.aiProblem}` : ""}</p>
        </div>
      ) : (
        <>
          <div className="card" style={{ marginBottom: "0.9rem" }}>
            <div style={{ fontSize: "0.68rem", textTransform: "uppercase", letterSpacing: "0.08em", color: "var(--text-muted)", marginBottom: "0.6rem" }}>Digital presence score</div>
            <div style={{ display: "flex", gap: "1.25rem", alignItems: "center", flexWrap: "wrap" }}>
              <Ring value={fame} />
              <div style={{ flex: 1, minWidth: 240 }}>
                <b style={{ color: tone(fame) }}>{fameLabel(fame)}</b> <span style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>local fame · online grade {gradeFor(audit.scores.overall)}</span>
                <p style={{ fontSize: "0.85rem", lineHeight: 1.5, margin: "0.4rem 0 0" }}>{audit.narrative.summary}</p>
              </div>
            </div>
            {audit.metrics ? (
              <div style={{ display: "grid", gap: "0.45rem", marginTop: "1rem" }}>
                {KEYS.map((k) => (
                  <div key={k} style={{ display: "grid", gridTemplateColumns: "170px 1fr 34px", gap: "0.5rem", alignItems: "center", fontSize: "0.76rem" }}>
                    <span>{METRIC_LABEL[k as keyof Metrics]}</span><Bar value={audit.metrics![k]} color={tone(audit.metrics![k])} /><span style={{ textAlign: "right" }}>{audit.metrics![k]}</span>
                  </div>
                ))}
              </div>
            ) : null}
            {audit.loss ? <p style={{ fontSize: "0.8rem", margin: "1rem 0 0" }}>Estimated opportunity: <b>up to {inr(audit.loss.monthly)} a month</b> <span style={{ color: "var(--text-muted)" }}>(rough estimate)</span></p> : null}
          </div>

          {findings.length ? (
            <div className="card" style={{ marginBottom: "0.9rem" }}>
              <h3 style={{ fontSize: "0.9rem", fontWeight: 700, marginBottom: "0.75rem" }}>What is holding the business back</h3>
              <div style={{ display: "grid", gap: "0.55rem" }}>
                {findings.map((f, i) => (
                  <div key={i} style={{ border: "1px solid var(--border)", borderRadius: "var(--radius-md)", padding: "0.65rem 0.85rem" }}>
                    <span className={`badge ${SEV[f.severity].cls}`} style={{ fontSize: "0.62rem", marginRight: "0.5rem" }}>{SEV[f.severity].label}</span><b style={{ fontSize: "0.84rem" }}>{f.title}</b>
                    <p style={{ fontSize: "0.8rem", color: "var(--text-secondary)", margin: "0.3rem 0 0" }}>{f.detail}</p>
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          <SignalSections audit={audit} onSaved={() => void load()} />
          <DeepSections audit={audit} />
          {audit.profile ? (
            <>
              <h2 style={{ fontSize: "1rem", fontWeight: 800, margin: "1.2rem 0 0.2rem" }}>Google profile details &amp; links</h2>
              <p style={{ fontSize: "0.8rem", color: "var(--text-secondary)", margin: "0 0 0.7rem" }}>Every point from the profile, its Google Maps links, the other maps, social media and ads, each one described.</p>
              <ProfilePoints profile={audit.profile} />
            </>
          ) : null}

          {audit.competitors?.length ? (
            <div className="card" style={{ marginBottom: "0.9rem" }}>
              <h3 style={{ fontSize: "0.9rem", fontWeight: 700, marginBottom: "0.75rem" }}>Nearby competitors</h3>
              <div style={{ display: "grid", gap: "0.6rem" }}>
                {audit.competitors.map((c) => (
                  <div key={c.name} style={{ border: "1px solid var(--border)", borderRadius: "var(--radius-md)", padding: "0.65rem 0.85rem" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", gap: "0.5rem", flexWrap: "wrap" }}><b style={{ fontSize: "0.84rem" }}>{c.name}</b><span style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>{c.rating != null ? `★ ${c.rating}` : ""} {c.reviews != null ? `(${c.reviews} reviews)` : ""} · fame {c.fame}</span></div>
                    {c.insight ? <p style={{ fontSize: "0.78rem", color: "var(--text-secondary)", margin: "0.3rem 0 0" }}>{c.insight}</p> : null}
                  </div>
                ))}
              </div>
            </div>
          ) : <p className="no-print" style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>No nearby competitors were compared (the Maps scraper wasn&apos;t running, or the business has no category or city).</p>}

          {audit.findings.length ? (
            <details className="card" style={{ marginBottom: "0.9rem" }}>
              <summary style={{ cursor: "pointer", fontWeight: 700, fontSize: "0.85rem" }}>Website checks ({audit.findings.length})</summary>
              <div style={{ display: "grid", gap: "0.5rem", marginTop: "0.75rem" }}>
                {audit.findings.map((f, i) => (
                  <div key={i} style={{ fontSize: "0.78rem" }}>
                    <span className={`badge ${f.severity === "critical" ? "badge-danger" : f.severity === "warning" ? "badge-warning" : f.severity === "good" ? "badge-success" : "badge-neutral"}`} style={{ fontSize: "0.6rem", marginRight: "0.4rem" }}>{f.severity}</span>
                    <b>{f.title}</b> <span style={{ color: "var(--text-secondary)" }}>{f.detail}</span>
                  </div>
                ))}
              </div>
            </details>
          ) : null}
        </>
      )}
    </div>
  );
}

export default function AuditReportPage() {
  return <Suspense fallback={null}><Report /></Suspense>;
}
