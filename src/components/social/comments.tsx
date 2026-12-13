"use client";

// Social Media app > Comments: one inbox for every account of the brand, a platform list on the side, filters (unread, replied, account, search), mark read, reply.
// Comments are added by hand on test accounts for now (and marked so). Real connections will bring the comments of their pages and profiles into the same inbox.

import { useCallback, useEffect, useState } from "react";
import { PLATFORMS, type PlatformKey } from "@/lib/social/shared";
import type { SocialComment } from "@/lib/social/more";
import { api } from "./api";
import { useSocial } from "./context";
import { PlatformDot, card, input, muted } from "./ui";
import { confirmDialog } from "@/components/ui/dialogs";

const fmt = (t: number) => new Date(t).toLocaleString(undefined, { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
const small: React.CSSProperties = { padding: "2px 9px", fontSize: "0.74rem" };

export function Comments() {
  const { brand, accounts } = useSocial();
  const [platform, setPlatform] = useState<PlatformKey | "">("");
  const [account, setAccount] = useState("");
  const [filter, setFilter] = useState<"all" | "unread" | "replied">("all");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<{ items: SocialComment[]; total: number; unread: number; pages: number; page: number } | null>(null);
  const [error, setError] = useState("");
  const [replying, setReplying] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [adding, setAdding] = useState(false);
  const [sample, setSample] = useState({ accountId: "", author: "", text: "" });

  const load = useCallback(async () => {
    if (!brand) return;
    const sp = new URLSearchParams({ page: String(page) });
    if (platform) sp.set("platform", platform);
    if (account) sp.set("account", account);
    if (filter === "unread") sp.set("unread", "1");
    if (filter === "replied") sp.set("replied", "1");
    if (q.trim().length >= 2) sp.set("q", q.trim());
    const r = await api.comments(brand.id, sp);
    if (r.ok) { setData(r.data); setError(""); } else setError(r.error);
  }, [brand, page, platform, account, filter, q]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => { setPage(1); }, [platform, account, filter, q, brand?.id]);

  const present = PLATFORMS.filter((p) => accounts.some((a) => a.platform === p.key));
  const run = async (fn: () => Promise<{ ok: boolean; error?: string }>) => { const r = await fn(); setError(r.ok ? "" : r.error ?? "Something went wrong."); await load(); return r.ok; };

  const addSample = async () => {
    if (!brand) return;
    const ok = await run(() => api.addComment(brand.id, { accountId: sample.accountId || accounts[0]?.id || "", text: sample.text, author: sample.author }));
    if (ok) { setSample({ ...sample, text: "", author: "" }); setAdding(false); }
  };

  return (
    <div style={{ display: "grid", gridTemplateColumns: "minmax(150px, 190px) 1fr", gap: "1rem", alignItems: "start" }}>
      <aside style={{ ...card, padding: "0.6rem" }} aria-label="Platforms">
        {[{ key: "" as const, label: "All comments" }, ...present].map((p) => (
          <button key={p.key || "all"} type="button" aria-pressed={platform === p.key} onClick={() => setPlatform(p.key as PlatformKey | "")}
            style={{ display: "flex", alignItems: "center", gap: 8, width: "100%", textAlign: "left", padding: "7px 10px", borderRadius: 8, cursor: "pointer", border: "none", fontSize: "0.86rem", background: platform === p.key ? "color-mix(in srgb, var(--accent) 16%, transparent)" : "transparent", color: platform === p.key ? "var(--accent)" : "var(--text-primary)" }}>
            {p.key ? <PlatformDot platform={p.key as PlatformKey} size={20} /> : null}{p.label}
          </button>
        ))}
      </aside>

      <section style={{ display: "grid", gap: "0.7rem", minWidth: 0 }}>
        <div style={{ ...card, padding: "0.7rem 0.9rem", display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          <select aria-label="Show" value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)} style={{ ...input, width: "auto" }}>
            <option value="all">All comments</option><option value="unread">Unread</option><option value="replied">Replied</option>
          </select>
          <select aria-label="Account" value={account} onChange={(e) => setAccount(e.target.value)} style={{ ...input, width: "auto", maxWidth: 220 }}>
            <option value="">All accounts</option>
            {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
          <input aria-label="Search by word" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by word" style={{ ...input, maxWidth: 220 }} />
          <button type="button" className="btn-secondary" onClick={() => brand && void run(() => api.readAllComments(brand.id))} disabled={!data?.unread}>Mark all read{data?.unread ? ` (${data.unread})` : ""}</button>
          <button type="button" className="btn-secondary" onClick={() => void (async () => { if (brand) { const r = await api.sync(brand.id); if (r.ok && r.data.errors.length) setError(r.data.errors.join(" ")); } await load(); })()}>Refresh</button>
          <button type="button" className="btn-secondary" disabled={!accounts.length} onClick={() => setAdding((v) => !v)} style={{ marginLeft: "auto" }}>Add a sample comment</button>
        </div>

        {adding ? (
          <div style={{ ...card, padding: "0.8rem 0.9rem", display: "grid", gap: 8 }}>
            <p style={{ ...muted, margin: 0 }}>Comments from real accounts will arrive by themselves once real connections are available. Until then, add a sample comment on a test account to try the inbox.</p>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 8 }}>
              <select aria-label="Account for the comment" value={sample.accountId || accounts[0]?.id || ""} onChange={(e) => setSample({ ...sample, accountId: e.target.value })} style={input}>{accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select>
              <input aria-label="Author" value={sample.author} onChange={(e) => setSample({ ...sample, author: e.target.value })} placeholder="Author name" style={input} />
            </div>
            <textarea aria-label="Comment text" rows={2} value={sample.text} onChange={(e) => setSample({ ...sample, text: e.target.value })} placeholder="Comment" style={{ ...input, resize: "vertical" }} />
            <div><button type="button" className="btn-primary" onClick={() => void addSample()}>Add comment</button></div>
          </div>
        ) : null}

        {error ? <p role="alert" style={{ color: "#EF4444", margin: 0 }}>{error}</p> : null}
        {data && data.items.length === 0 ? <div style={{ ...card, padding: "2rem 1rem", textAlign: "center", ...muted }}>No comments yet.</div> : null}

        {data?.items.map((c) => (
          <article key={c.id} style={{ ...card, padding: "0.8rem 1rem", borderLeft: c.readAt === null ? "3px solid var(--accent)" : "3px solid transparent" }}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <PlatformDot platform={c.platform} size={22} />
                <b style={{ fontSize: "0.88rem" }}>{c.author}</b>
                <span style={muted}>on {accounts.find((a) => a.id === c.accountId)?.name ?? "an account"} · {fmt(c.createdAt)}</span>
                {c.source === "test" ? <span style={{ fontSize: "0.66rem", border: "1px solid var(--border)", borderRadius: 999, padding: "1px 7px", color: "var(--text-muted)" }}>sample</span> : null}
              </div>
              <div style={{ display: "flex", gap: 6 }}>
                {c.readAt === null ? <button type="button" className="btn-secondary" style={small} onClick={() => brand && void run(() => api.readComment(brand.id, c.id))}>Mark read</button> : null}
                <button type="button" className="btn-secondary" style={small} onClick={() => { setReplying(replying === c.id ? null : c.id); setDraft(c.reply); }}>{c.repliedAt ? "Edit reply" : "Reply"}</button>
                <button type="button" className="btn-secondary" style={{ ...small, color: "#EF4444" }} onClick={async () => brand && (await confirmDialog("Delete this comment?")) && void run(() => api.deleteComment(brand.id, c.id))}>Delete</button>
              </div>
            </div>
            <p style={{ margin: "8px 0 0", fontSize: "0.9rem", whiteSpace: "pre-wrap" }}>{c.text}</p>
            {c.reply && replying !== c.id ? <div style={{ margin: "8px 0 0", padding: "6px 10px", borderRadius: 8, background: "var(--bg-hover, rgba(127,127,127,.1))", fontSize: "0.84rem" }}><span style={muted}>Your reply · {c.repliedAt ? fmt(c.repliedAt) : ""}</span><div style={{ whiteSpace: "pre-wrap" }}>{c.reply}</div></div> : null}
            {replying === c.id ? (
              <div style={{ marginTop: 8, display: "grid", gap: 6 }}>
                <textarea aria-label="Your reply" rows={2} value={draft} onChange={(e) => setDraft(e.target.value)} style={{ ...input, resize: "vertical" }} />
                <div style={{ display: "flex", gap: 6 }}>
                  <button type="button" className="btn-primary" style={{ padding: "3px 14px" }} onClick={async () => { if (brand && (await run(() => api.replyComment(brand.id, c.id, draft)))) setReplying(null); }}>Send reply</button>
                  <button type="button" className="btn-secondary" style={{ padding: "3px 14px" }} onClick={() => setReplying(null)}>Cancel</button>
                </div>
                <span style={{ ...muted, fontSize: "0.74rem" }}>For a test account the reply stays in Cluvex.</span>
              </div>
            ) : null}
          </article>
        ))}

        {data && data.pages > 1 ? (
          <div style={{ display: "flex", gap: 8, alignItems: "center", justifyContent: "flex-end" }}>
            <button type="button" className="btn-secondary" disabled={data.page <= 1} onClick={() => setPage(data.page - 1)}>Previous</button>
            <span style={muted}>{data.page} / {data.pages}</span>
            <button type="button" className="btn-secondary" disabled={data.page >= data.pages} onClick={() => setPage(data.page + 1)}>Next</button>
          </div>
        ) : null}
      </section>
    </div>
  );
}
