"use client";

// Social Media app > Planner: the list of posts with server-side filters and paging, and the row actions (edit, duplicate, publish now, cancel, delete).

import { useCallback, useEffect, useState } from "react";
import { PAGE_SIZES, PLATFORMS, POST_STATUSES, type PostStatus, type SocialPost } from "@/lib/social/shared";
import { api, type PostPage } from "./api";
import { CalendarView } from "./calendar";
import { useSocial } from "./context";
import { PlatformDot, STATUS_LABEL, StatusPill, card, input, muted } from "./ui";
import { confirmDialog, promptDialog } from "@/components/ui/dialogs";

const fmt = (t: number | null) => (t === null ? "—" : new Date(t).toLocaleString(undefined, { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }));
const dayInput = (t: number) => new Date(t - new Date(t).getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
const DAY = 86_400_000;

export function Planner() {
  const { brand, accounts, openComposer, openConnect, postsVersion } = useSocial();
  const [mounted, setMounted] = useState(false);
  const [q, setQ] = useState("");
  const [status, setStatus] = useState<PostStatus | "">("");
  const [platform, setPlatform] = useState("");
  const [account, setAccount] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(10);
  const [data, setData] = useState<PostPage | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [view, setView] = useState<"list" | "calendar">("list");

  // The default window (6 months back to 6 months ahead) is worked out after mount, so the first render never depends on the clock.
  useEffect(() => { setMounted(true); const now = Date.now(); setFrom(dayInput(now - 183 * DAY)); setTo(dayInput(now + 183 * DAY)); }, []);

  const load = useCallback(async () => {
    if (!brand || !mounted) return;
    const sp = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
    if (q.trim().length >= 3) sp.set("q", q.trim());
    if (status) sp.set("status", status);
    if (platform) sp.set("platform", platform);
    if (account) sp.set("accounts", account);
    if (from) sp.set("from", String(new Date(`${from}T00:00:00`).getTime()));
    if (to) sp.set("to", String(new Date(`${to}T23:59:59`).getTime()));
    const r = await api.posts(brand.id, sp);
    if (r.ok) { setData(r.data); setError(""); } else setError(r.error);
  }, [brand, mounted, page, pageSize, q, status, platform, account, from, to]);

  useEffect(() => { void load(); }, [load, postsVersion]);
  useEffect(() => { setPage(1); }, [q, status, platform, account, from, to, pageSize, brand?.id]);

  const act = async (p: SocialPost, action: "cancel" | "publish-now" | "duplicate" | "delete" | "approve" | "reject") => {
    if (!brand) return;
    if (action === "delete" && !(await confirmDialog("Delete this post?"))) return;
    let note = "";
    if (action === "reject") { const n = (await promptDialog("What should change? (shown to the author)")); if (n === null) return; note = n; }
    setBusy(p.id);
    const r = action === "delete" ? await api.deletePost(brand.id, p.id) : action === "approve" ? await api.approve(brand.id, p.id) : action === "reject" ? await api.reject(brand.id, p.id, note) : await api.act(brand.id, p.id, action);
    setBusy("");
    if (!r.ok) setError(r.error); else setError("");
    await load();
  };

  const acct = (id: string) => accounts.find((a) => a.id === id);

  if (brand && !accounts.length && data && data.total === 0) {
    return (
      <div style={{ ...card, padding: "2.5rem 1rem", textAlign: "center" }}>
        <h2 style={{ margin: "0 0 0.4rem", fontSize: "1.1rem" }}>Start by adding an account</h2>
        <p style={{ ...muted, maxWidth: 520, margin: "0 auto 1rem" }}>Add a test account to plan and schedule posts. Real connections for Facebook, Instagram, Google Business Profile and more are coming soon.</p>
        <button type="button" className="btn-primary" onClick={openConnect}>Add accounts</button>
      </div>
    );
  }

  const toggle = (
    <div role="group" aria-label="View" style={{ display: "flex", gap: 4 }}>
      {(["list", "calendar"] as const).map((v) => (
        <button key={v} type="button" aria-pressed={view === v} className={view === v ? "btn-primary" : "btn-secondary"} style={{ padding: "4px 14px", fontSize: "0.8rem", textTransform: "capitalize" }} onClick={() => setView(v)}>{v}</button>
      ))}
    </div>
  );

  if (view === "calendar") {
    return <div style={{ display: "grid", gap: "0.8rem" }}><div style={{ display: "flex", justifyContent: "flex-end" }}>{toggle}</div><CalendarView /></div>;
  }

  return (
    <div style={{ display: "grid", gap: "0.8rem" }}>
      <div style={{ ...card, padding: "0.8rem 1rem", display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        {toggle}
        <input aria-label="Search by caption" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by caption (3 or more letters)" style={{ ...input, maxWidth: 280 }} />
        <select aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value as PostStatus | "")} style={{ ...input, width: "auto" }}>
          <option value="">All statuses</option>
          {POST_STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
        </select>
        <select aria-label="Platform" value={platform} onChange={(e) => setPlatform(e.target.value)} style={{ ...input, width: "auto" }}>
          <option value="">All platforms</option>
          {PLATFORMS.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
        </select>
        <select aria-label="Account" value={account} onChange={(e) => setAccount(e.target.value)} style={{ ...input, width: "auto", maxWidth: 220 }}>
          <option value="">All accounts</option>
          {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
        </select>
        <input aria-label="From" type="date" value={from} onChange={(e) => setFrom(e.target.value)} style={{ ...input, width: "auto" }} />
        <span style={muted}>to</span>
        <input aria-label="To" type="date" value={to} onChange={(e) => setTo(e.target.value)} style={{ ...input, width: "auto" }} />
      </div>

      {error ? <p role="alert" style={{ color: "#EF4444", margin: 0 }}>{error}</p> : null}

      <div style={{ ...card, overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 820 }}>
          <thead>
            <tr style={{ textAlign: "left", ...muted }}>
              {["Caption", "Media", "Status", "Type", "Date", "Social", ""].map((h) => <th key={h} style={{ padding: "10px 12px", fontWeight: 600, borderBottom: "1px solid var(--border)" }}>{h}</th>)}
            </tr>
          </thead>
          <tbody>
            {!data ? <tr><td colSpan={7} style={{ padding: 24, ...muted }}>Loading…</td></tr> : null}
            {data && data.items.length === 0 ? <tr><td colSpan={7} style={{ padding: 24, textAlign: "center", ...muted }}>No posts match. Press <b>New Post</b> to create one.</td></tr> : null}
            {data?.items.map((p) => (
              <tr key={p.id} style={{ borderBottom: "1px solid var(--border)", opacity: busy === p.id ? 0.5 : 1 }}>
                <td style={{ padding: "10px 12px", maxWidth: 320 }}>
                  <div style={{ overflow: "hidden", textOverflow: "ellipsis", display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", fontSize: "0.88rem" }}>{p.caption || <span style={muted}>(media only)</span>}</div>
                  {p.status === "failed" && p.error ? <div style={{ color: "#EF4444", fontSize: "0.76rem" }}>{p.error}</div> : null}
                </td>
                <td style={{ padding: "10px 12px", ...muted }}>{p.mediaUrls.length ? `${p.mediaUrls.length} file${p.mediaUrls.length > 1 ? "s" : ""}` : "—"}</td>
                <td style={{ padding: "10px 12px" }}><StatusPill status={p.status} /></td>
                <td style={{ padding: "10px 12px", fontSize: "0.84rem", textTransform: "capitalize" }}>{p.type === "native" ? "Native post" : p.type}</td>
                <td style={{ padding: "10px 12px", fontSize: "0.82rem", whiteSpace: "nowrap" }}>{fmt(p.publishedAt ?? p.scheduledAt ?? p.createdAt)}</td>
                <td style={{ padding: "10px 12px" }}>
                  <div style={{ display: "flex", gap: 4 }}>
                    {p.accountIds.map((id) => { const a = acct(id); return a ? <PlatformDot key={id} platform={a.platform} size={22} /> : null; })}
                    {!p.accountIds.length ? <span style={muted}>—</span> : null}
                  </div>
                </td>
                <td style={{ padding: "10px 12px", whiteSpace: "nowrap", textAlign: "right" }}>
                  <div style={{ display: "inline-flex", gap: 4, flexWrap: "wrap", justifyContent: "flex-end" }}>
                    {p.status !== "published" && p.status !== "publishing" ? <button type="button" className="btn-secondary" style={{ padding: "2px 9px", fontSize: "0.74rem" }} onClick={() => openComposer(p)}>Edit</button> : null}
                    {p.status === "pending_approval" ? <button type="button" className="btn-primary" style={{ padding: "2px 9px", fontSize: "0.74rem" }} onClick={() => void act(p, "approve")}>Approve</button> : null}
                    {p.status === "pending_approval" ? <button type="button" className="btn-secondary" style={{ padding: "2px 9px", fontSize: "0.74rem" }} onClick={() => void act(p, "reject")}>Request changes</button> : null}
                    {["draft", "scheduled", "failed", "pending_approval"].includes(p.status) ? <button type="button" className="btn-secondary" style={{ padding: "2px 9px", fontSize: "0.74rem" }} onClick={() => void act(p, "publish-now")}>{p.status === "failed" ? "Retry" : "Publish now"}</button> : null}
                    {["scheduled", "pending_approval"].includes(p.status) ? <button type="button" className="btn-secondary" style={{ padding: "2px 9px", fontSize: "0.74rem" }} onClick={() => void act(p, "cancel")}>Cancel</button> : null}
                    <button type="button" className="btn-secondary" style={{ padding: "2px 9px", fontSize: "0.74rem" }} onClick={() => void act(p, "duplicate")}>Duplicate</button>
                    {p.status !== "publishing" ? <button type="button" className="btn-secondary" style={{ padding: "2px 9px", fontSize: "0.74rem", color: "#EF4444" }} onClick={() => void act(p, "delete")}>Delete</button> : null}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {data ? (
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
          <span style={muted}>{data.total === 0 ? "0 results" : `${(data.page - 1) * data.pageSize + 1} to ${Math.min(data.page * data.pageSize, data.total)} of ${data.total} result${data.total === 1 ? "" : "s"}`}</span>
          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <label style={muted} htmlFor="sm-rows">Rows per page</label>
            <select id="sm-rows" value={pageSize} onChange={(e) => setPageSize(Number(e.target.value))} style={{ ...input, width: "auto" }}>
              {PAGE_SIZES.map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
            <button type="button" className="btn-secondary" disabled={data.page <= 1} onClick={() => setPage(data.page - 1)}>Previous</button>
            <span style={muted}>{data.page} / {data.pages}</span>
            <button type="button" className="btn-secondary" disabled={data.page >= data.pages} onClick={() => setPage(data.page + 1)}>Next</button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
