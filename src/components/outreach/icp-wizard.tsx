"use client";

// The ideal customer profile (ICP) in three steps, like Snov.io's:
//   Step 1  Add your company: a website link the AI Employee can read, then product, company and description
//   Step 2  Add more product details for ICP refinement: what the product does, its key features and its benefits
//   Step 3  Create ideal customer profiles: "Generate ICPs" has the AI Employee write up to three; or write them yourself. Each profile has a name,
//           industry, location, job title, company size and pain points, and is saved as its own ICP.
// The AI Employee (the LM Studio search agent) only restates what the page or the descriptions say; everything can be edited by hand.

import { useState } from "react";
import type { Icp } from "@/lib/outreach/model";
import { hint, lab, row, type Act } from "./api";

const overlay: React.CSSProperties = { position: "fixed", inset: 0, background: "rgba(0,0,0,.55)", zIndex: 120, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 };
const sheet: React.CSSProperties = { background: "var(--bg-panel, #fff)", color: "var(--text-primary)", border: "1px solid var(--border)", borderRadius: 14, width: "min(600px, 100%)", maxHeight: "92vh", display: "flex", flexDirection: "column", boxShadow: "0 20px 60px rgba(0,0,0,.45)" };
const counter: React.CSSProperties = { ...hint, margin: 0, fontSize: "0.72rem" };
const MAX_PROFILES = 5;

interface Profile { id?: string; name: string; industry: string; location: string; jobTitle: string; companySize: string; painPoints: string }
const blank = (): Profile => ({ name: "", industry: "", location: "", jobTitle: "", companySize: "", painPoints: "" });
const complete = (p: Profile) => !!(p.name.trim() && p.industry.trim() && p.location.trim() && p.jobTitle.trim() && p.companySize.trim() && p.painPoints.trim());
const empty = (p: Profile) => !(p.name || p.industry || p.location || p.jobTitle || p.companySize || p.painPoints);
const fromIcp = (i: Icp): Profile => ({ id: i.id, name: i.name, industry: i.persona.industryText || i.persona.industries.join(", "), location: i.persona.locations.join(", "), jobTitle: i.persona.titles.join(", "), companySize: i.persona.sizeText || i.persona.sizes.join(", "), painPoints: i.persona.painPoints });

function Area({ label, required, value, onChange, placeholder, rows = 5 }: { label: string; required?: boolean; value: string; onChange: (v: string) => void; placeholder: string; rows?: number }) {
  return (
    <label style={{ display: "block" }}>
      <div style={{ ...row, justifyContent: "space-between" }}><span style={lab}>{label}{required ? <> <b style={{ color: "#EF4444" }}>*</b></> : null}</span><span style={counter}>{value.length}/5,000</span></div>
      <textarea className="input" aria-label={label} rows={rows} maxLength={5000} placeholder={placeholder} value={value} onChange={(e) => onChange(e.target.value)} style={{ width: "100%", boxSizing: "border-box" }} />
    </label>
  );
}

function Line({ label, max, value, onChange, placeholder, area }: { label: string; max: number; value: string; onChange: (v: string) => void; placeholder: string; area?: boolean }) {
  return (
    <label style={{ display: "block", minWidth: 0 }}>
      <div style={{ ...row, justifyContent: "space-between", flexWrap: "nowrap" }}><span style={lab}>{label} <b style={{ color: "#EF4444" }}>*</b></span><span style={counter}>{value.length}/{max}</span></div>
      {area
        ? <textarea className="input" aria-label={label} rows={4} maxLength={max} placeholder={placeholder} value={value} onChange={(e) => onChange(e.target.value)} style={{ width: "100%", boxSizing: "border-box" }} />
        : <input className="input" aria-label={label} maxLength={max} placeholder={placeholder} value={value} onChange={(e) => onChange(e.target.value)} style={{ width: "100%", boxSizing: "border-box" }} />}
    </label>
  );
}

export function IcpWizard({ act, initial, onClose }: { act: Act; initial?: Icp | null; onClose: (saved?: Icp[]) => void }) {
  const [step, setStep] = useState(1);
  const [site, setSite] = useState(initial?.website ?? "");
  const [product, setProduct] = useState(initial?.product ?? "");
  const [company, setCompany] = useState(initial?.company ?? "");
  const [description, setDescription] = useState(initial?.description ?? "");
  const [productDescription, setProductDescription] = useState(initial?.productDescription ?? "");
  const [features, setFeatures] = useState(initial?.features ?? "");
  const [benefits, setBenefits] = useState(initial?.benefits ?? "");
  const [profiles, setProfiles] = useState<Profile[]>(initial ? [fromIcp(initial)] : [blank()]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const editing = !!initial;

  const ok1 = product.trim() && company.trim() && description.trim().length >= 20;
  const ok2 = productDescription.trim().length >= 20;
  const ok3 = profiles.length > 0 && profiles.every(complete);
  const ok = [ok1, ok2, ok3][step - 1];
  const set = (i: number, patch: Partial<Profile>) => setProfiles(profiles.map((p, k) => (k === i ? { ...p, ...patch } : p)));
  const title = step === 1 ? "Add your company" : step === 2 ? "Add more product details for ICP refinement" : "Create ideal customer profiles";

  async function fromSite() {
    setBusy(true); setMsg("");
    const r = await act({ action: "icpSite", url: site });
    setBusy(false);
    if (!r.ok) { setMsg(r.error); return; }
    setCompany(String(r.data.company ?? "")); setProduct(String(r.data.product ?? "")); setDescription(String(r.data.description ?? ""));
    if (!productDescription.trim()) setProductDescription(String(r.data.description ?? ""));
    setMsg(r.data.why ? String(r.data.why) : "Written by the AI Employee from what the page says. Read it and edit anything that is not right.");
  }
  async function generate() {
    setBusy(true); setMsg("");
    const r = await act({ action: "icpGenerate", company, product, description, productDescription, features, benefits });
    setBusy(false);
    if (!r.ok) { setMsg(r.error); return; }
    const d = r.data as unknown as { icps: Omit<Profile, "id">[]; engine: string; why: string };
    if (!d.icps.length) { setMsg(d.why); return; }
    const kept = profiles.filter((p) => !empty(p));
    setProfiles([...kept, ...d.icps].slice(0, MAX_PROFILES));
    setMsg("Generated by the AI Employee from your descriptions. Read each profile, fill in anything it left empty, and change what is not right.");
  }
  async function save() {
    setBusy(true); setMsg("");
    const r = await act({ action: "saveIcps", website: site, company, product, description, productDescription, features, benefits, profiles });
    setBusy(false);
    if (!r.ok) { setMsg(r.error); return; }
    onClose(r.data.icps as unknown as Icp[]);
  }

  return (
    <div style={overlay} onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div role="dialog" aria-label={title} style={sheet}>
        <div style={{ ...row, justifyContent: "space-between", padding: "14px 20px", borderBottom: "1px solid var(--border)", flexWrap: "nowrap" }}>
          <span style={{ ...row, flexWrap: "nowrap", gap: 10 }}>
            {step > 1 ? <button className="btn btn-ghost" aria-label="Back" onClick={() => { setStep(step - 1); setMsg(""); }} style={{ padding: "2px 8px", fontSize: "1.1rem" }}>←</button> : null}
            <strong style={{ fontSize: "1.05rem" }}>{title}</strong>
          </span>
          <span style={{ ...hint, whiteSpace: "nowrap" }}>Step {step}/3</span>
        </div>
        <div style={{ padding: 20, overflowY: "auto" }}>
          {step === 1 ? (
            <>
              <p style={{ ...hint, marginTop: 0 }}>Start by telling us about your company: the more, the better. This helps the AI Employee describe your ideal customer and write connection notes that fit.</p>
              <div style={{ borderRadius: 12, padding: 14, background: "linear-gradient(135deg, rgba(124,58,237,.12), rgba(236,72,153,.08))", marginBottom: 12 }}>
                <div style={{ fontSize: "0.88rem", fontWeight: 600 }}>Add a website link to the product or service you&apos;re selling, and let the AI Employee write your company and product descriptions.</div>
                <span style={{ ...lab, marginTop: 10 }}>Product or service website link</span>
                <div style={{ ...row, flexWrap: "nowrap" }}>
                  <input className="input" aria-label="Product or service website link" placeholder="yourcompany.com/product" value={site} onChange={(e) => setSite(e.target.value)} style={{ flex: 1, minWidth: 0 }} />
                  <button className="btn btn-primary" disabled={busy || !site.trim()} onClick={fromSite}>✦ Generate description with AI</button>
                </div>
              </div>
              <p style={hint}>You can also fill out all fields manually.</p>
              <div style={{ background: "var(--bg-hover, rgba(127,127,127,.07))", borderRadius: 12, padding: 14, display: "grid", gap: 12 }}>
                <label><div style={{ ...row, justifyContent: "space-between" }}><span style={lab}>Product or service name <b style={{ color: "#EF4444" }}>*</b></span><span style={counter}>{product.length}/100</span></div>
                  <input className="input" aria-label="Product or service name" maxLength={100} placeholder="A product or service you're selling" value={product} onChange={(e) => setProduct(e.target.value)} style={{ width: "100%", boxSizing: "border-box" }} /></label>
                <label><div style={{ ...row, justifyContent: "space-between" }}><span style={lab}>Company name <b style={{ color: "#EF4444" }}>*</b></span><span style={counter}>{company.length}/100</span></div>
                  <input className="input" aria-label="Company name" maxLength={100} placeholder="Your company or brand name" value={company} onChange={(e) => setCompany(e.target.value)} style={{ width: "100%", boxSizing: "border-box" }} /></label>
                <Area label="Company description" required value={description} onChange={setDescription} placeholder="Be as specific as possible. The fuller your description is now, the more convincing your messaging will be at the end. You can also generate the description with AI." />
              </div>
            </>
          ) : null}

          {step === 2 ? (
            <>
              <p style={{ ...hint, marginTop: 0 }}>Tell us about your product or service: key features, benefits, what makes it shine. The more you share, the sharper your ICPs will be.</p>
              <div style={{ background: "var(--bg-hover, rgba(127,127,127,.07))", borderRadius: 12, padding: 14, display: "grid", gap: 14 }}>
                <Area label="Product or service description" required value={productDescription} onChange={setProductDescription} placeholder="Tell us what your product or service does: what it's for and why it's valuable. Don't worry about it being perfect." />
                <Area label="Key features" value={features} onChange={setFeatures} placeholder="What features make your product or service stand out? How is it different from what your competitors offer?" />
                <Area label="Benefits" value={benefits} onChange={setBenefits} placeholder="How does your solution make life easier or better for your customers? Think about the wins they get." />
              </div>
            </>
          ) : null}

          {step === 3 ? (
            <>
              <p style={{ ...hint, marginTop: 0 }}>Let the AI Employee generate strong ICPs you can choose from to target your best-fit audience.</p>
              <div style={{ ...row, justifyContent: "space-between", borderRadius: 12, padding: 14, background: "linear-gradient(135deg, rgba(124,58,237,.12), rgba(236,72,153,.08))", marginBottom: 12, flexWrap: "nowrap" }}>
                <div><div style={{ ...hint, margin: 0 }}>Product or service name</div><strong>{product || "—"}</strong></div>
                <button className="btn btn-primary" disabled={busy || editing} title={editing ? "Generating adds new profiles; this one is being edited" : undefined} onClick={generate}>✦ Generate ICPs</button>
              </div>
              <p style={hint}>You can also create an ICP manually.</p>
              <div style={{ display: "grid", gap: 12 }}>
                {profiles.map((p, i) => (
                  <div key={i} style={{ background: "var(--bg-hover, rgba(127,127,127,.07))", borderRadius: 12, overflow: "hidden" }}>
                    <div style={{ ...row, justifyContent: "space-between", padding: "10px 14px", borderBottom: "1px solid var(--border)", flexWrap: "nowrap" }}>
                      <strong style={{ fontSize: "0.9rem" }}>Ideal customer profile #{i + 1}</strong>
                      {profiles.length > 1 && !p.id ? <button className="btn btn-ghost" aria-label={`Remove profile ${i + 1}`} onClick={() => setProfiles(profiles.filter((_, k) => k !== i))} style={{ padding: "0 8px" }}>✕</button> : null}
                    </div>
                    <div style={{ padding: 14, display: "grid", gap: 12, gridTemplateColumns: "1fr 1fr" }}>
                      <div style={{ gridColumn: "1 / -1" }}><Line label="Name" max={100} value={p.name} onChange={(v) => set(i, { name: v })} placeholder="How would you name this ICP?" /></div>
                      <Line label="Industry" max={200} value={p.industry} onChange={(v) => set(i, { industry: v })} placeholder="e.g. Marketing services" />
                      <Line label="Location" max={200} value={p.location} onChange={(v) => set(i, { location: v })} placeholder="e.g. New York, NY" />
                      <Line label="Job title" max={200} value={p.jobTitle} onChange={(v) => set(i, { jobTitle: v })} placeholder="e.g. Marketing director" />
                      <Line label="Company size" max={200} value={p.companySize} onChange={(v) => set(i, { companySize: v })} placeholder="e.g. 10-50 employees" />
                      <div style={{ gridColumn: "1 / -1" }}><Line label="Pain Points" max={500} area value={p.painPoints} onChange={(v) => set(i, { painPoints: v })} placeholder="What challenges does your audience face? List a few." /></div>
                    </div>
                  </div>
                ))}
              </div>
            </>
          ) : null}
          {msg ? <p role="status" style={{ ...hint, color: "var(--text-primary)", marginTop: 12 }}>{msg}</p> : null}
        </div>
        <div style={{ ...row, justifyContent: "space-between", padding: "14px 20px", borderTop: "1px solid var(--border)", flexWrap: "nowrap" }}>
          <button className="btn btn-secondary" onClick={() => onClose()}>Cancel</button>
          <span style={{ ...row, flexWrap: "nowrap" }}>
            {step === 3 && !editing ? <button className="btn btn-secondary" disabled={busy || profiles.length >= MAX_PROFILES} onClick={() => setProfiles([...profiles, blank()])}>+ Add custom ICP</button> : null}
            {step < 3 ? <button className="btn btn-primary" disabled={busy || !ok} onClick={() => { setStep(step + 1); setMsg(""); }}>Next</button> : <button className="btn btn-primary" disabled={busy || !ok} onClick={save}>Save</button>}
          </span>
        </div>
      </div>
    </div>
  );
}
