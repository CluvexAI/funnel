"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { DocRenderer } from "@/components/builder/renderer";
import { LIBRARY_CATEGORIES, canEmbed, categoryLabel, searchLibrary, type LibraryTemplate } from "@/lib/websites/library";
import { TEMPLATES, templateDoc, type WebsiteTemplate } from "@/lib/websites/templates";
import { Modal } from "./modal";

const lab: React.CSSProperties = { display: "block", fontSize: "0.78rem", fontWeight: 600, color: "var(--text-label)", marginBottom: "0.3rem" };
const hint: React.CSSProperties = { fontSize: "0.7rem", color: "var(--text-muted)", marginTop: "0.25rem" };

const EDITABLE = "editable";
/** Category chips shown before the "more" menu. */
const VISIBLE = 5;
const pagesLabel = (n: number) => `${n} ${n === 1 ? "page" : "pages"}`;

const overlay: React.CSSProperties = { position: "fixed", inset: 0, zIndex: 80, background: "rgba(0,0,0,0.6)", display: "grid", placeItems: "center", padding: "1rem" };
const panel: React.CSSProperties = { display: "flex", flexDirection: "column", background: "var(--bg-panel)", border: "1px solid var(--border)", borderRadius: 8, overflow: "hidden" };
const card: React.CSSProperties = { border: "1px solid var(--border)", borderRadius: 8, overflow: "hidden", background: "var(--bg-panel)" };
const cardBtn: React.CSSProperties = { display: "block", width: "100%", padding: 0, border: "none", background: "transparent", color: "var(--text-primary)", textAlign: "left", cursor: "pointer", font: "inherit" };
const shot: React.CSSProperties = { display: "block", width: "100%", aspectRatio: "4 / 3", overflow: "hidden", position: "relative", background: "var(--bg-elevated)" };
const clip: React.CSSProperties = { display: "block", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" };
const pill: React.CSSProperties = { borderRadius: 999, border: "1px solid var(--border)", background: "transparent", color: "var(--text-secondary)", padding: "0.35rem 0.75rem", fontSize: "0.875rem", fontWeight: 500, cursor: "pointer", whiteSpace: "nowrap" };

async function create(body: unknown): Promise<{ ok: boolean; error?: string; id?: string }> {
  try {
    const res = await fetch("/api/websites", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const j = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string; id?: string };
    return { ok: res.ok && j.ok !== false, error: j.error, id: j.id };
  } catch { return { ok: false, error: "Could not reach the server." }; }
}

/** The first screen of a built-in template, scaled down. Drawn only while the card is on screen, so the gallery stays light. */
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
    <div ref={ref} aria-hidden inert style={{ ...shot, background: t.style === "dark" ? "#0B0D12" : "#FFFFFF" }}>
      {doc && home ? (
        <div style={{ width: 1200, transform: "scale(0.2)", transformOrigin: "top left", pointerEvents: "none" }}>
          <DocRenderer tree={home.tree.slice(0, 3)} global={doc.global} mode="preview" pipelineId={null} scopeId={`thumb-${t.key}`} />
        </div>
      ) : <div style={{ height: "100%", background: `linear-gradient(135deg, ${t.accent}55, transparent)` }} />}
    </div>
  );
}

/** The author's own picture of a library design. */
function Shot({ t }: { t: LibraryTemplate }) {
  const [broken, setBroken] = useState(false);
  return (
    <div style={shot}>
      {t.thumbnailUrl && !broken
        // eslint-disable-next-line @next/next/no-img-element
        ? <img src={t.thumbnailUrl} alt={t.name} loading="lazy" referrerPolicy="no-referrer" onError={() => setBroken(true)} style={{ width: "100%", height: "100%", objectFit: "cover", objectPosition: "top" }} />
        : <div aria-hidden style={{ height: "100%", display: "grid", placeItems: "center", color: "var(--text-muted)", fontSize: "1.6rem" }}>▦</div>}
    </div>
  );
}

function Card({ name, sub, image, onOpen, onPreview }: { name: string; sub: string; image: React.ReactNode; onOpen: () => void; onPreview: () => void }) {
  return (
    <div style={{ ...card, position: "relative" }}>
      {/* A div, not a button: the drawn template has its own buttons and links, and a button may not hold another (hydration error). The picture is inert. */}
      <div role="button" tabIndex={0} aria-label={`Use template ${name}`} onClick={onOpen} onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); onOpen(); } }} style={cardBtn}>
        {image}
        <span style={{ display: "block", borderTop: "1px solid var(--border)", padding: "0.7rem" }}>
          <span style={{ ...clip, fontSize: "0.875rem", fontWeight: 600 }}>{name}</span>
          <span style={{ ...clip, fontSize: "0.75rem", color: "var(--text-muted)", marginTop: 2 }}>{sub}</span>
        </span>
      </div>
      <button type="button" className="btn btn-secondary" aria-label={`Preview ${name}`} onClick={onPreview} style={{ position: "absolute", top: 8, right: 8, padding: "0.2rem 0.55rem", fontSize: "0.72rem" }}>👁 Preview</button>
    </div>
  );
}

/** A library design's live demo, full screen. */
function LibraryPreview({ t, onClose }: { t: LibraryTemplate; onClose: () => void }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={`Preview: ${t.name}`} style={{ ...overlay, zIndex: 90 }}>
      <div style={{ ...panel, width: "min(1400px,100%)", height: "92vh" }}>
        <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", padding: "0.8rem 1.25rem", borderBottom: "1px solid var(--border)" }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <h2 style={{ margin: 0, fontSize: "1.05rem" }}>{t.name}</h2>
            <div style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>{categoryLabel(t.category)} · {t.provider} · {pagesLabel(t.pages)} · {t.license}{t.attribution ? " (keep the author's credit)" : ""}</div>
          </div>
          <a className="btn btn-secondary" href={t.demoUrl} target="_blank" rel="noopener noreferrer">Open live demo</a>
          <button type="button" aria-label="Close" className="btn btn-ghost" onClick={onClose}>✕</button>
        </div>
        <p role="note" style={{ margin: 0, padding: "0.45rem 1.25rem", fontSize: "0.75rem", color: "var(--text-muted)", borderBottom: "1px solid var(--border)" }}>This design can be previewed here. Creating an editable website from it isn&apos;t available yet.</p>
        {canEmbed(t)
          ? <iframe title={`${t.name} live demo`} src={t.demoUrl} sandbox="allow-scripts allow-same-origin" referrerPolicy="no-referrer" style={{ flex: 1, width: "100%", border: 0, background: "#fff" }} />
          : (
            <div style={{ flex: 1, minHeight: 0, overflow: "auto", display: "grid", placeItems: "center", alignContent: "center", gap: 12, padding: "1rem", textAlign: "center" }}>
              <div style={{ width: "min(520px,100%)", border: "1px solid var(--border)", borderRadius: 8, overflow: "hidden" }}><Shot t={t} /></div>
              <p style={{ margin: 0, color: "var(--text-muted)", fontSize: "0.85rem" }}>{t.provider} doesn&apos;t allow its demo to be shown inside another site.</p>
              <a className="btn btn-primary" href={t.demoUrl} target="_blank" rel="noopener noreferrer">Open live demo</a>
            </div>
          )}
      </div>
    </div>,
    document.body,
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

/** Choose a template: search, category chips, a picture card for every design, and preview. */
export function TemplateGallery({ onBack, onClose, onDone, onBlank }: { onBack: () => void; onClose: () => void; onDone: (id: string) => void; onBlank: () => void }) {
  const [cat, setCat] = useState("All");
  const [q, setQ] = useState("");
  const [more, setMore] = useState(false);
  const [demo, setDemo] = useState<LibraryTemplate | null>(null);
  const [preview, setPreview] = useState<WebsiteTemplate | null>(null);
  const [pick, setPick] = useState<WebsiteTemplate | null>(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const list = useRef<HTMLDivElement | null>(null);
  useEffect(() => { list.current?.focus({ preventScroll: true }); }, []);
  // A new category or search starts at the top of the list.
  useEffect(() => { if (list.current) list.current.scrollTop = 0; }, [cat, q]);

  const library = useMemo(() => (cat === EDITABLE ? [] : searchLibrary(cat, q)), [cat, q]);
  const builtIn = useMemo(() => {
    if (cat !== "All" && cat !== EDITABLE) return [];
    const s = q.trim().toLowerCase();
    return TEMPLATES.filter((t) => !s || `${t.name} ${t.category} ${t.blurb}`.toLowerCase().includes(s));
  }, [cat, q]);
  const closeDemo = useCallback(() => setDemo(null), []);
  const nested = !!(demo || preview || pick);
  useEffect(() => {
    if (nested) return;
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [nested, onClose]);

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

  const chip = (key: string, label: string) => (
    <button key={key} type="button" aria-pressed={cat === key} onClick={() => { setCat(key); setMore(false); }}
      style={{ ...pill, ...(cat === key ? { background: "var(--accent)", border: "1px solid var(--accent)", color: "#fff" } : {}) }}>{label}</button>
  );
  const chosen = LIBRARY_CATEGORIES.slice(VISIBLE).find((c) => c.key === cat);

  return (
    <>
      {createPortal(<div role="dialog" aria-modal="true" aria-label="Choose a Template" style={overlay} onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
        <div style={{ ...panel, width: "min(1024px,100%)", height: "94vh" }}>
          <div style={{ padding: "0.9rem 1.5rem 0.7rem", borderBottom: "1px solid var(--border)", display: "grid", gap: "0.6rem" }}>
            <div style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
              <div style={{ flex: 1 }}>
                <h2 style={{ margin: 0, fontSize: "1.125rem" }}><span aria-hidden style={{ color: "var(--accent)" }}>▤ </span>Choose a Template</h2>
                <p style={{ margin: "0.3rem 0 0", fontSize: "0.875rem", color: "var(--text-muted)" }}>Start from a professionally designed template — free to use and ready to customize.</p>
              </div>
              <button type="button" className="btn btn-ghost" onClick={onBack}>Back</button>
              <button type="button" aria-label="Close" className="btn btn-ghost" onClick={onClose}>✕</button>
            </div>
            <input className="input" aria-label="Search templates" placeholder="Search templates..." value={q} onChange={(e) => setQ(e.target.value)} style={{ width: "100%", boxSizing: "border-box" }} />
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", position: "relative" }}>
              {chip("All", "All")}
              {chip(EDITABLE, "Editable")}
              {LIBRARY_CATEGORIES.slice(0, VISIBLE).map((c) => chip(c.key, c.label))}
              {chosen ? chip(chosen.key, chosen.label) : null}
              <button type="button" aria-expanded={more} onClick={() => setMore((m) => !m)} style={pill}>{LIBRARY_CATEGORIES.length - VISIBLE} more ⌄</button>
              {more ? (
                <div style={{ position: "absolute", top: "100%", right: 0, marginTop: 4, zIndex: 5, maxHeight: 280, overflowY: "auto", display: "grid", minWidth: 220, padding: 4, background: "var(--bg-panel)", border: "1px solid var(--border)", borderRadius: 8, boxShadow: "0 10px 30px rgba(0,0,0,0.25)" }}>
                  {LIBRARY_CATEGORIES.slice(VISIBLE).map((c) => <button key={c.key} type="button" className="btn btn-ghost" style={{ justifyContent: "flex-start" }} onClick={() => { setCat(c.key); setMore(false); }}>{c.label}</button>)}
                </div>
              ) : null}
            </div>
          </div>
          {/* Focused on open, so the arrow keys, Page Down and Space scroll the list straight away. */}
          <div ref={list} className="template-scroll" tabIndex={0} role="region" aria-label="Template list" style={{ flex: 1, minHeight: 0, overflowY: "auto", padding: "1rem 1.5rem" }}>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(min(220px, 100%), 1fr))", gap: "1rem", alignItems: "start" }}>
              {cat === "All" && !q.trim() ? (
                <button type="button" onClick={onBlank} style={{ ...card, ...cardBtn, border: "2px dashed var(--border)" }}>
                  <span aria-hidden style={{ ...shot, display: "grid", placeItems: "center", fontSize: "2rem", color: "var(--text-muted)" }}>⊞</span>
                  <span style={{ display: "block", borderTop: "1px solid var(--border)", padding: "0.7rem" }}>
                    <span style={{ display: "block", fontSize: "0.875rem", fontWeight: 600 }}>Blank Website</span>
                    <span style={{ display: "block", fontSize: "0.75rem", color: "var(--text-muted)", marginTop: 2 }}>Start from scratch and build with AI.</span>
                  </span>
                </button>
              ) : null}
              {library.map((t) => <Card key={t.slug} name={t.name} sub={`${categoryLabel(t.category)} · ${pagesLabel(t.pages)}`} image={<Shot t={t} />} onOpen={() => setDemo(t)} onPreview={() => setDemo(t)} />)}
              {builtIn.map((t) => <Card key={t.key} name={t.name} sub={`${t.category} · ${pagesLabel(t.pages.length)}`} image={<Thumb t={t} />} onOpen={() => { setPick(t); setName(""); setErr(""); }} onPreview={() => setPreview(t)} />)}
              {library.length + builtIn.length === 0 ? <p style={{ color: "var(--text-muted)" }}>No templates match.</p> : null}
            </div>
          </div>
        </div>
      </div>, document.body)}

      {demo ? <LibraryPreview t={demo} onClose={closeDemo} /> : null}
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
