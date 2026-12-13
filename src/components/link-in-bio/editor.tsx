"use client";

// The Link in Bio designer: templates (left), Content / Design tabs (middle), live phone preview (right). Edits are saved automatically a
// moment after you stop typing; Publish makes the page live. A block that is not complete yet (a link with no address) stays on screen and is
// simply not sent to the server until it is, so autosave never fails halfway through typing.

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Field, Modal, toast } from "@/components/pipeline/ui";
import { BioRenderer } from "./bio-renderer";
import { ContentTab, adoptIds, idsOf, previewBlocks, pruneForSave, toDraftBlock, type DraftBlock } from "./content-tab";
import { DesignTab } from "./design-tab";
import { DomainModal } from "./domain-modal";
import { TemplatePanel } from "./template-panel";
import { flattenBlocks, liveHostOf, type BioBlock, type BioPage } from "@/lib/link-in-bio/shared";
import { confirmDialog } from "@/components/ui/dialogs";

type Draft = {
  name: string; bio: string; avatarUrl: string; template: string; accent: string; logoSize: number; showLogo: boolean; showName: boolean;
  blocks: DraftBlock[];
};
type SaveState = "idle" | "saving" | "saved" | "error";

const AUTOSAVE_MS = 800;

const toDraft = (p: BioPage): Draft => ({
  name: p.name, bio: p.bio, avatarUrl: p.avatarUrl, template: p.template, accent: p.accent, logoSize: p.logoSize, showLogo: p.showLogo, showName: p.showName,
  blocks: p.blocks.map(toDraftBlock),
});
const savedMap = (blocks: BioBlock[]) => new Map(flattenBlocks(blocks).map((b) => [b.id, b]));

async function api(url: string, method: string, body?: object) {
  const res = await fetch(url, { method, headers: body ? { "content-type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined });
  return res.json().catch(() => ({ ok: false, error: "Something went wrong." })) as Promise<{ ok: boolean; error?: string; page?: BioPage; pages?: BioPage[]; limit?: number | null }>;
}

export function LinkInBioEditor() {
  const [pages, setPages] = useState<BioPage[] | null>(null);
  const [limit, setLimit] = useState<number | null>(null); // null = unlimited (paid accounts)
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [tab, setTab] = useState<"content" | "design">("content");
  const [save, setSave] = useState<SaveState>("idle");
  const [host, setHost] = useState("");
  const [publishing, setPublishing] = useState(false);
  const [slugEdit, setSlugEdit] = useState<string | null>(null);
  const [slugError, setSlugError] = useState("");
  const [naming, setNaming] = useState(false);
  const [newName, setNewName] = useState("");
  const [creating, setCreating] = useState(false);
  const [view, setView] = useState<"list" | "edit">("list");
  const [domainOpen, setDomainOpen] = useState(false);
  const [promptGone, setPromptGone] = useState(true); // hidden until we know (it is remembered in this browser)
  useEffect(() => { try { setPromptGone(window.localStorage.getItem("bio-domain-prompt") === "off"); } catch { setPromptGone(false); } }, []);
  const hidePrompt = () => { setPromptGone(true); try { window.localStorage.setItem("bio-domain-prompt", "off"); } catch { /* the choice just isn't remembered */ } };

  // The latest values, for the debounced save (a closure would see old ones).
  const draftRef = useRef<Draft | null>(null);
  const pageRef = useRef<BioPage | null>(null);
  const savedBlocks = useRef<Map<string, BioBlock>>(new Map());
  const rev = useRef(0);
  const timer = useRef<number | null>(null);
  const saving = useRef<Promise<boolean> | null>(null);
  draftRef.current = draft;

  const adopt = useCallback((p: BioPage) => {
    pageRef.current = p;
    savedBlocks.current = savedMap(p.blocks);
    setSelectedId(p.id);
    setDraft(toDraft(p));
    setSave("idle");
  }, []);

  const loadPages = useCallback(async (keep?: string) => {
    const r = await api("/api/link-in-bio", "GET");
    const list = r.ok && r.pages ? r.pages : [];
    setPages(list);
    setLimit(typeof r.limit === "number" ? r.limit : null);
    const pick = keep ? list.find((p) => p.id === keep) : undefined;
    if (pick) { adopt(pick); setView("edit"); } else { pageRef.current = null; setSelectedId(null); setDraft(null); setView("list"); }
  }, [adopt]);

  useEffect(() => { setHost(window.location.host); void loadPages(); }, [loadPages]);

  const page = pages?.find((p) => p.id === selectedId) ?? null;

  /** Sends the design and every complete block. Returns false when the server refused it. */
  const persist = useCallback(async (extra: Record<string, unknown> = {}): Promise<boolean> => {
    if (saving.current) await saving.current.catch(() => false);
    const d = draftRef.current;
    const cur = pageRef.current;
    if (!d || !cur) return false;
    const mine = ++rev.current;
    // What can be saved now: complete content, plus rows and sections around it. Unfinished content keeps its last saved version (or waits).
    const send: BioBlock[] = [];
    for (const b of d.blocks) { const n = pruneForSave(b, savedBlocks.current); if (n) send.push(n); }
    setSave("saving");
    const run = (async () => {
      const r = await api(`/api/link-in-bio/${cur.id}`, "PUT", {
        name: d.name, bio: d.bio, avatarUrl: d.avatarUrl, template: d.template, accent: d.accent, logoSize: d.logoSize, showLogo: d.showLogo, showName: d.showName,
        blocks: send, ...extra,
      });
      if (!r.ok || !r.page) { if (mine === rev.current) setSave("error"); toast(String(r.error ?? "Could not save."), "error"); return false; }
      const saved = r.page;
      pageRef.current = saved;
      savedBlocks.current = savedMap(saved.blocks);
      setPages((list) => (list ?? []).map((p) => (p.id === saved.id ? saved : p)));
      // New blocks got their real ids: adopt them without touching anything the person is still typing.
      // The saved page has the same blocks in the same order as what was sent, so the nth id sent is the nth id returned.
      const sentIds = idsOf(send);
      const savedIds = idsOf(saved.blocks);
      const renamed = new Map<string, string>();
      sentIds.forEach((sid, k) => { if (sid.startsWith("tmp_") && savedIds[k] && savedIds[k] !== sid) renamed.set(sid, savedIds[k]); });
      if (renamed.size) setDraft((cur2) => cur2 && { ...cur2, blocks: adoptIds(cur2.blocks, renamed) });
      if (mine === rev.current) setSave("saved");
      return true;
    })();
    saving.current = run;
    const ok = await run;
    if (saving.current === run) saving.current = null;
    return ok;
  }, []);

  // Every edit goes through here: update the draft, then save shortly after the last keystroke.
  const edit = useCallback((patch: Partial<Draft>) => {
    setDraft((d) => (d ? { ...d, ...patch } : d));
    setSave("idle");
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => { timer.current = null; void persist(); }, AUTOSAVE_MS);
  }, [persist]);

  const flush = useCallback(async () => {
    if (timer.current !== null) { window.clearTimeout(timer.current); timer.current = null; await persist(); }
    else if (saving.current) await saving.current.catch(() => false);
  }, [persist]);

  useEffect(() => () => { if (timer.current !== null) window.clearTimeout(timer.current); }, []);

  const publish = async () => {
    if (!page) return;
    setPublishing(true);
    await flush();
    const goingLive = !pageRef.current?.published;
    const ok = await persist({ published: goingLive });
    setPublishing(false);
    if (ok) toast(goingLive ? "Published. Your page is live." : "Unpublished. Your page is a draft again.", "success");
  };

  const openPage = (p: BioPage) => { adopt(p); setTab("content"); setSlugEdit(null); setView("edit"); };
  const backToList = async () => { await flush(); setView("list"); };

  const create = async () => {
    const name = newName.trim();
    if (!name) return;
    setCreating(true);
    const r = await api("/api/link-in-bio", "POST", { name });
    setCreating(false);
    if (!r.ok) return toast(String(r.error), "error");
    setNaming(false);
    setNewName("");
    await loadPages(r.page!.id);
  };

  const remove = async (target: BioPage) => {
    if (!(await confirmDialog(`Delete "${target.name}"? Its address will stop working.`))) return;
    const r = await api(`/api/link-in-bio/${target.id}`, "DELETE");
    if (!r.ok) return toast(String(r.error ?? "Could not delete."), "error");
    await loadPages();
  };
  const atLimit = limit !== null && (pages?.length ?? 0) >= limit;

  const saveSlug = async () => {
    if (!page || slugEdit === null) return;
    setSlugError("");
    await flush();
    const r = await api(`/api/link-in-bio/${page.id}`, "PUT", { slug: slugEdit });
    if (!r.ok || !r.page) return setSlugError(String(r.error ?? "That address can't be used."));
    pageRef.current = r.page;
    setPages((list) => (list ?? []).map((p) => (p.id === r.page!.id ? r.page! : p)));
    setSlugEdit(null);
  };

  // Only a domain that is really live (DNS proven, HTTPS active, published, not paused) replaces the platform address.
  const verifiedHost = page ? liveHostOf(page) : "";
  const publicUrl = page && host ? (verifiedHost ? `https://${verifiedHost}` : `${typeof window !== "undefined" ? window.location.protocol : "https:"}//${host}/bio/${page.slug}`) : "";
  const copy = () => { if (publicUrl) navigator.clipboard.writeText(publicUrl).then(() => toast("Address copied.", "success"), () => toast("Copy failed. Select the address and copy it.", "error")); };

  const previewPage = useMemo(() => draft && page ? {
    slug: page.slug, name: draft.name, bio: draft.bio, avatarUrl: draft.avatarUrl, template: draft.template, accent: draft.accent, logoSize: draft.logoSize, showLogo: draft.showLogo, showName: draft.showName,
    // Show what is drawable: a banner with no picture yet would only be a broken image.
    blocks: previewBlocks(draft.blocks),
  } : null, [draft, page]);

  const dot = save === "saving" ? "Saving…" : save === "saved" ? "✓ Saved" : save === "error" ? "⚠ Not saved" : "";

  return (
    <>
      <style>{`
        .lib-grid{display:grid;gap:1.1rem;grid-template-columns:minmax(210px,270px) minmax(0,1fr) minmax(250px,330px);align-items:start}
        @media (max-width:1100px){.lib-grid{grid-template-columns:minmax(0,1fr)}.lib-preview{position:static!important}}
      `}</style>

      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "1rem", flexWrap: "wrap", marginBottom: "1rem" }} className="animate-fade-up">
        <div style={{ display: "flex", alignItems: "center", gap: "0.8rem" }}>
          {view === "edit" ? (
            <button type="button" aria-label="Back to my pages" className="btn-secondary" style={{ borderRadius: 99, width: 36, height: 36, display: "grid", placeItems: "center", padding: 0 }} onClick={() => void backToList()}>←</button>
          ) : (
            <Link href="/apps" aria-label="Back" className="btn-secondary" style={{ borderRadius: 99, width: 36, height: 36, display: "grid", placeItems: "center", textDecoration: "none", padding: 0 }}>←</Link>
          )}
          <div>
            <h1 className="page-title" style={{ margin: 0, fontSize: "1.3rem" }}>Link in Bio</h1>
            <p className="page-subtitle" style={{ margin: 0 }}>{view === "edit" ? "Design your page and reorder links by dragging." : "Create bio link pages as you like — each with its own link, look and links."}</p>
          </div>
        </div>
        {view === "list" && pages !== null ? (
          <div style={{ display: "flex", alignItems: "center", gap: "0.7rem" }}>
            <span className="badge badge-neutral" style={{ fontSize: "0.7rem" }}>{limit === null ? `${pages.length} page${pages.length === 1 ? "" : "s"}` : `${pages.length} / ${limit} pages`}</span>
            <button className="btn-primary" style={{ borderRadius: 14, fontSize: "0.85rem", fontWeight: 700, padding: "0.55rem 1.1rem" }} disabled={atLimit} title={atLimit ? `Your plan allows up to ${limit} pages. Upgrade to add more.` : undefined} onClick={() => setNaming(true)}>+ New page</button>
          </div>
        ) : null}
        {view === "edit" && page ? (
          <div style={{ display: "flex", alignItems: "center", gap: "0.7rem" }}>
            <span role="status" aria-live="polite" style={{ fontSize: "0.74rem", color: save === "error" ? "var(--red-400)" : "var(--text-muted)", minWidth: 70, textAlign: "right" }}>{dot}</span>
            <button className={page.published ? "btn-secondary" : "btn-primary"} style={{ borderRadius: 14, fontSize: "0.85rem", fontWeight: 700, padding: "0.55rem 1.1rem" }} disabled={publishing} onClick={() => void publish()}>
              {publishing ? "…" : page.published ? "Unpublish" : "🌐 Publish"}
            </button>
          </div>
        ) : null}
      </div>

      {pages === null ? <p style={{ color: "var(--text-muted)" }}>Loading…</p> : view === "list" && pages.length > 0 ? (
        <div style={{ display: "grid", gap: "1.1rem", gridTemplateColumns: "repeat(auto-fill, minmax(260px, 296px))" }}>
          {pages.map((p) => (
            <div key={p.id} className="card" style={{ padding: 0, overflow: "hidden" }}>
              <div style={{ height: 86, display: "grid", placeItems: "center", background: "var(--bg-panel)", borderBottom: "1px solid var(--border)" }}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {p.avatarUrl ? <img src={p.avatarUrl} alt="" width={44} height={44} style={{ borderRadius: 99, objectFit: "cover" }} /> : <span aria-hidden style={{ fontSize: "1.6rem" }}>🔗</span>}
              </div>
              <div style={{ padding: "0.9rem" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem" }}>
                  <strong style={{ fontSize: "0.95rem", overflowWrap: "anywhere" }}>{p.name}</strong>
                  <span className={`badge ${p.published ? "badge-success" : "badge-neutral"}`} style={{ fontSize: "0.64rem" }}>{p.published ? "● Live" : "● Draft"}</span>
                </div>
                <div style={{ fontSize: "0.72rem", color: "var(--text-muted)", margin: "0.3rem 0 0.8rem", overflowWrap: "anywhere" }}>{host || "…"}/bio/{p.slug}</div>
                <div style={{ display: "flex", gap: "0.5rem" }}>
                  <button className="btn-secondary" style={{ flex: 1, fontSize: "0.8rem", fontWeight: 700 }} onClick={() => openPage(p)}>✎ Edit</button>
                  {p.published && host ? <a className="btn-secondary" aria-label={`Open ${p.name}`} style={{ textDecoration: "none", display: "grid", placeItems: "center", padding: "0 0.7rem" }} href={liveHostOf(p) ? `https://${liveHostOf(p)}` : `${window.location.protocol}//${host}/bio/${p.slug}`} target="_blank" rel="noopener noreferrer">↗</a> : null}
                  <button className="btn-secondary" aria-label={`Delete ${p.name}`} style={{ color: "var(--red-400)", padding: "0 0.7rem" }} onClick={() => void remove(p)}>🗑</button>
                </div>
              </div>
            </div>
          ))}
        </div>
      ) : !page || !draft || !previewPage ? (
        <div className="card" style={{ textAlign: "center", padding: "2.5rem" }}>
          <h2 style={{ fontSize: "1rem", fontWeight: 700 }}>Create your first page</h2>
          <p style={{ fontSize: "0.82rem", color: "var(--text-muted)", margin: "0.4rem 0 1rem" }}>Add your website, WhatsApp, booking link and socials in one place, in a design you pick.</p>
          <button className="btn-primary" style={{ fontSize: "0.82rem" }} onClick={() => setNaming(true)}>+ New page</button>
        </div>
      ) : (
        <>
          <div className="card" style={{ display: "flex", alignItems: "center", gap: "0.6rem", flexWrap: "wrap", padding: "0.6rem 0.8rem", marginBottom: "1rem" }}>
            <span className={`badge ${page.published ? "badge-success" : "badge-neutral"}`} style={{ fontSize: "0.66rem" }}>{page.published ? "● Live" : "● Draft"}</span>
            {slugEdit === null ? (
              <>
                <code style={{ fontSize: "0.85rem", overflowWrap: "anywhere" }}>{host || "…"}/bio/{page.slug}</code>
                <button className="btn-secondary" style={{ fontSize: "0.74rem" }} onClick={() => { setSlugEdit(page.slug); setSlugError(""); }}>✎ Edit</button>
                <button className="btn-secondary" style={{ fontSize: "0.74rem" }} onClick={copy}>⧉ Copy</button>
                {page.published && publicUrl ? <a className="btn-ghost" style={{ fontSize: "0.74rem", textDecoration: "none" }} href={publicUrl} target="_blank" rel="noopener noreferrer">Open ↗</a> : <span style={{ fontSize: "0.76rem", color: "var(--text-muted)" }}>Hit Publish to make this link live.</span>}
              </>
            ) : (
              <>
                <code style={{ fontSize: "0.85rem" }}>{host}/bio/</code>
                <input className="input" aria-label="Page address" style={{ maxWidth: 220 }} value={slugEdit} maxLength={40} autoFocus onChange={(e) => setSlugEdit(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") void saveSlug(); if (e.key === "Escape") setSlugEdit(null); }} />
                <button className="btn-primary" style={{ fontSize: "0.74rem" }} onClick={() => void saveSlug()}>Save</button>
                <button className="btn-ghost" style={{ fontSize: "0.74rem" }} onClick={() => setSlugEdit(null)}>Cancel</button>
                {slugError ? <span role="alert" style={{ fontSize: "0.76rem", color: "var(--red-400)" }}>{slugError}</span> : null}
              </>
            )}
            <span style={{ flex: 1 }} />
            <button className="btn-secondary" style={{ fontSize: "0.74rem" }} onClick={() => setDomainOpen(true)}>
              🌐 {page.domain ? (verifiedHost ? `● ${verifiedHost}` : "Domain: finish setup") : "Custom domain"}
            </button>
          </div>

          {page.published && !page.domain && !promptGone ? (
            <div className="card" role="note" style={{ display: "flex", alignItems: "center", gap: "0.6rem", flexWrap: "wrap", padding: "0.5rem 0.8rem", marginBottom: "1rem", fontSize: "0.8rem" }}>
              <span>🌐 Your page is live. Want it on your own address, like <strong>links.yourbrand.com</strong>?</span>
              <button className="btn-secondary" style={{ fontSize: "0.74rem" }} onClick={() => setDomainOpen(true)}>Use your own domain</button>
              <button className="btn-ghost" style={{ fontSize: "0.72rem" }} onClick={hidePrompt}>Not now</button>
            </div>
          ) : null}

          <div className="lib-grid">
            <TemplatePanel selected={draft.template} onPick={(key) => edit({ template: key })} />

            <div>
              <div role="tablist" aria-label="Editor" style={{ display: "flex", gap: "0.5rem", marginBottom: "1rem" }}>
                {([["content", "🔗 Content"], ["design", "🎨 Design"]] as const).map(([k, label]) => (
                  <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? "btn-primary" : "btn-secondary"} style={{ borderRadius: 14, fontSize: "0.85rem", fontWeight: 700 }} onClick={() => setTab(k)}>{label}</button>
                ))}
              </div>
              {tab === "content"
                ? <ContentTab blocks={draft.blocks} onChange={(blocks) => edit({ blocks })} />
                : <DesignTab draft={draft} onChange={(patch) => edit(patch)} />}
            </div>

            <aside className="lib-preview" aria-label="Live preview" style={{ position: "sticky", top: "1rem" }}>
              <div style={{ fontSize: "0.7rem", letterSpacing: "0.08em", color: "var(--text-muted)", fontWeight: 700, marginBottom: "0.5rem" }}>📱 LIVE PREVIEW</div>
              <div style={{ borderRadius: 30, padding: 8, background: "#12121c", border: "1px solid var(--border)", boxShadow: "0 18px 40px rgba(0,0,0,0.35)" }}>
                <div style={{ borderRadius: 24, overflow: "hidden", height: 640, overflowY: "auto" }}>
                  <BioRenderer page={previewPage} mode="preview" />
                </div>
              </div>
            </aside>
          </div>
        </>
      )}

      {domainOpen && page ? (
        <DomainModal
          pageId={page.id} initial={page.domain ?? null} onClose={() => setDomainOpen(false)}
          onChange={(domain) => { const next = { ...page, domain }; pageRef.current = next; setPages((list) => (list ?? []).map((p) => (p.id === next.id ? next : p))); }}
        />
      ) : null}

      {naming ? (
        <Modal
          title="New page" subtitle="Name for the new page (e.g. your business name)" onClose={() => setNaming(false)} width={440}
          footer={<><button className="btn-secondary" style={{ fontSize: "0.82rem" }} onClick={() => setNaming(false)}>Cancel</button><button className="btn-primary" style={{ fontSize: "0.82rem" }} disabled={!newName.trim() || creating} onClick={() => void create()}>{creating ? "Creating…" : "Create page"}</button></>}
        >
          <form onSubmit={(e) => { e.preventDefault(); void create(); }}>
            <Field label="Page name" htmlFor="new-bio-name"><input id="new-bio-name" className="input" value={newName} onChange={(e) => setNewName(e.target.value)} maxLength={60} placeholder="e.g. Asha Studio" autoFocus /></Field>
          </form>
        </Modal>
      ) : null}
    </>
  );
}
