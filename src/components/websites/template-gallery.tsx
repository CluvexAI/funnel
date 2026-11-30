"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { DocRenderer } from "@/components/builder/renderer";
import { TEMPLATES, TEMPLATE_CATEGORIES, templateDoc, type WebsiteTemplate } from "@/lib/websites/templates";
import { Modal } from "./modal";

const lab: React.CSSProperties = { display: "block", fontSize: "0.78rem", fontWeight: 600, color: "var(--text-label)", marginBottom: "0.3rem" };
const hint: React.CSSProperties = { fontSize: "0.7rem", color: "var(--text-muted)", marginTop: "0.25rem" };

async function create(body: unknown): Promise<{ ok: boolean; error?: string; id?: string }> {
  try {
    const res = await fetch("/api/websites", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const j = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string; id?: string };
    return { ok: res.ok && j.ok !== false, error: j.error, id: j.id };
  } catch { return { ok: false, error: "Could not reach the server." }; }
}

/** The first screen of a template, scaled down. Drawn only while the card is on screen, so the gallery stays light. */
function Thumb({ t }: { t: WebsiteTemplate }) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [on, setOn] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") { setOn(true); return; }
    const io = new IntersectionObserver((es) => { for (const e of es) setOn(e.isIntersecting); }, { rootMargin: "200px" });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  const doc = useMemo(() => (on ? templateDoc(t, "Your Business", `thumb-${t.key}`) : null), [on, t]);
  const home = doc?.pages.find((p) => p.id === doc.startPageId) ?? doc?.pages[0];
  return (
    <div ref={ref} aria-hidden style={{ height: 190, overflow: "hidden", position: "relative", background: t.style === "dark" ? "#0B0D12" : "#FFFFFF", borderBottom: "1px solid var(--border)" }}>
      {doc && home ? (
        <div style={{ width: 1200, transform: "scale(0.24)", transformOrigin: "top left", pointerEvents: "none" }}>
          <DocRenderer tree={home.tree.slice(0, 3)} global={doc.global} mode="preview" pipelineId={null} scopeId={`thumb-${t.key}`} />
        </div>
      ) : <div style={{ height: "100%", background: `linear-gradient(135deg, ${t.accent}55, transparent)` }} />}
    </div>
  );
}

function Preview({ t, onClose, onUse }: { t: WebsiteTemplate; onClose: () => void; onUse: () => void }) {
  const doc = useMemo(() => templateDoc(t, "Your Business", "preview"), [t]);
  const [pageId, setPageId] = useState(doc.startPageId);
  const [mobile, setMobile] = useState(false);
  const page = doc.pages.find((p) => p.id === pageId) ?? doc.pages[0];
  return (
    <Modal wide title={`Preview: ${t.name}`} onClose={onClose} footer={<>
      <button type="button" className="btn btn-secondary" onClick={() => setMobile((m) => !m)}>{mobile ? "Desktop" : "Mobile"}</button>
      <button type="button" className="btn btn-secondary" onClick={onClose}>Close</button>
      <button type="button" className="btn btn-primary" onClick={onUse}>Choose template</button>
    </>}>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 8 }}>
        {doc.pages.map((p) => <button key={p.id} type="button" className="btn btn-ghost" aria-pressed={p.id === page.id} onClick={() => setPageId(p.id)} style={{ fontWeight: p.id === page.id ? 800 : 500 }}>{p.name}</button>)}
      </div>
      <div style={{ margin: "0 auto", width: mobile ? 390 : "100%", maxWidth: "100%", border: "1px solid var(--border)", borderRadius: 10, overflow: "hidden", maxHeight: "64vh", overflowY: "auto" }}>
        <DocRenderer tree={page.tree} global={doc.global} mode="preview" pipelineId={null} scopeId="template-preview" device={mobile ? "mobile" : "desktop"} onNavigate={(id) => setPageId(id)} />
      </div>
    </Modal>
  );
}

/** Choose a template: categories with counts, search, a live thumbnail on every card, preview (desktop and mobile), and Choose template. */
export function TemplateGallery({ onBack, onClose, onDone }: { onBack: () => void; onClose: () => void; onDone: (id: string) => void }) {
  const [cat, setCat] = useState("All");
  const [q, setQ] = useState("");
  const [preview, setPreview] = useState<WebsiteTemplate | null>(null);
  const [pick, setPick] = useState<WebsiteTemplate | null>(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return TEMPLATES.filter((t) => (cat === "All" || t.category === cat) && (!s || `${t.name} ${t.category} ${t.blurb}`.toLowerCase().includes(s)));
  }, [cat, q]);

  const submit = async () => {
    if (!pick) return;
    const n = name.trim();
    if (n.length < 2 || n.length > 60) { setErr("Enter a name (2–60 characters)."); return; }
    setBusy(true); setErr("");
    const r = await create({ mode: "template", name: n, templateKey: pick.key });
    setBusy(false);
    if (!r.ok || !r.id) { setErr(r.error ?? "Could not create the website."); return; }
    onDone(r.id);
  };

  const side = (label: string, count: number, key: string) => (
    <button key={key} type="button" aria-pressed={cat === key} onClick={() => setCat(key)} style={{ display: "flex", justifyContent: "space-between", gap: 8, width: "100%", textAlign: "left", padding: "0.45rem 0.7rem", borderRadius: 8, cursor: "pointer", fontSize: "0.82rem", fontWeight: cat === key ? 800 : 500, background: cat === key ? "var(--accent-soft, var(--bg-elevated))" : "transparent", color: "var(--text-primary)", border: "none" }}>
      <span>{label}</span><span style={{ color: "var(--text-muted)" }}>{count}</span>
    </button>
  );

  return (
    <>
      <Modal wide title={`Choose a template (${TEMPLATES.length})`} onClose={onClose} footer={<><button type="button" className="btn btn-secondary" onClick={onBack}>Back</button><button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button></>}>
        <div style={{ display: "flex", gap: "1rem", flexWrap: "wrap", alignItems: "flex-start" }}>
          <nav aria-label="Categories" style={{ flex: "0 0 220px", display: "grid", gap: 2, position: "sticky", top: 0 }}>
            {side("All templates", TEMPLATES.length, "All")}
            {TEMPLATE_CATEGORIES.map((c) => side(c.name, c.count, c.name))}
          </nav>
          <div style={{ flex: "1 1 460px", minWidth: 0 }}>
            <input className="input" aria-label="Search templates" placeholder="Search templates" value={q} onChange={(e) => setQ(e.target.value)} style={{ width: "100%", boxSizing: "border-box", marginBottom: "0.8rem" }} />
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(min(280px, 100%), 1fr))", gap: "0.9rem" }}>
              {shown.map((t) => (
                <div key={t.key} style={{ border: "1px solid var(--border)", borderRadius: 12, overflow: "hidden", background: "var(--bg-elevated)" }}>
                  <Thumb t={t} />
                  <div style={{ padding: "0.7rem 0.8rem", display: "grid", gap: 6 }}>
                    <div style={{ fontWeight: 700, fontSize: "0.86rem" }}>{t.name}</div>
                    <div style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>{t.blurb} · {t.pages.length} pages</div>
                    <div style={{ display: "flex", gap: 6 }}>
                      <button type="button" className="btn btn-secondary" onClick={() => setPreview(t)}>Preview</button>
                      <button type="button" className="btn btn-primary" onClick={() => { setPick(t); setName(""); setErr(""); }}>Choose template</button>
                    </div>
                  </div>
                </div>
              ))}
              {shown.length === 0 ? <p style={{ color: "var(--text-muted)" }}>No templates match.</p> : null}
            </div>
          </div>
        </div>
      </Modal>

      {preview ? <Preview t={preview} onClose={() => setPreview(null)} onUse={() => { setPick(preview); setPreview(null); setName(""); setErr(""); }} /> : null}

      {pick ? (
        <Modal title="Name your website" onClose={() => setPick(null)} footer={<>
          {err ? <span role="alert" style={{ color: "var(--danger, #EF4444)", fontSize: "0.78rem", marginRight: "auto" }}>{err}</span> : null}
          <button type="button" className="btn btn-secondary" onClick={() => setPick(null)}>Cancel</button>
          <button type="button" className="btn btn-primary" disabled={busy} onClick={submit}>{busy ? "Creating…" : "Create website"}</button>
        </>}>
          <label style={lab} htmlFor="tpl-name">Website name</label>
          <input id="tpl-name" autoFocus className="input" style={{ width: "100%", boxSizing: "border-box" }} maxLength={60} placeholder={pick.name} value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") void submit(); }} />
          <p style={hint}>Based on {pick.name}. You can change everything in the editor.</p>
        </Modal>
      ) : null}
    </>
  );
}
