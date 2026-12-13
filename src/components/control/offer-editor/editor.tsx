"use client";

// Control → Reseller Offers → Edit page. Left: Settings, Content and Design. Right: the live preview of the draft.
// Writing and look are saved as a DRAFT as you type; the public page keeps showing the published copy until you press "Update live", which
// copies the draft to the live offer, raises the version and writes an audit entry. Settings (price, dates, audience, seats) save on their own button.

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { StatusBadge, api } from "@/components/control/ui";
import { toast } from "@/components/pipeline/ui";
import { DesignPanel, type DesignValue } from "@/components/design/design-panel";
import { ContentPanels, PAGE_TITLES, type FunnelPage } from "./content-panels";
import { funnelPages } from "@/components/offers/claim";
import { DateRangeCalendar } from "./date-range-calendar";
import { OfferPreview } from "./preview";
import { cleanOfferContent, defaultContent, placeholderValues, referenceContent } from "@/lib/offers/content";
import { generateWindow, windowDays, windowProblem, type StartFrom } from "@/lib/offers/dates";
import { FONT_PRESETS, OFFER_BANDS, OFFER_CARDS, OFFER_TEMPLATES, cleanOfferDesign, defaultDesign } from "@/lib/offers/design";
import { PAGE_TEMPLATES } from "@/components/funnel/state";
import { accentVarsFor } from "@/components/funnel/accents";
import type { EffectiveOfferStatus, OfferContent, OfferDesign, ResellerOffer } from "@/lib/offers/types";
import { confirmDialog } from "@/components/ui/dialogs";

type Loaded = ResellerOffer & { computedStatus: EffectiveOfferStatus; seatsTaken: number; claimCount: number };
type Tab = "settings" | "content" | "design";
const inr = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;

const IST = 5.5 * 3_600_000;
const toIst = (ts: number) => new Date(ts + IST).toISOString().slice(0, 16);
const fromIst = (v: string) => Date.parse(`${v}:00+05:30`);
const lbl: React.CSSProperties = { display: "grid", gap: 5, fontSize: "0.78rem", fontWeight: 600, color: "var(--text-secondary)" };

async function patch(id: string, body: object): Promise<{ ok: boolean; error?: string; offer?: Loaded }> {
  try {
    const r = await fetch(`/api/control/offers/${id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    return await r.json();
  } catch { return { ok: false, error: "Could not reach the server." }; }
}

export function OfferEditor({ id }: { id: string }) {
  const [offer, setOffer] = useState<Loaded | null>(null);
  const [error, setError] = useState("");
  const [tab, setTab] = useState<Tab>("content");
  const [content, setContent] = useState<OfferContent>(defaultContent());
  const [design, setDesign] = useState<OfferDesign>(defaultDesign());
  const [saving, setSaving] = useState<"idle" | "dirty" | "saving" | "saved" | "error">("idle");
  const [busy, setBusy] = useState(false);
  const [scrollTo, setScrollTo] = useState<{ band: string; n: number } | null>(null);
  const [note, setNote] = useState<{ kind: "ok" | "err" | "info"; text: string } | null>(null);
  const [slugEdit, setSlugEdit] = useState<string | null>(null);
  const [page, setPage] = useState<FunnelPage>("landing");
  const [copied, setCopied] = useState(false);
  const first = useRef(true);
  /** Choosing a page (a card, a preview tab): the left side opens that page's edit panels and the preview shows the page. */
  const leftRef = useRef<HTMLDivElement>(null);
  const selectPage = (p: FunnelPage) => { setPage(p); setTab("content"); setScrollTo(null); leftRef.current?.scrollTo?.({ top: 0 }); }; // the left side starts at the top of the page's panels
  const latest = useRef({ content, design });
  latest.current = { content, design };

  const adopt = useCallback((o: Loaded) => {
    setOffer(o);
    setContent(o.draft?.content ?? o.content);
    setDesign(o.draft?.design ?? o.design);
    first.current = true;
    setSaving("idle");
  }, []);

  useEffect(() => {
    let alive = true;
    fetch(`/api/control/offers/${id}`, { cache: "no-store" }).then((r) => r.json()).then((res) => { if (!alive) return; if (res.ok && res.offer) adopt(res.offer as Loaded); else setError(res.error ?? "Offer not found."); }).catch(() => alive && setError("Could not reach the server."));
    return () => { alive = false; };
  }, [id, adopt]);

  const saveDraft = useCallback(async () => {
    setSaving("saving");
    const r = await patch(id, { draft: latest.current });
    setSaving(r.ok ? "saved" : "error");
    if (r.ok && r.offer) setOffer((o) => (o ? { ...o, draft: r.offer!.draft } : o));
    else if (!r.ok) toast(r.error ?? "Couldn't save the draft.", "error");
  }, [id]);

  // Autosave: a moment after the last edit.
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    if (!offer) return;
    setSaving("dirty");
    const t = setTimeout(() => void saveDraft(), 900);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [content, design]);

  // Ctrl+S saves now; leaving with unsaved edits asks first.
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") { e.preventDefault(); void saveDraft(); } };
    const leave = (e: BeforeUnloadEvent) => { if (saving === "dirty" || saving === "saving") { e.preventDefault(); e.returnValue = ""; } };
    window.addEventListener("keydown", key); window.addEventListener("beforeunload", leave);
    return () => { window.removeEventListener("keydown", key); window.removeEventListener("beforeunload", leave); };
  }, [saveDraft, saving]);

  if (error) return <div className="card"><p role="alert">{error}</p><Link href="/control/offers">Back to offers</Link></div>;
  if (!offer) return <p style={{ color: "var(--text-muted)" }}>Loading…</p>;

  const origin = typeof window === "undefined" ? "" : window.location.origin;
  const differs = JSON.stringify({ content, design }) !== JSON.stringify({ content: offer.content, design: offer.design });

  const publish = async () => {
    setNote(null);
    if (!differs && saving !== "dirty") { setNote({ kind: "info", text: "Nothing to update: the live page already has all your changes." }); return; }
    setBusy(true);
    if (saving === "dirty" || saving === "error") await saveDraft();
    const r = await api(`/api/control/offers/${id}/action`, { action: "publish-draft" });
    if (!r.ok) {
      setBusy(false);
      const text = String(r.error ?? "Could not update the live page.");
      setNote({ kind: "err", text }); toast(text, "error");
      return;
    }
    const fresh = await fetch(`/api/control/offers/${id}`, { cache: "no-store" }).then((x) => x.json()).catch(() => null);
    setBusy(false);
    if (fresh?.ok) adopt(fresh.offer as Loaded);
    const v = (fresh?.offer as Loaded | undefined)?.version;
    setNote({ kind: "ok", text: `The live page is updated${v ? ` (version ${v})` : ""}.` });
    toast("The live page is updated.", "success");
  };
  const openToAll = async () => {
    setBusy(true);
    const r = await patch(id, { audience: { type: "all" } });
    setBusy(false);
    if (!r.ok) { setNote({ kind: "err", text: r.error ?? "Could not change who can pay." }); return; }
    setOffer((cur) => (cur ? { ...cur, audience: r.offer?.audience ?? { ...cur.audience, type: "all" } } : cur));
    setNote({ kind: "ok", text: "Every reseller can now pay for this offer." });
  };
  const saveSlug = async () => {
    if (slugEdit === null) return;
    const slug = slugEdit.toLowerCase().trim().replace(/[^a-z0-9-]/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "");
    if (!slug) { setNote({ kind: "err", text: "The page address can only have letters, numbers and hyphens." }); return; }
    if (slug === offer.slug) { setSlugEdit(null); return; }
    setBusy(true);
    const r = await patch(id, { slug });
    setBusy(false);
    if (!r.ok) { setNote({ kind: "err", text: r.error ?? "Could not change the page address." }); return; }
    setOffer((cur) => (cur ? { ...cur, slug: r.offer?.slug ?? slug } : cur));
    setSlugEdit(null);
    setNote({ kind: "ok", text: `The page address is now /offer/${r.offer?.slug ?? slug}. The old address no longer opens this offer.` });
  };
  const discard = async () => {
    if (!(await confirmDialog("Throw away the draft changes and go back to what is live?"))) return;
    setBusy(true);
    await api(`/api/control/offers/${id}/action`, { action: "discard-draft" });
    const fresh = await fetch(`/api/control/offers/${id}`, { cache: "no-store" }).then((x) => x.json());
    setBusy(false);
    if (fresh.ok) adopt(fresh.offer as Loaded);
  };

  const dv: DesignValue = { ...design, bandBg: design.bandBg as DesignValue["bandBg"], cardBg: design.cardBg as DesignValue["cardBg"] };
  const templates = [...OFFER_TEMPLATES, ...PAGE_TEMPLATES.map((t) => ({ key: t.key, name: t.name, category: t.category, bg: t.bg, light: t.light }))];

  return (
    <div style={{ display: "grid", gap: 12 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <Link href="/control/offers" aria-label="Back to offers" className="btn-secondary" style={{ textDecoration: "none" }}>←</Link>
        <h1 className="page-title" style={{ margin: 0, fontSize: "1.2rem" }}>{offer.name}</h1>
        <StatusBadge value={offer.computedStatus} />
        <span role="status" style={{ fontSize: "0.74rem", color: saving === "error" ? "var(--red-400)" : "var(--text-muted)" }}>
          {saving === "saving" ? "Saving draft…" : saving === "dirty" ? "Unsaved changes" : saving === "error" ? "Draft not saved" : differs ? "Draft saved, not live yet" : "Live and draft are the same"}
        </span>
        <span style={{ flex: 1 }} />
        <button className="btn-secondary" disabled={busy || !offer.draft} onClick={() => void discard()}>Discard draft</button>
        <button className="btn-secondary" disabled={busy || saving === "saving"} onClick={() => void saveDraft()}>Save draft</button>
        <button className="btn-primary" disabled={busy} onClick={() => void publish()} style={{ whiteSpace: "nowrap" }}>{busy ? "Updating…" : "Update live"}</button>
      </div>

      <div aria-label="Funnel pages" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(230px, 1fr))", gap: 8 }}>
        {funnelPages(offer.slug).map((p, i) => (
          <div key={p.key} aria-current={page === p.key ? "page" : undefined} onClick={() => selectPage(p.key)} style={{ border: `${page === p.key ? 2 : 1}px solid ${page === p.key ? "var(--accent)" : "var(--border)"}`, borderRadius: 12, padding: page === p.key ? "7px 11px" : "8px 12px", display: "flex", alignItems: "center", gap: 10, cursor: "pointer" }}>
            <span style={{ width: 26, height: 26, borderRadius: "50%", background: "var(--accent)", color: "var(--on-accent, #fff)", display: "inline-flex", alignItems: "center", justifyContent: "center", fontWeight: 800, fontSize: "0.78rem", flexShrink: 0 }}>{i + 1}</span>
            <div style={{ minWidth: 0, flex: 1 }}>
              <div style={{ fontWeight: 700, fontSize: "0.82rem" }}>{p.label}</div>
              <code style={{ fontSize: "0.68rem", color: "var(--text-muted)", overflowWrap: "anywhere" }}>{p.url}</code>
            </div>
            <button type="button" className={page === p.key ? "btn-primary" : "btn-secondary"} style={{ fontSize: "0.7rem", padding: "3px 8px" }} onClick={(ev) => { ev.stopPropagation(); selectPage(p.key); }}>{page === p.key ? "Editing" : "Edit"}</button>
            <a className="btn-secondary" href={p.url} target="_blank" rel="noreferrer" aria-label={`Open ${p.label}`} onClick={(ev) => ev.stopPropagation()} style={{ fontSize: "0.7rem", padding: "3px 8px", textDecoration: "none" }}>Open ↗</a>
          </div>
        ))}
      </div>

      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", fontSize: "0.82rem" }}>
        <span style={{ color: "var(--text-muted)" }}>Page link</span>
        {slugEdit === null ? (
          <>
            <code style={{ background: "var(--bg-hover, rgba(127,127,127,.12))", borderRadius: 6, padding: "3px 8px" }}>{origin}/offer/{offer.slug}</code>
            <button type="button" className="btn-secondary" style={{ fontSize: "0.74rem", padding: "3px 10px" }} onClick={() => { void navigator.clipboard?.writeText(`${origin}/offer/${offer.slug}`).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }, () => {}); }}>{copied ? "Copied" : "Copy"}</button>
            <a className="btn-secondary" href={`/offer/${offer.slug}`} target="_blank" rel="noreferrer" style={{ textDecoration: "none", fontSize: "0.74rem", padding: "3px 10px" }}>Open page ↗</a>
            <button type="button" className="btn-secondary" style={{ fontSize: "0.74rem", padding: "3px 10px" }} onClick={() => setSlugEdit(offer.slug)}>Edit link</button>
          </>
        ) : (
          <>
            <code>{origin}/offer/</code>
            <input className="input" aria-label="Page address" value={slugEdit} onChange={(e) => setSlugEdit(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") void saveSlug(); if (e.key === "Escape") setSlugEdit(null); }} style={{ width: 220, fontSize: "0.8rem" }} autoFocus />
            <button type="button" className="btn-primary" style={{ fontSize: "0.74rem", padding: "3px 12px" }} disabled={busy} onClick={() => void saveSlug()}>Save link</button>
            <button type="button" className="btn-secondary" style={{ fontSize: "0.74rem", padding: "3px 10px" }} onClick={() => setSlugEdit(null)}>Cancel</button>
          </>
        )}
      </div>
      {offer.audience.type !== "all" ? (
        <div role="note" style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", fontSize: "0.82rem", padding: "8px 12px", borderRadius: 10, border: "1px solid color-mix(in srgb, var(--amber-400, #f59e0b) 55%, transparent)", background: "color-mix(in srgb, var(--amber-400, #f59e0b) 9%, transparent)" }}>
          <span><b>Who can pay: </b>{offer.audience.type === "all-expired" ? "only resellers whose access has ended" : offer.audience.type === "tags" ? "only resellers matching the tags" : "only the listed accounts"}. Any other reseller who presses Claim sees “{offer.audience.type === "all-expired" ? "This offer is for accounts whose access has ended." : "This offer is not available for your account."}”</span>
          <button type="button" className="btn-primary" disabled={busy} onClick={() => void openToAll()} style={{ fontSize: "0.76rem", padding: "4px 12px", whiteSpace: "nowrap" }}>Open to all resellers</button>
        </div>
      ) : null}
      {note ? (
        <div role={note.kind === "err" ? "alert" : "status"} style={{ fontSize: "0.82rem", padding: "8px 12px", borderRadius: 10, border: "1px solid var(--border)", color: note.kind === "err" ? "var(--red-400)" : note.kind === "ok" ? "var(--green-400)" : "var(--text-secondary)" }}>
          {note.kind === "ok" ? "✓ " : note.kind === "err" ? "⚠ " : ""}{note.text}
          {note.kind === "ok" ? <> <a href={`/offer/${offer.slug}`} target="_blank" rel="noreferrer" style={{ marginLeft: 8 }}>View the live page ↗</a></> : null}
        </div>
      ) : null}

      <div style={{ display: "grid", gridTemplateColumns: "minmax(320px, 440px) minmax(0, 1fr)", gap: 16, alignItems: "start" }}>
        <div ref={leftRef} style={{ maxHeight: "calc(100vh - 150px)", overflowY: "auto", paddingRight: 4 }}>
          <div role="tablist" style={{ display: "flex", gap: 4, marginBottom: 12, borderBottom: "1px solid var(--border)" }}>
            {(["settings", "content", "design"] as const).map((t) => (
              <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)} style={{ border: 0, background: "none", padding: "8px 12px", cursor: "pointer", fontWeight: tab === t ? 700 : 500, borderBottom: tab === t ? "2px solid var(--accent)" : "2px solid transparent", color: "var(--text-primary)", textTransform: "capitalize" }}>{t}</button>
            ))}
          </div>

          {tab === "settings" ? <Settings key={offer.audience.type} offer={offer} onSaved={(o) => setOffer((cur) => (cur ? { ...cur, ...o } : cur))} /> : null}
          {tab === "content" && page === "landing" ? (
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 10 }}>
              <button type="button" className="btn-secondary" style={{ fontSize: "0.72rem" }} onClick={async () => { if ((await confirmDialog("Replace all the writing with the reference text (the 16 OCT batch page)? You can still edit every line."))) setContent(referenceContent()); }}>Load the reference text</button>
              <button type="button" className="btn-secondary" style={{ fontSize: "0.72rem" }} onClick={async () => { if ((await confirmDialog("Replace all the writing with the plain default text?"))) setContent(defaultContent()); }}>Load the default text</button>
            </div>
          ) : null}
          {tab === "content" ? (
            <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10, fontSize: "0.82rem" }}>
              <span style={{ color: "var(--text-muted)" }}>Editing</span><b data-testid="editing-page">{PAGE_TITLES[page]}</b><span style={{ color: "var(--text-muted)" }}>· page {["landing", "upload", "thanks"].indexOf(page) + 1} of 3</span>
            </div>
          ) : null}
          {tab === "content" ? <ContentPanels page={page} content={content} onChange={(c) => setContent(cleanOfferContent(c))} pricing={offer.pricing} onOpenSection={(band, p) => { setPage(p); setScrollTo({ band, n: Date.now() }); }} /> : null}
          {tab === "design" ? (
            <div>
              <DesignPanel
                value={dv} onChange={(v) => setDesign(cleanOfferDesign({ ...design, ...v }))} templates={templates} bands={OFFER_BANDS} cards={OFFER_CARDS} cssVars={accentVarsFor(design.accentColor) as React.CSSProperties}
                templateCategories={["Offer", ...[...new Set(PAGE_TEMPLATES.map((t) => t.category))]]}
                extraAccents={[{ key: "secondAccent", label: "Second colour", hint: "Countdown label, closing heading and button." }, { key: "thirdAccent", label: "Third colour", hint: "Second stamp and the end of the headline gradient." }]}
                extraToggles={[{ key: "headlineGradient", label: "Gradient on the first headline line" }, { key: "grid", label: "Faint grid texture" }, { key: "stamps", label: "Floating stamps" }, { key: "marquee", label: "Scrolling ticker" }]}
                header={<div style={{ marginBottom: 10 }}><button type="button" className="btn-secondary" onClick={() => setDesign(defaultDesign())} style={{ fontSize: "0.74rem" }}>Match reference (restore the default look)</button></div>}
              />
              <label style={{ ...lbl, marginTop: 4 }}>Fonts
                <select className="input" value={design.fontPreset} onChange={(e) => setDesign({ ...design, fontPreset: e.target.value as OfferDesign["fontPreset"] })}>
                  {Object.entries(FONT_PRESETS).map(([k, f]) => <option key={k} value={k}>{f.label}</option>)}
                </select>
              </label>
            </div>
          ) : null}
        </div>

        <div style={{ position: "sticky", top: 8, height: "calc(100vh - 150px)", minHeight: 420 }}>
          <OfferPreview offer={offer} content={content} design={design} scrollTo={scrollTo} page={page} onPage={selectPage} />
        </div>
      </div>
    </div>
  );
}

// ── Settings: the parts of the offer that are live as soon as they are saved ─────────────────────────────────

function Settings({ offer, onSaved }: { offer: Loaded; onSaved: (o: Partial<Loaded>) => void }) {
  const [f, setF] = useState({ name: offer.name, slug: offer.slug, enabled: offer.enabled, startsAt: offer.startsAt, endsAt: offer.endsAt, pricing: { ...offer.pricing }, audience: { ...offer.audience }, limits: { ...offer.limits } });
  const [busy, setBusy] = useState(false);
  const gst = Math.round(f.pricing.basePriceInr * (f.pricing.gstPercent / 100));
  const [days, setDays] = useState(() => windowDays(offer.startsAt, offer.endsAt));
  const [startFrom, setStartFrom] = useState<StartFrom>("today");
  const problem = windowProblem(f.startsAt, f.endsAt);
  const shown = placeholderValues({ pricing: f.pricing, startsAt: f.startsAt, endsAt: f.endsAt });
  const num = (v: string) => (v === "" ? 0 : Number(v));

  const save = async () => {
    if (problem) { toast(problem, "error"); return; }
    setBusy(true);
    const r = await patch(offer.id, f);
    setBusy(false);
    if (!r.ok) { toast(r.error ?? "Couldn't save the settings.", "error"); return; }
    toast("Settings saved. They are live now.", "success");
    if (r.offer) onSaved({ ...r.offer });
  };

  return (
    <div style={{ display: "grid", gap: 12 }}>
      <label style={lbl}>Internal name<input className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></label>
      <label style={lbl}>Page address<input className="input" value={f.slug} onChange={(e) => setF({ ...f, slug: e.target.value })} /><span style={{ fontWeight: 400, fontSize: "0.7rem", color: "var(--text-muted)" }}>/offer/{f.slug}</span></label>
      <label style={{ display: "flex", gap: 8, alignItems: "center", fontSize: "0.84rem", fontWeight: 600 }}><input type="checkbox" checked={f.enabled} onChange={(e) => setF({ ...f, enabled: e.target.checked })} /> Offer is switched on</label>
      <fieldset style={{ border: "1px solid var(--border)", borderRadius: 12, padding: 12, display: "grid", gap: 10, margin: 0 }}>
        <legend style={{ fontSize: "0.78rem", fontWeight: 700, padding: "0 6px" }}>Offer dates (Indian time, IST)</legend>
        <DateRangeCalendar startsAt={f.startsAt} endsAt={f.endsAt} onChange={(v) => setF({ ...f, ...v })} />

        <div>
          <div style={{ ...lbl, marginBottom: 4 }}>Generate the dates</div>
          <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
            <span style={{ fontSize: "0.78rem" }}>Start</span>
            <select className="input" aria-label="Start from" value={startFrom} onChange={(e) => setStartFrom(e.target.value as StartFrom)} style={{ fontSize: "0.78rem" }}>
              <option value="today">today 00:00</option><option value="tomorrow">tomorrow 00:00</option><option value="now">right now</option>
            </select>
            <span style={{ fontSize: "0.78rem" }}>run for</span>
            <input className="input" aria-label="Number of days" type="number" min={1} max={365} value={days} onChange={(e) => setDays(Math.max(1, Math.min(365, num(e.target.value))))} style={{ width: 70, fontSize: "0.78rem" }} />
            <span style={{ fontSize: "0.78rem" }}>days</span>
            <button type="button" className="btn-primary" style={{ fontSize: "0.74rem", padding: "4px 12px" }} onClick={() => setF({ ...f, ...generateWindow(days, startFrom) })}>Generate dates</button>
          </div>
          <div style={{ display: "flex", gap: 4, flexWrap: "wrap", marginTop: 6 }}>
            {[2, 3, 4, 7, 14, 30].map((n) => <button key={n} type="button" className="btn-secondary" style={{ fontSize: "0.7rem", padding: "2px 8px" }} onClick={() => { setDays(n); setF({ ...f, ...generateWindow(n, startFrom) }); }}>{n} days</button>)}
          </div>
        </div>

        {problem ? <p role="alert" style={{ margin: 0, fontSize: "0.78rem", color: "var(--red-400)" }}>{problem}</p> : (
          <div style={{ fontSize: "0.76rem", color: "var(--text-secondary)", lineHeight: 1.6, background: "var(--bg-hover, rgba(127,127,127,.08))", borderRadius: 8, padding: "8px 10px" }}>
            <b>The page will say:</b><br />
            Valid {shown.dateRange} ({shown.days} day{shown.days === "1" ? "" : "s"}, {shown.rangeShort})<br />
            Offer closes {shown.endsOn} at midnight (IST)
          </div>
        )}
      </fieldset>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
        <label style={lbl}>Price (₹, before GST)<input className="input" type="number" min={1} value={f.pricing.basePriceInr} onChange={(e) => setF({ ...f, pricing: { ...f.pricing, basePriceInr: num(e.target.value) } })} /></label>
        <label style={lbl}>GST %<input className="input" type="number" min={0} value={f.pricing.gstPercent} onChange={(e) => setF({ ...f, pricing: { ...f.pricing, gstPercent: num(e.target.value) } })} /></label>
        <label style={lbl}>Credits given (₹)<input className="input" type="number" min={0} value={f.pricing.creditsGrant} onChange={(e) => setF({ ...f, pricing: { ...f.pricing, creditsGrant: num(e.target.value) } })} /></label>
        <label style={lbl}>Software access (days)<input className="input" type="number" min={1} value={f.pricing.accessDays} onChange={(e) => setF({ ...f, pricing: { ...f.pricing, accessDays: num(e.target.value) } })} /></label>
      </div>
      <p style={{ fontSize: "0.78rem", color: "var(--text-secondary)", margin: 0 }}>Reseller pays <b>{inr(f.pricing.basePriceInr + gst)}</b> including {f.pricing.gstPercent}% GST. A change affects new buyers only: orders already started keep their price.</p>
      <label style={lbl}>Who can take it
        <select className="input" value={f.audience.type} onChange={(e) => setF({ ...f, audience: { ...f.audience, type: e.target.value as typeof f.audience.type } })}>
          <option value="all">All resellers</option><option value="all-expired">Resellers whose access has ended</option><option value="tags">Resellers matching a tag</option><option value="ids">Only these accounts</option>
        </select>
      </label>
      <p style={{ fontSize: "0.72rem", color: "var(--text-muted)", margin: "-6px 0 0", lineHeight: 1.5 }}>{f.audience.type === "all" ? "Every reseller account can pay for this offer (once each, unless you raise the per-account limit)." : f.audience.type === "all-expired" ? "Only a reseller whose trial or paid access has run out can pay. An active reseller will be told the offer is not for them." : f.audience.type === "tags" ? "Resellers whose id, name, sponsor or email domain matches one of the tags." : "Only the listed accounts can pay."}</p>
      {f.audience.type === "tags" ? <label style={lbl}>Tags (comma separated)<input className="input" value={f.audience.tags.join(", ")} onChange={(e) => setF({ ...f, audience: { ...f.audience, tags: e.target.value.split(",").map((s) => s.trim()).filter(Boolean) } })} /></label> : null}
      {f.audience.type === "ids" ? <label style={lbl}>Account ids (comma separated)<input className="input" value={f.audience.accountIds.join(", ")} onChange={(e) => setF({ ...f, audience: { ...f.audience, accountIds: e.target.value.split(",").map((s) => s.trim()).filter(Boolean) } })} /></label> : null}
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
        <label style={lbl}>Seats (empty = unlimited)<input className="input" type="number" min={0} value={f.limits.totalSeats ?? ""} onChange={(e) => setF({ ...f, limits: { ...f.limits, totalSeats: e.target.value === "" ? undefined : num(e.target.value) } })} /></label>
        <label style={lbl}>Per account<input className="input" type="number" min={1} value={f.limits.perAccountLimit} onChange={(e) => setF({ ...f, limits: { ...f.limits, perAccountLimit: Math.max(1, num(e.target.value)) } })} /></label>
      </div>
      <div><button className="btn-primary" disabled={busy} onClick={() => void save()}>{busy ? "Saving…" : "Save settings"}</button></div>
    </div>
  );
}
