"use client";

import { useCallback, useEffect, useState } from "react";
import { Field, Modal, toast } from "@/components/pipeline/ui";
import { THEMES, type BioPage, type ThemeKey } from "@/lib/link-in-bio/shared";

type Draft = Pick<BioPage, "name" | "slug" | "bio" | "avatarUrl" | "theme" | "published"> & { links: { id?: string; title: string; url: string; enabled: boolean; clicks?: number }[] };

const toDraft = (p: BioPage): Draft => ({ name: p.name, slug: p.slug, bio: p.bio, avatarUrl: p.avatarUrl, theme: p.theme, published: p.published, links: p.links.map((l) => ({ ...l })) });

async function api(url: string, method: string, body?: object) {
  const res = await fetch(url, { method, headers: body ? { "content-type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined });
  return res.json().catch(() => ({ ok: false, error: "Something went wrong." })) as Promise<{ ok: boolean; error?: string; page?: BioPage; pages?: BioPage[] }>;
}

export default function LinkInBioPage() {
  const [pages, setPages] = useState<BioPage[] | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  const [origin, setOrigin] = useState("");
  const [naming, setNaming] = useState(false);
  const [newName, setNewName] = useState("");
  const [creating, setCreating] = useState(false);

  const load = useCallback(async (keep?: string) => {
    const r = await api("/api/link-in-bio", "GET");
    const list = r.ok && r.pages ? r.pages : [];
    setPages(list);
    const pick = list.find((p) => p.id === (keep ?? selectedId)) ?? list[0];
    setSelectedId(pick?.id ?? null);
    setDraft(pick ? toDraft(pick) : null);
  }, [selectedId]);

  useEffect(() => { setOrigin(window.location.origin); void load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);

  const select = (p: BioPage) => { setSelectedId(p.id); setDraft(toDraft(p)); };
  const current = pages?.find((p) => p.id === selectedId) ?? null;

  const openCreate = () => { setNewName(""); setNaming(true); };
  const create = async () => {
    const name = newName.trim();
    if (!name) return;
    setCreating(true);
    const r = await api("/api/link-in-bio", "POST", { name });
    setCreating(false);
    if (!r.ok) return toast(String(r.error), "error");
    setNaming(false);
    await load(r.page!.id);
  };

  const save = async () => {
    if (!current || !draft) return;
    setSaving(true);
    try {
      const r = await api(`/api/link-in-bio/${current.id}`, "PUT", draft);
      if (!r.ok) return toast(String(r.error), "error");
      toast("Saved.", "success");
      await load(current.id);
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!current || !window.confirm(`Delete "${current.name}"? Its address will stop working.`)) return;
    await api(`/api/link-in-bio/${current.id}`, "DELETE");
    await load();
  };

  const setLink = (i: number, patch: Partial<Draft["links"][number]>) => setDraft((d) => d && { ...d, links: d.links.map((l, j) => (j === i ? { ...l, ...patch } : l)) });
  const move = (i: number, dir: -1 | 1) => setDraft((d) => {
    if (!d) return d;
    const j = i + dir;
    if (j < 0 || j >= d.links.length) return d;
    const links = [...d.links];
    [links[i], links[j]] = [links[j], links[i]];
    return { ...d, links };
  });

  const theme = THEMES[(draft?.theme ?? "midnight") as ThemeKey];
  const publicUrl = draft && origin ? `${origin}/bio/${draft.slug}` : "";
  const dirty = !!(current && draft && JSON.stringify(toDraft(current)) !== JSON.stringify(draft));

  return (
    <>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "1rem", flexWrap: "wrap", marginBottom: "1.5rem" }} className="animate-fade-up">
        <div>
          <h1 className="page-title">Link in Bio</h1>
          <p className="page-subtitle">One branded page for all your links, with a shareable address and click counts.</p>
        </div>
        <button className="btn-primary" style={{ fontSize: "0.8rem" }} onClick={openCreate}>+ New page</button>
      </div>

      {pages === null ? <p style={{ color: "var(--text-muted)" }}>Loading…</p> : pages.length === 0 || !draft || !current ? (
        <div className="card" style={{ textAlign: "center", padding: "2.5rem" }}>
          <h2 style={{ fontSize: "1rem", fontWeight: 700 }}>Create your first page</h2>
          <p style={{ fontSize: "0.82rem", color: "var(--text-muted)", margin: "0.4rem 0 1rem" }}>Add your website, WhatsApp, booking link and socials in one place.</p>
          <button className="btn-primary" style={{ fontSize: "0.82rem" }} onClick={openCreate}>+ New page</button>
        </div>
      ) : (
        <div style={{ display: "grid", gap: "1.25rem", gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", alignItems: "start" }}>
          <div style={{ display: "grid", gap: "0.9rem" }}>
            {pages.length > 1 ? (
              <select className="input" aria-label="Page" value={selectedId ?? ""} onChange={(e) => { const p = pages.find((x) => x.id === e.target.value); if (p) select(p); }}>
                {pages.map((p) => <option key={p.id} value={p.id}>{p.name} — {origin ? origin.replace(/^https?:\/\//, "") : ""}/bio/{p.slug}</option>)}
              </select>
            ) : null}

            <div className="card" style={{ display: "grid", gap: "0.7rem" }}>
              <Field label="Page name" htmlFor="lb-name"><input id="lb-name" className="input" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></Field>
              <Field label="Website address" htmlFor="lb-slug" hint={publicUrl ? `Your page: ${publicUrl}` : "Letters, numbers and dashes only."}>
                <div style={{ display: "flex", alignItems: "stretch", border: "1px solid var(--border)", borderRadius: "var(--radius-md)", overflow: "hidden", background: "var(--bg-elevated)" }}>
                  <span style={{ display: "flex", alignItems: "center", padding: "0 0.65rem", fontSize: "0.8rem", color: "var(--text-muted)", background: "var(--bg-panel)", borderRight: "1px solid var(--border)", whiteSpace: "nowrap" }}>{origin ? `${origin.replace(/^https?:\/\//, "")}/bio/` : "/bio/"}</span>
                  <input id="lb-slug" className="input" style={{ border: 0, borderRadius: 0, flex: 1, minWidth: 0 }} value={draft.slug} onChange={(e) => setDraft({ ...draft, slug: e.target.value })} placeholder="your-name" />
                </div>
              </Field>
              <Field label="Short bio" htmlFor="lb-bio" hint={`${draft.bio.length}/280`}><textarea id="lb-bio" className="input" rows={2} maxLength={280} value={draft.bio} onChange={(e) => setDraft({ ...draft, bio: e.target.value })} /></Field>
              <Field label="Photo address (https image link)" htmlFor="lb-avatar"><input id="lb-avatar" className="input" placeholder="https://…" value={draft.avatarUrl} onChange={(e) => setDraft({ ...draft, avatarUrl: e.target.value })} /></Field>
              <Field label="Look" htmlFor="lb-theme">
                <select id="lb-theme" className="input" value={draft.theme} onChange={(e) => setDraft({ ...draft, theme: e.target.value as ThemeKey })}>
                  {Object.entries(THEMES).map(([k, t]) => <option key={k} value={k}>{t.label}</option>)}
                </select>
              </Field>
              <label style={{ fontSize: "0.82rem", display: "flex", gap: "0.5rem", alignItems: "center" }}>
                <input type="checkbox" checked={draft.published} onChange={(e) => setDraft({ ...draft, published: e.target.checked })} /> Published (anyone with the address can see it)
              </label>
            </div>

            <div className="card" style={{ display: "grid", gap: "0.6rem" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <b style={{ fontSize: "0.88rem" }}>Links</b>
                <span style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>{current.views} views</span>
              </div>
              {draft.links.length === 0 ? <p style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>No links yet.</p> : null}
              {draft.links.map((l, i) => (
                <div key={l.id ?? `new-${i}`} style={{ border: "1px solid var(--border)", borderRadius: "var(--radius-md)", padding: "0.6rem", display: "grid", gap: "0.4rem" }}>
                  <input className="input" aria-label={`Link ${i + 1} title`} placeholder="Title (e.g. Book a call)" value={l.title} onChange={(e) => setLink(i, { title: e.target.value })} />
                  <input className="input" aria-label={`Link ${i + 1} address`} placeholder="https://… or mailto: / tel:" value={l.url} onChange={(e) => setLink(i, { url: e.target.value })} />
                  <div style={{ display: "flex", gap: "0.4rem", alignItems: "center", flexWrap: "wrap", fontSize: "0.74rem" }}>
                    <label style={{ display: "flex", gap: 4, alignItems: "center" }}><input type="checkbox" checked={l.enabled} onChange={(e) => setLink(i, { enabled: e.target.checked })} /> Shown</label>
                    <span style={{ color: "var(--text-muted)" }}>{l.clicks ?? 0} clicks</span>
                    <span style={{ flex: 1 }} />
                    <button className="btn-ghost" style={{ fontSize: "0.7rem" }} aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)}>↑</button>
                    <button className="btn-ghost" style={{ fontSize: "0.7rem" }} aria-label="Move down" disabled={i === draft.links.length - 1} onClick={() => move(i, 1)}>↓</button>
                    <button className="btn-ghost" style={{ fontSize: "0.7rem" }} onClick={() => setDraft({ ...draft, links: draft.links.filter((_, j) => j !== i) })}>Remove</button>
                  </div>
                </div>
              ))}
              <div><button className="btn-secondary" style={{ fontSize: "0.78rem" }} onClick={() => setDraft({ ...draft, links: [...draft.links, { title: "", url: "", enabled: true }] })}>+ Add link</button></div>
            </div>

            <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
              <button className="btn-primary" style={{ fontSize: "0.82rem" }} disabled={saving || !dirty} onClick={save}>{saving ? "Saving…" : dirty ? "Save changes" : "Saved"}</button>
              {current.published && publicUrl ? <a className="btn-secondary" style={{ fontSize: "0.82rem", textDecoration: "none" }} href={publicUrl} target="_blank" rel="noopener noreferrer">Open page</a> : null}
              {publicUrl ? <button className="btn-ghost" style={{ fontSize: "0.8rem" }} onClick={() => navigator.clipboard.writeText(publicUrl).then(() => toast("Address copied.", "success"), () => toast(publicUrl, "info"))}>Copy address</button> : null}
              <span style={{ flex: 1 }} />
              <button className="btn-ghost" style={{ fontSize: "0.8rem", color: "var(--red-400)" }} onClick={remove}>Delete page</button>
            </div>
          </div>

          <div style={{ position: "sticky", top: "1rem" }} aria-label="Preview">
            <div style={{ borderRadius: 24, background: theme.bg, color: theme.text, padding: "1.6rem 1.1rem", minHeight: 420, display: "flex", flexDirection: "column", alignItems: "center", gap: "0.7rem", border: "1px solid var(--border)" }}>
              {draft.avatarUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={draft.avatarUrl} alt="" width={72} height={72} style={{ borderRadius: "50%", objectFit: "cover", border: `3px solid ${theme.accent}` }} />
              ) : <div style={{ width: 72, height: 72, borderRadius: "50%", background: theme.accent, color: theme.bg, display: "grid", placeItems: "center", fontSize: "1.6rem", fontWeight: 700 }}>{(draft.name || "?").slice(0, 1).toUpperCase()}</div>}
              <div style={{ fontWeight: 700, fontSize: "1.05rem", textAlign: "center" }}>{draft.name || "Your name"}</div>
              {draft.bio ? <div style={{ fontSize: "0.8rem", opacity: 0.8, textAlign: "center" }}>{draft.bio}</div> : null}
              <div style={{ width: "100%", display: "grid", gap: "0.55rem", marginTop: "0.4rem" }}>
                {draft.links.filter((l) => l.enabled && l.title).map((l, i) => (
                  <div key={i} style={{ textAlign: "center", padding: "0.7rem", borderRadius: 12, background: theme.card, border: `1px solid color-mix(in srgb, ${theme.accent} 33.3333%, transparent)`, fontWeight: 600, fontSize: "0.85rem" }}>{l.title}</div>
                ))}
              </div>
            </div>
            {!draft.published ? <p style={{ fontSize: "0.72rem", color: "var(--text-muted)", textAlign: "center", marginTop: "0.5rem" }}>Draft: not visible to the public yet.</p> : null}
          </div>
        </div>
      )}
      {naming ? (
        <Modal
          title="New page"
          subtitle="Name for the new page (e.g. your business name)"
          onClose={() => setNaming(false)}
          width={440}
          footer={
            <>
              <button className="btn-secondary" style={{ fontSize: "0.82rem" }} onClick={() => setNaming(false)}>Cancel</button>
              <button className="btn-primary" style={{ fontSize: "0.82rem" }} disabled={!newName.trim() || creating} onClick={create}>{creating ? "Creating…" : "Create page"}</button>
            </>
          }
        >
          <form onSubmit={(e) => { e.preventDefault(); void create(); }}>
            <Field label="Page name" htmlFor="new-bio-name">
              <input id="new-bio-name" className="input" value={newName} onChange={(e) => setNewName(e.target.value)} maxLength={60} placeholder="e.g. Asha Studio" autoFocus />
            </Field>
          </form>
        </Modal>
      ) : null}
    </>
  );
}
