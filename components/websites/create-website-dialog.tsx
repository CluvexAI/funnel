"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { DASHBOARD_COLOURS } from "@/lib/dashboard-colour";
import { CATEGORIES } from "@/lib/white-label/tools";
import { GOALS, GOAL_LABEL, PAGE_KEYS, PAGE_LABEL, TONES, type PageKey } from "@/lib/websites/site-plan";
import { TEMPLATES } from "@/lib/websites/templates";
import { Modal } from "./modal";
import { TemplateGallery } from "./template-gallery";

type Choice = "blank" | "ai" | "template";
type Step = "choose" | "ai" | "generating" | "templates";

const lab: React.CSSProperties = { display: "block", fontSize: "0.78rem", fontWeight: 600, color: "var(--text-label)", marginBottom: "0.3rem" };
const hint: React.CSSProperties = { fontSize: "0.7rem", color: "var(--text-muted)", marginTop: "0.25rem" };

async function post<T = Record<string, unknown>>(url: string, body: unknown, signal?: AbortSignal): Promise<{ ok: boolean; error?: string; data: T }> {
  try {
    const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal });
    const j = (await res.json().catch(() => ({}))) as T & { ok?: boolean; error?: string };
    return { ok: res.ok && j.ok !== false, error: j.error, data: j };
  } catch (e) { return { ok: false, error: (e as Error).name === "AbortError" ? "Cancelled." : "Could not reach the server.", data: {} as T }; }
}

const CARDS: { key: Choice; title: string; caption: string; bg: string }[] = [
  { key: "blank", title: "From blank", caption: "Design from scratch using the funnel builder.", bg: "var(--bg-elevated)" },
  { key: "ai", title: "Build with AI", caption: "Whip it up with AI in just a few seconds!", bg: "linear-gradient(135deg, color-mix(in srgb, #8B5CF6 35%, transparent), color-mix(in srgb, #6366F1 12%, transparent))" },
  { key: "template", title: "From templates", caption: `${TEMPLATES.length} prebuilt websites to start from.`, bg: "linear-gradient(135deg, color-mix(in srgb, #FB923C 32%, transparent), color-mix(in srgb, #F43F5E 10%, transparent))" },
];

export function CreateWebsiteDialog({ onClose, canCreate, blockedReason, businessName }: { onClose: () => void; canCreate: boolean; blockedReason: string; businessName: string }) {
  const router = useRouter();
  const [choice, setChoice] = useState<Choice>("blank");
  const [step, setStep] = useState<Step>("choose");
  const [name, setName] = useState("");
  const [nameErr, setNameErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const open = (id: string) => router.push(`/website-builder/${id}/editor`);

  const createBlank = async () => {
    const n = name.trim();
    if (n.length < 2 || n.length > 60) { setNameErr("Enter a name (2–60 characters)."); return; }
    setBusy(true); setErr("");
    const r = await post<{ id?: string }>("/api/websites", { mode: "blank", name: n });
    setBusy(false);
    if (!r.ok || !r.data.id) { setErr(r.error ?? "Could not create the website."); return; }
    open(r.data.id);
  };

  const primary = step === "choose" ? (
    <button type="button" className="btn btn-primary" disabled={busy || !canCreate} onClick={() => { if (choice === "blank") void createBlank(); else setStep(choice === "ai" ? "ai" : "templates"); }}>
      {choice === "blank" ? (busy ? "Creating…" : "Create") : choice === "ai" ? "Continue" : "Browse templates"}
    </button>
  ) : null;

  if (step === "ai" || step === "generating") return <AiBrief step={step} setStep={setStep} onClose={onClose} onDone={open} defaultName={businessName} />;
  if (step === "templates") return <TemplateGallery onBack={() => setStep("choose")} onClose={onClose} onDone={open} />;

  return (
    <Modal title="Create new website" onClose={onClose} footer={<>
      {err ? <span role="alert" style={{ color: "var(--danger, #EF4444)", fontSize: "0.78rem", marginRight: "auto" }}>{err}</span> : null}
      <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
      {primary}
    </>}>
      {!canCreate ? <p role="alert" style={{ color: "var(--warning, #EAB308)", fontSize: "0.85rem" }}>{blockedReason || "You have reached your website limit."} Ask support to raise it.</p> : null}
      <div role="radiogroup" aria-label="How do you want to start?" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))", gap: "0.8rem" }}
        onKeyDown={(e) => {
          const i = CARDS.findIndex((c) => c.key === choice);
          if (e.key === "ArrowRight" || e.key === "ArrowDown") { e.preventDefault(); setChoice(CARDS[(i + 1) % 3].key); }
          if (e.key === "ArrowLeft" || e.key === "ArrowUp") { e.preventDefault(); setChoice(CARDS[(i + 2) % 3].key); }
        }}>
        {CARDS.map((c) => {
          const on = choice === c.key;
          return (
            <div key={c.key} role="radio" aria-checked={on} tabIndex={on ? 0 : -1} onClick={() => setChoice(c.key)}
              style={{ cursor: "pointer", borderRadius: 14, padding: "0.9rem", background: c.bg, border: on ? "2px solid var(--accent)" : "1px solid var(--border)", display: "grid", gap: "0.6rem", alignContent: "start", minHeight: 170 }}>
              {c.key === "blank" ? (
                <div style={{ border: "1px dashed var(--border)", borderRadius: 10, padding: "0.6rem" }}>
                  <label style={lab} htmlFor="ws-name">Website name <span style={{ color: "var(--danger, #EF4444)" }}>*</span></label>
                  <input id="ws-name" className="input" style={{ width: "100%", boxSizing: "border-box" }} placeholder="e.g. Sales website" value={name} maxLength={60} aria-invalid={!!nameErr}
                    onChange={(e) => { setName(e.target.value); setNameErr(""); }} onFocus={() => setChoice("blank")} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void createBlank(); } e.stopPropagation(); }} />
                  {nameErr ? <p role="alert" style={{ ...hint, color: "var(--danger, #EF4444)" }}>{nameErr}</p> : null}
                </div>
              ) : <div aria-hidden style={{ height: 66, borderRadius: 10, background: "color-mix(in srgb, var(--text-primary) 8%, transparent)", display: "grid", placeItems: "center", fontSize: "1.6rem" }}>{c.key === "ai" ? "✨" : "🧩"}</div>}
              <div style={{ fontWeight: 800 }}>{c.key === "ai" ? "Generate using AI" : c.title}</div>
              <div style={{ fontSize: "0.78rem", color: "var(--text-muted)" }}>{c.caption}</div>
              {c.key === "ai" ? <div style={{ fontSize: "0.7rem", color: "var(--text-muted)" }}>Uses build credits.</div> : null}
            </div>
          );
        })}
      </div>
    </Modal>
  );
}

// ─── Build with AI ──────────────────────────────────────────────────────────

const STAGES = ["Understanding your business…", "Writing your pages…", "Designing…", "Almost ready…"];

function AiBrief({ step, setStep, onClose, onDone, defaultName }: { step: Step; setStep: (s: Step) => void; onClose: () => void; onDone: (id: string) => void; defaultName: string }) {
  const [f, setF] = useState({ businessName: defaultName, description: "", category: "Other", city: "", phone: "", whatsapp: "", email: "", hours: "", goal: "leads", tone: "friendly", language: "English", accent: "" });
  const [pages, setPages] = useState<PageKey[]>(["home", "about", "services", "contact"]);
  const [err, setErr] = useState("");
  const [stage, setStage] = useState(0);
  const abort = useRef<AbortController | null>(null);
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));

  useEffect(() => {
    if (step !== "generating") return;
    const t = window.setInterval(() => setStage((s) => Math.min(s + 1, STAGES.length - 1)), 4000);
    return () => window.clearInterval(t);
  }, [step]);

  const generate = async () => {
    if (f.businessName.trim().length < 2) { setErr("Enter the business name."); return; }
    if (f.description.trim().length < 10) { setErr("Say a little about what the business does (a sentence or two)."); return; }
    setErr(""); setStage(0); setStep("generating");
    abort.current = new AbortController();
    const timeout = window.setTimeout(() => abort.current?.abort(), 60_000);
    const r = await post<{ id?: string }>("/api/websites/generate", { ...f, pages, accent: f.accent || undefined }, abort.current.signal);
    window.clearTimeout(timeout);
    if (r.ok && r.data.id) { onDone(r.data.id); return; }
    setErr(r.error ?? "Could not build the website. Try again."); setStep("ai");
  };

  if (step === "generating") {
    return (
      <Modal title="Building your website" onClose={() => undefined} footer={<button type="button" className="btn btn-secondary" onClick={() => { abort.current?.abort(); setStep("ai"); }}>Cancel</button>}>
        <div role="status" style={{ textAlign: "center", padding: "2rem 0" }}>
          <div aria-hidden style={{ fontSize: "2rem" }}>✨</div>
          <p style={{ fontWeight: 700 }}>{STAGES[stage]}</p>
          <p style={hint}>This usually takes a few seconds. You will be taken to the editor when it is ready.</p>
        </div>
      </Modal>
    );
  }
  return (
    <Modal title="Build with AI" onClose={onClose} footer={<>
      {err ? <span role="alert" style={{ color: "var(--danger, #EF4444)", fontSize: "0.78rem", marginRight: "auto" }}>{err}</span> : null}
      <button type="button" className="btn btn-secondary" onClick={() => setStep("choose")}>Back</button>
      <button type="button" className="btn btn-primary" onClick={generate}>Generate website</button>
    </>}>
      <div style={{ display: "grid", gap: "0.85rem" }}>
        <p style={{ ...hint, marginTop: 0 }}>The AI only uses what you type here. Anything it cannot know (prices, photos, reviews) is left as a clear placeholder for you to fill in. Your details are sent to the configured AI provider to write the text.</p>
        <div><label style={lab} htmlFor="ai-n">Business name *</label><input id="ai-n" className="input" style={{ width: "100%", boxSizing: "border-box" }} maxLength={60} value={f.businessName} onChange={(e) => set("businessName", e.target.value)} /></div>
        <div><label style={lab} htmlFor="ai-d">What does the business do? *</label><textarea id="ai-d" className="input" style={{ width: "100%", boxSizing: "border-box", minHeight: 72 }} maxLength={600} value={f.description} onChange={(e) => set("description", e.target.value)} placeholder="e.g. A family-run gym in Kolkata with personal trainers and morning batches." /></div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(180px,1fr))", gap: "0.75rem" }}>
          <div><label style={lab} htmlFor="ai-c">Business category</label><select id="ai-c" className="input" style={{ width: "100%" }} value={f.category} onChange={(e) => set("category", e.target.value)}>{CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select></div>
          <div><label style={lab} htmlFor="ai-ci">City / area</label><input id="ai-ci" className="input" style={{ width: "100%", boxSizing: "border-box" }} value={f.city} onChange={(e) => set("city", e.target.value)} /></div>
          <div><label style={lab} htmlFor="ai-p">Phone</label><input id="ai-p" inputMode="tel" className="input" style={{ width: "100%", boxSizing: "border-box" }} value={f.phone} onChange={(e) => set("phone", e.target.value)} /></div>
          <div><label style={lab} htmlFor="ai-w">WhatsApp</label><input id="ai-w" inputMode="tel" className="input" style={{ width: "100%", boxSizing: "border-box" }} value={f.whatsapp} onChange={(e) => set("whatsapp", e.target.value)} /></div>
          <div><label style={lab} htmlFor="ai-e">Email</label><input id="ai-e" type="email" className="input" style={{ width: "100%", boxSizing: "border-box" }} value={f.email} onChange={(e) => set("email", e.target.value)} /></div>
          <div><label style={lab} htmlFor="ai-h">Opening hours</label><input id="ai-h" className="input" style={{ width: "100%", boxSizing: "border-box" }} value={f.hours} placeholder="e.g. Mon–Sat 6am–9pm" onChange={(e) => set("hours", e.target.value)} /></div>
          <div><label style={lab} htmlFor="ai-g">Main goal</label><select id="ai-g" className="input" style={{ width: "100%" }} value={f.goal} onChange={(e) => set("goal", e.target.value)}>{GOALS.map((g) => <option key={g} value={g}>{GOAL_LABEL[g]}</option>)}</select></div>
          <div><label style={lab} htmlFor="ai-t">Tone</label><select id="ai-t" className="input" style={{ width: "100%" }} value={f.tone} onChange={(e) => set("tone", e.target.value)}>{TONES.map((t) => <option key={t} value={t}>{t[0].toUpperCase() + t.slice(1)}</option>)}</select></div>
          <div><label style={lab} htmlFor="ai-l">Language</label><input id="ai-l" className="input" style={{ width: "100%", boxSizing: "border-box" }} value={f.language} onChange={(e) => set("language", e.target.value)} /></div>
        </div>
        <div>
          <span style={lab}>Pages to include</span>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {PAGE_KEYS.map((k) => {
              const on = k === "home" || pages.includes(k);
              return <button key={k} type="button" aria-pressed={on} disabled={k === "home"} onClick={() => setPages(on ? pages.filter((x) => x !== k) : [...pages, k])} style={{ padding: "0.3rem 0.8rem", borderRadius: 999, fontSize: "0.75rem", fontWeight: 700, cursor: k === "home" ? "default" : "pointer", background: on ? "var(--accent-soft, transparent)" : "transparent", color: "var(--text-primary)", border: on ? "1px solid var(--accent)" : "1px solid var(--border)" }}>{PAGE_LABEL[k]}</button>;
            })}
          </div>
        </div>
        <div>
          <span style={lab}>Brand colour</span>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {DASHBOARD_COLOURS.map((c) => <button key={c.key} type="button" aria-label={c.label} aria-pressed={f.accent === c.hex} title={c.label} onClick={() => set("accent", c.hex)} style={{ width: 28, height: 28, borderRadius: "50%", background: c.hex, border: "none", cursor: "pointer", outline: f.accent === c.hex ? "3px solid var(--text-primary)" : "none", outlineOffset: 2 }} />)}
          </div>
        </div>
      </div>
    </Modal>
  );
}
