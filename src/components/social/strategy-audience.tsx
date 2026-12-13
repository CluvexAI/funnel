"use client";

// Social Media > Strategy > Audience: the company and product forms, and the ideal customer profiles (ICPs). The three pieces are also the three steps of the setup wizard.

import { useCallback, useEffect, useState } from "react";
import { PLATFORMS } from "@/lib/social/shared";
import { LIMITS_AI, type CompanyProfile, type Icp, type ProductDetails } from "@/lib/social-ai/rules";
import { api } from "./api";
import { card, input, label, muted } from "./ui";
import { confirmDialog } from "@/components/ui/dialogs";

export const ERR = { color: "#EF4444", fontSize: "0.84rem", margin: 0 } as const;

/** A text field with its counter ("12 / 100"), so a limit is never a surprise. */
export function Field({ id, name, value, max, onChange, rows, placeholder, hint }: { id: string; name: string; value: string; max: number; onChange: (v: string) => void; rows?: number; placeholder?: string; hint?: string }) {
  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
        <label htmlFor={id} style={label}>{name}</label>
        <span style={{ ...muted, fontSize: "0.7rem" }} aria-label={`${name} length`}>{value.length} / {max}</span>
      </div>
      {rows ? <textarea id={id} rows={rows} maxLength={max} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} style={{ ...input, resize: "vertical" }} />
        : <input id={id} maxLength={max} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} style={input} />}
      {hint ? <div style={{ ...muted, fontSize: "0.74rem", marginTop: 3 }}>{hint}</div> : null}
    </div>
  );
}

const LANGUAGES: [string, string][] = [["en", "English"], ["hi", "Hindi"], ["bn", "Bengali"], ["es", "Spanish"], ["fr", "French"], ["de", "German"], ["pt", "Portuguese"], ["ar", "Arabic"], ["id", "Indonesian"]];

// ─── Step 1: company ────────────────────────────────────────────────────────

export function CompanyForm({ brandId, onSaved, onProductDraft }: { brandId: string; onSaved?: (c: CompanyProfile) => void; onProductDraft?: (p: Partial<ProductDetails>) => void }) {
  const [f, setF] = useState({ productName: "", companyName: "", companyDescription: "", websiteUrl: "", language: "en" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  useEffect(() => { void api.company(brandId).then((r) => { if (r.ok && r.data.company) { const c = r.data.company; setF({ productName: c.productName, companyName: c.companyName, companyDescription: c.companyDescription, websiteUrl: c.websiteUrl, language: c.language }); } }); }, [brandId]);
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));

  const generate = async () => {
    setBusy(true); setError(""); setNote("");
    const r = await api.draftCompany(brandId, f.websiteUrl.trim(), f.language);
    setBusy(false);
    if (!r.ok) { setError(r.error); return; }
    const d = r.data.draft;
    setF((x) => ({ ...x, productName: x.productName || d.company.productName || "", companyName: x.companyName || d.company.companyName || "", companyDescription: d.company.companyDescription || x.companyDescription }));
    onProductDraft?.(d.product);
    setNote("Drafted from your website. Read it and fix anything that is not right before you continue.");
  };
  const save = async () => {
    setBusy(true); setError("");
    const r = await api.saveCompany(brandId, f);
    setBusy(false);
    if (!r.ok) { setError(r.error); return null; }
    onSaved?.(r.data.company);
    setNote("Saved.");
    return r.data.company;
  };
  return (
    <div style={{ display: "grid", gap: 12 }} data-testid="company-form">
      <div style={{ display: "grid", gap: 12, gridTemplateColumns: "repeat(auto-fit,minmax(220px,1fr))" }}>
        <Field id="co-product" name="Product or service name" value={f.productName} max={LIMITS_AI.name} onChange={set("productName")} />
        <Field id="co-company" name="Company name" value={f.companyName} max={LIMITS_AI.company} onChange={set("companyName")} />
      </div>
      <div style={{ display: "grid", gap: 12, gridTemplateColumns: "2fr 1fr" }}>
        <div><label htmlFor="co-web" style={label}>Website (optional)</label><input id="co-web" value={f.websiteUrl} maxLength={500} placeholder="https://" onChange={(e) => set("websiteUrl")(e.target.value)} style={input} /></div>
        <div><label htmlFor="co-lang" style={label}>Language</label><select id="co-lang" value={f.language} onChange={(e) => set("language")(e.target.value)} style={input}>{LANGUAGES.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
      </div>
      <Field id="co-desc" name="Company description" value={f.companyDescription} max={LIMITS_AI.description} rows={6} onChange={set("companyDescription")} placeholder="What the company does, who it serves, what makes it different." hint="The more detail you give, the better the profiles and posts. Posts only use facts written here." />
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        <button type="button" className="btn-secondary" disabled={busy || !f.websiteUrl.trim()} onClick={() => void generate()} title={f.websiteUrl.trim() ? "" : "Enter the website first"}>{busy ? "Working…" : "Generate description with AI"}</button>
        <button type="button" className="btn-primary" disabled={busy} onClick={() => void save()}>Save company</button>
        {note ? <span role="status" style={muted}>{note}</span> : null}
      </div>
      {error ? <p role="alert" style={ERR}>{error}</p> : null}
    </div>
  );
}

// ─── Step 2: product ────────────────────────────────────────────────────────

export function ProductForm({ brandId, draft, onSaved }: { brandId: string; draft?: Partial<ProductDetails> | null; onSaved?: () => void }) {
  const [f, setF] = useState({ description: "", features: "", benefits: "" });
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { void api.product(brandId).then((r) => { if (r.ok && r.data.product) setF({ description: r.data.product.description, features: r.data.product.features, benefits: r.data.product.benefits }); }); }, [brandId]);
  useEffect(() => { if (draft) setF((x) => ({ description: x.description || draft.description || "", features: x.features || draft.features || "", benefits: x.benefits || draft.benefits || "" })); }, [draft]);
  const save = async () => {
    setBusy(true); setError("");
    const r = await api.saveProduct(brandId, f);
    setBusy(false);
    if (!r.ok) { setError(r.error); return; }
    setNote("Saved."); onSaved?.();
  };
  return (
    <div style={{ display: "grid", gap: 12 }} data-testid="product-form">
      <Field id="pr-desc" name="Product description" value={f.description} max={LIMITS_AI.description} rows={4} onChange={(v) => setF({ ...f, description: v })} />
      <Field id="pr-feat" name="Key features (one per line)" value={f.features} max={LIMITS_AI.features} rows={4} onChange={(v) => setF({ ...f, features: v })} />
      <Field id="pr-ben" name="Key benefits (one per line)" value={f.benefits} max={LIMITS_AI.benefits} rows={4} onChange={(v) => setF({ ...f, benefits: v })} />
      <div style={{ display: "flex", gap: 8, alignItems: "center" }}><button type="button" className="btn-primary" disabled={busy} onClick={() => void save()}>Save product details</button>{note ? <span role="status" style={muted}>{note}</span> : null}</div>
      {error ? <p role="alert" style={ERR}>{error}</p> : null}
    </div>
  );
}

// ─── Step 3: ideal customer profiles ────────────────────────────────────────

const BLANK = { type: "b2b" as "b2b" | "b2c", name: "", industry: "", location: "", jobTitle: "", companySize: "", ageRange: "", interests: "", buyingTriggers: "", painPoints: "", goals: "", objections: "", platforms: [] as string[] };

function IcpForm({ initial, onSave, onCancel, busy }: { initial?: Icp; onSave: (v: typeof BLANK) => void; onCancel: () => void; busy: boolean }) {
  const [f, setF] = useState<typeof BLANK>(initial ? { ...BLANK, ...initial, platforms: [...initial.platforms] } : BLANK);
  const set = (k: keyof typeof BLANK) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const publishers = PLATFORMS.filter((p) => p.publish);
  return (
    <div style={{ ...card, padding: "0.9rem 1rem", display: "grid", gap: 10 }} data-testid="icp-form">
      <div role="radiogroup" aria-label="Customer type" style={{ display: "flex", gap: 8 }}>
        {([["b2b", "Business (B2B)"], ["b2c", "Consumer (B2C)"]] as const).map(([k, l]) => (
          <button key={k} type="button" role="radio" aria-checked={f.type === k} className={f.type === k ? "btn-primary" : "btn-secondary"} onClick={() => setF({ ...f, type: k })}>{l}</button>
        ))}
      </div>
      <Field id="icp-name" name="Name" value={f.name} max={LIMITS_AI.name} onChange={set("name")} placeholder="For example: Restaurant owners in Pune" />
      <div style={{ display: "grid", gap: 10, gridTemplateColumns: "repeat(auto-fit,minmax(200px,1fr))" }}>
        <Field id="icp-industry" name="Industry" value={f.industry} max={LIMITS_AI.industry} onChange={set("industry")} />
        <Field id="icp-location" name="Location" value={f.location} max={LIMITS_AI.location} onChange={set("location")} />
        {f.type === "b2b" ? <Field id="icp-job" name="Job title" value={f.jobTitle} max={LIMITS_AI.jobTitle} onChange={set("jobTitle")} /> : <Field id="icp-age" name="Age range" value={f.ageRange} max={100} onChange={set("ageRange")} placeholder="25 to 40" />}
        {f.type === "b2b" ? <Field id="icp-size" name="Company size" value={f.companySize} max={LIMITS_AI.companySize} onChange={set("companySize")} placeholder="1-10 employees" /> : <Field id="icp-interests" name="Interests" value={f.interests} max={LIMITS_AI.other} onChange={set("interests")} />}
      </div>
      {f.type === "b2c" ? <Field id="icp-triggers" name="Buying triggers" value={f.buyingTriggers} max={LIMITS_AI.other} onChange={set("buyingTriggers")} /> : null}
      <Field id="icp-pain" name="Pain points (one per line)" value={f.painPoints} max={LIMITS_AI.painPoints} rows={3} onChange={set("painPoints")} hint="The problems this customer has. Posts are built from these." />
      <div style={{ display: "grid", gap: 10, gridTemplateColumns: "repeat(auto-fit,minmax(220px,1fr))" }}>
        <Field id="icp-goals" name="Goals (optional)" value={f.goals} max={LIMITS_AI.other} onChange={set("goals")} />
        <Field id="icp-obj" name="Objections (optional)" value={f.objections} max={LIMITS_AI.other} onChange={set("objections")} />
      </div>
      <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
        <legend style={label}>Where they spend time</legend>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          {publishers.map((p) => {
            const on = f.platforms.includes(p.key);
            return <button key={p.key} type="button" aria-pressed={on} className={on ? "btn-primary" : "btn-secondary"} style={{ padding: "3px 10px", fontSize: "0.78rem" }} onClick={() => setF({ ...f, platforms: on ? f.platforms.filter((x) => x !== p.key) : [...f.platforms, p.key] })}>{p.label}</button>;
          })}
        </div>
      </fieldset>
      <div style={{ display: "flex", gap: 8 }}>
        <button type="button" className="btn-primary" disabled={busy} onClick={() => onSave(f)}>Save profile</button>
        <button type="button" className="btn-secondary" onClick={onCancel}>Cancel</button>
      </div>
    </div>
  );
}

export function IcpManager({ brandId, onChange }: { brandId: string; onChange?: (icps: Icp[]) => void }) {
  const [icps, setIcps] = useState<Icp[]>([]);
  const [editing, setEditing] = useState<Icp | "new" | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const load = useCallback(async () => {
    const r = await api.icps(brandId);
    if (r.ok) { setIcps(r.data.icps); onChange?.(r.data.icps); } else setError(r.error);
  }, [brandId, onChange]);
  useEffect(() => { void load(); }, [load]);

  const run = async (p: Promise<{ ok: true } | { ok: false; error: string }>, done?: string) => {
    setBusy(true); setError(""); setNote("");
    const r = await p;
    setBusy(false);
    if (!r.ok) { setError(r.error); return false; }
    if (done) setNote(done);
    await load();
    return true;
  };
  const generate = () => run(api.generateIcps(brandId), "New profiles added. Check them and edit anything that is not right.");
  const save = async (v: typeof BLANK) => {
    const ok = await run(editing && editing !== "new" ? api.updateIcp(brandId, editing.id, v) : api.addIcps(brandId, [v]));
    if (ok) setEditing(null);
  };
  return (
    <div style={{ display: "grid", gap: 10 }} data-testid="icp-manager">
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        <button type="button" className="btn-primary" disabled={busy} onClick={() => void generate()}>{busy ? "Working…" : "Generate ICPs"}</button>
        <button type="button" className="btn-secondary" disabled={busy || icps.length >= LIMITS_AI.icps} onClick={() => setEditing("new")}>＋ Add custom ICP</button>
        <span style={muted}>{icps.length} of {LIMITS_AI.icps} profiles</span>
        {note ? <span role="status" style={muted}>{note}</span> : null}
      </div>
      {error ? <p role="alert" style={ERR}>{error}</p> : null}
      {editing ? <IcpForm key={editing === "new" ? "new" : editing.id} initial={editing === "new" ? undefined : editing} busy={busy} onSave={(v) => void save(v)} onCancel={() => setEditing(null)} /> : null}
      {icps.length === 0 && !editing ? <p style={muted}>No profiles yet. Generate some from your company details, or add your own.</p> : null}
      <div style={{ display: "grid", gap: 10, gridTemplateColumns: "repeat(auto-fill,minmax(300px,1fr))" }}>
        {icps.map((p) => (
          <article key={p.id} style={{ ...card, padding: "0.8rem 1rem", display: "grid", gap: 6, alignContent: "start" }} aria-label={p.name}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "flex-start" }}>
              <b style={{ fontSize: "0.92rem" }}>{p.name}</b>
              <span style={{ display: "flex", gap: 4, flexWrap: "wrap", justifyContent: "flex-end" }}>
                {p.primary ? <span style={{ fontSize: "0.68rem", fontWeight: 700, padding: "2px 8px", borderRadius: 999, background: "color-mix(in srgb, var(--accent) 20%, transparent)", color: "var(--accent)" }}>Primary</span> : null}
                <span style={{ ...muted, fontSize: "0.68rem", border: "1px solid var(--border)", borderRadius: 999, padding: "2px 8px" }}>{p.type === "b2b" ? "B2B" : "B2C"}</span>
                <span style={{ ...muted, fontSize: "0.68rem" }}>{p.source === "ai" ? "suggested" : "written by you"}</span>
              </span>
            </div>
            <div style={muted}>{[p.type === "b2b" ? p.jobTitle : p.ageRange, p.industry, p.location, p.type === "b2b" ? p.companySize : ""].filter(Boolean).join(" · ")}</div>
            <div style={{ ...muted, fontSize: "0.78rem", whiteSpace: "pre-line" }}>{p.painPoints}</div>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 2 }}>
              <button type="button" className="btn-secondary" style={{ padding: "2px 9px", fontSize: "0.74rem" }} onClick={() => setEditing(p)}>Edit</button>
              {!p.primary ? <button type="button" className="btn-secondary" style={{ padding: "2px 9px", fontSize: "0.74rem" }} disabled={busy} onClick={() => void run(api.icpAction(brandId, p.id, "primary"))}>Make primary</button> : null}
              <button type="button" className="btn-secondary" style={{ padding: "2px 9px", fontSize: "0.74rem" }} disabled={busy} onClick={() => void run(api.icpAction(brandId, p.id, "duplicate"))}>Duplicate</button>
              <button type="button" className="btn-secondary" style={{ padding: "2px 9px", fontSize: "0.74rem" }} disabled={busy} onClick={() => void run(api.icpAction(brandId, p.id, "archive"))}>Archive</button>
              <button type="button" className="btn-secondary" style={{ padding: "2px 9px", fontSize: "0.74rem" }} disabled={busy} onClick={async () => { if ((await confirmDialog(`Delete "${p.name}"?`))) void run(api.deleteIcp(brandId, p.id)); }}>Delete</button>
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}

/** The Audience area: the three pieces one under the other. */
export function AudienceArea({ brandId }: { brandId: string }) {
  const [draft, setDraft] = useState<Partial<ProductDetails> | null>(null);
  return (
    <div style={{ display: "grid", gap: "1rem" }}>
      <section style={{ ...card, padding: "1rem 1.2rem" }} aria-label="Company"><h2 style={{ margin: "0 0 0.7rem", fontSize: "1rem" }}>1. Company</h2><CompanyForm brandId={brandId} onProductDraft={setDraft} /></section>
      <section style={{ ...card, padding: "1rem 1.2rem" }} aria-label="Product details"><h2 style={{ margin: "0 0 0.7rem", fontSize: "1rem" }}>2. Product details</h2><ProductForm brandId={brandId} draft={draft} /></section>
      <section style={{ ...card, padding: "1rem 1.2rem" }} aria-label="Ideal customer profiles"><h2 style={{ margin: "0 0 0.7rem", fontSize: "1rem" }}>3. Ideal customer profiles</h2><IcpManager brandId={brandId} /></section>
    </div>
  );
}
