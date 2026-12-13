"use client";

// Social Media app > Content: Bulk upload (CSV), Recurring posts, Templates and the Approval queue.

import { useCallback, useEffect, useState } from "react";
import { SAMPLE_CSV, type ImportRow, type PostTemplate, type RecurringRule } from "@/lib/social/content";
import { POST_TYPES, type PostType, type SocialPost } from "@/lib/social/shared";
import { api } from "./api";
import { useSocial } from "./context";
import { CategoryTab, ReviewTab, RssTab } from "./content-more";
import { PlatformDot, StatusPill, card, input, label, muted } from "./ui";
import { confirmDialog, promptDialog } from "@/components/ui/dialogs";

const SUBTABS = ["Bulk upload", "Recurring", "Templates", "Approval", "Review", "RSS", "Category queue"] as const;
type Sub = (typeof SUBTABS)[number];
const fmt = (t: number | null) => (t === null ? "—" : new Date(t).toLocaleString(undefined, { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }));
const small: React.CSSProperties = { padding: "2px 9px", fontSize: "0.74rem" };

function AccountPicker({ ids, setIds }: { ids: string[]; setIds: (v: string[]) => void }) {
  const { accounts } = useSocial();
  const live = accounts.filter((a) => a.status === "connected");
  if (!live.length) return <p style={muted}>No account is connected yet. Press <b>Socials</b> at the top to add one.</p>;
  return (
    <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
      {live.map((a) => {
        const on = ids.includes(a.id);
        return (
          <button key={a.id} type="button" aria-pressed={on} onClick={() => setIds(on ? ids.filter((x) => x !== a.id) : [...ids, a.id])}
            style={{ display: "flex", alignItems: "center", gap: 8, padding: "4px 12px 4px 5px", borderRadius: 999, cursor: "pointer", fontSize: "0.8rem", border: `1px solid ${on ? "var(--accent)" : "var(--border)"}`, background: on ? "color-mix(in srgb, var(--accent) 16%, transparent)" : "transparent", color: "var(--text-primary)" }}>
            <PlatformDot platform={a.platform} size={20} />{a.name}
          </button>
        );
      })}
    </div>
  );
}

// ─── Bulk upload ────────────────────────────────────────────────────────────

function BulkUpload() {
  const { brand } = useSocial();
  const [ids, setIds] = useState<string[]>([]);
  const [csv, setCsv] = useState("");
  const [fileName, setFileName] = useState("");
  const [rows, setRows] = useState<ImportRow[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ batchId: string; created: number; skipped: number } | null>(null);
  const [undone, setUndone] = useState<number | null>(null);

  const onFile = async (f: File | undefined) => {
    if (!f) return;
    setError(""); setRows(null); setResult(null);
    if (f.size > 2_000_000) { setError("The file is too large (2 MB at most)."); return; }
    if (!/\.csv$|\.txt$/i.test(f.name)) { setError("Upload a .csv file. (Save an Excel sheet as CSV first.)"); return; }
    setFileName(f.name);
    setCsv(await f.text());
  };

  const check = async () => {
    if (!brand) return;
    setBusy(true); setError(""); setResult(null); setUndone(null);
    const r = await api.previewImport(brand.id, csv, ids);
    setBusy(false);
    if (!r.ok) { setError(r.error); setRows(null); return; }
    setRows(r.data.rows);
  };

  const commit = async () => {
    if (!brand) return;
    setBusy(true); setError("");
    const r = await api.commitImport(brand.id, csv, ids);
    setBusy(false);
    if (!r.ok) { setError(r.error); return; }
    setResult(r.data.result); setRows(null); setCsv(""); setFileName("");
  };

  const undo = async () => {
    if (!brand || !result) return;
    const r = await api.undoImport(brand.id, result.batchId);
    if (r.ok) { setUndone(r.data.result.removed); setResult(null); } else setError(r.error);
  };

  const sample = () => {
    const url = URL.createObjectURL(new Blob([SAMPLE_CSV], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url; a.download = "cluvex-social-sample.csv"; a.click();
    URL.revokeObjectURL(url);
  };

  const good = rows?.filter((r) => r.ok).length ?? 0;
  return (
    <div style={{ display: "grid", gap: 14 }}>
      <p style={{ ...muted, margin: 0 }}>Upload many posts at once. Columns: <b>date, text, link, media</b> (media addresses separated by a space). Dates read like <code>2026-12-01 10:00</code>. Up to 500 rows.</p>
      <div><span style={label}>1. Post to</span><AccountPicker ids={ids} setIds={setIds} /></div>
      <div>
        <span style={label}>2. File</span>
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <input type="file" accept=".csv,text/csv" aria-label="CSV file" onChange={(e) => void onFile(e.target.files?.[0])} />
          <button type="button" className="btn-secondary" onClick={sample}>Download sample CSV</button>
          {fileName ? <span style={muted}>{fileName}</span> : null}
        </div>
      </div>
      <div><button type="button" className="btn-primary" disabled={busy || !csv || !ids.length} onClick={() => void check()}>{busy ? "Checking…" : "3. Check the file"}</button></div>
      {error ? <p role="alert" style={{ color: "#EF4444", margin: 0 }}>{error}</p> : null}
      {undone !== null ? <p style={{ ...muted, color: "#22C55E" }}>Import undone: {undone} post{undone === 1 ? "" : "s"} removed.</p> : null}
      {result ? (
        <div style={{ ...card, padding: "0.8rem 1rem" }}>
          <b style={{ color: "#22C55E" }}>{result.created} post{result.created === 1 ? "" : "s"} scheduled.</b> {result.skipped ? <span style={muted}>{result.skipped} row{result.skipped === 1 ? "" : "s"} skipped because of errors.</span> : null}
          <div style={{ marginTop: 8 }}><button type="button" className="btn-secondary" onClick={() => void undo()}>Undo this import</button></div>
        </div>
      ) : null}
      {rows ? (
        <div style={{ ...card, overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 560 }}>
            <thead><tr style={{ textAlign: "left", ...muted }}>{["Line", "Result", "When", "Text"].map((h) => <th key={h} style={{ padding: "8px 10px", fontWeight: 600, borderBottom: "1px solid var(--border)" }}>{h}</th>)}</tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.line} style={{ borderBottom: "1px solid var(--border)" }}>
                  <td style={{ padding: "8px 10px" }}>{r.line}</td>
                  <td style={{ padding: "8px 10px", color: r.ok ? "#22C55E" : "#EF4444", fontSize: "0.82rem" }}>{r.ok ? "OK" : r.error}</td>
                  <td style={{ padding: "8px 10px", fontSize: "0.82rem", whiteSpace: "nowrap" }}>{fmt(r.value?.scheduledAt ?? null)}</td>
                  <td style={{ padding: "8px 10px", fontSize: "0.84rem", maxWidth: 360, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.value?.caption ?? ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div style={{ padding: "10px", display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
            <span style={muted}>{good} ready, {rows.length - good} with errors (skipped).</span>
            <button type="button" className="btn-primary" disabled={busy || good === 0} onClick={() => void commit()}>{busy ? "Scheduling…" : `Schedule ${good} post${good === 1 ? "" : "s"}`}</button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

// ─── Recurring ──────────────────────────────────────────────────────────────

function Recurring() {
  const { brand, postsVersion } = useSocial();
  const [rules, setRules] = useState<RecurringRule[]>([]);
  const [ids, setIds] = useState<string[]>([]);
  const [caption, setCaption] = useState("");
  const [frequency, setFrequency] = useState("weekly");
  const [startsAt, setStartsAt] = useState("");
  const [endsAt, setEndsAt] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(async () => { if (brand) { const r = await api.recurring(brand.id); if (r.ok) setRules(r.data.rules); } }, [brand]);
  useEffect(() => { void load(); }, [load, postsVersion]);

  const create = async () => {
    if (!brand) return;
    setError("");
    const r = await api.createRecurring(brand.id, { caption, accountIds: ids, frequency, startsAt: startsAt ? new Date(startsAt).getTime() : null, endsAt: endsAt ? new Date(`${endsAt}T23:59:59`).getTime() : null });
    if (!r.ok) { setError(r.error); return; }
    setCaption(""); setStartsAt(""); setEndsAt("");
    await load();
  };

  return (
    <div style={{ display: "grid", gap: 14 }}>
      <p style={{ ...muted, margin: 0 }}>A recurring post goes out every day, week or month. Cluvex makes the next two weeks of posts as ordinary scheduled posts, so you can still edit or cancel each one in the Planner.</p>
      <div style={{ ...card, padding: "0.9rem 1rem", display: "grid", gap: 10 }}>
        <div><span style={label}>Post to</span><AccountPicker ids={ids} setIds={setIds} /></div>
        <div><label htmlFor="rec-cap" style={label}>Caption</label><textarea id="rec-cap" rows={3} value={caption} onChange={(e) => setCaption(e.target.value)} style={{ ...input, resize: "vertical" }} /></div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 10 }}>
          <div><label htmlFor="rec-freq" style={label}>Repeats</label><select id="rec-freq" value={frequency} onChange={(e) => setFrequency(e.target.value)} style={input}><option value="daily">Every day</option><option value="weekly">Every week</option><option value="monthly">Every month</option></select></div>
          <div><label htmlFor="rec-start" style={label}>First post</label><input id="rec-start" type="datetime-local" value={startsAt} onChange={(e) => setStartsAt(e.target.value)} style={input} /></div>
          <div><label htmlFor="rec-end" style={label}>Ends (optional)</label><input id="rec-end" type="date" value={endsAt} onChange={(e) => setEndsAt(e.target.value)} style={input} /></div>
        </div>
        {error ? <p role="alert" style={{ color: "#EF4444", margin: 0, fontSize: "0.86rem" }}>{error}</p> : null}
        <div><button type="button" className="btn-primary" onClick={() => void create()}>Create recurring post</button></div>
      </div>
      <div style={{ ...card, overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 620 }}>
          <thead><tr style={{ textAlign: "left", ...muted }}>{["Caption", "Repeats", "First post", "Posts made", "Status", ""].map((h) => <th key={h} style={{ padding: "8px 10px", fontWeight: 600, borderBottom: "1px solid var(--border)" }}>{h}</th>)}</tr></thead>
          <tbody>
            {rules.length === 0 ? <tr><td colSpan={6} style={{ padding: 22, textAlign: "center", ...muted }}>No recurring posts yet.</td></tr> : null}
            {rules.map((r) => (
              <tr key={r.id} style={{ borderBottom: "1px solid var(--border)" }}>
                <td style={{ padding: "8px 10px", maxWidth: 280, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.caption}</td>
                <td style={{ padding: "8px 10px", textTransform: "capitalize" }}>{r.frequency}</td>
                <td style={{ padding: "8px 10px", fontSize: "0.82rem", whiteSpace: "nowrap" }}>{fmt(r.startsAt)}</td>
                <td style={{ padding: "8px 10px" }}>{r.postsCount}</td>
                <td style={{ padding: "8px 10px", fontSize: "0.82rem", color: r.status === "active" ? "#22C55E" : "#EAB308" }}>{r.status === "active" ? "Active" : "Paused"}</td>
                <td style={{ padding: "8px 10px", textAlign: "right", whiteSpace: "nowrap" }}>
                  <button type="button" className="btn-secondary" style={small} onClick={() => brand && void api.setRecurring(brand.id, r.id, r.status === "active" ? "paused" : "active").then(load)}>{r.status === "active" ? "Pause" : "Resume"}</button>{" "}
                  <button type="button" className="btn-secondary" style={{ ...small, color: "#EF4444" }} onClick={async () => { if (brand && (await confirmDialog("Delete this rule? Posts it already made stay in the Planner."))) void api.deleteRecurring(brand.id, r.id, (await confirmDialog("Also remove its posts that have not gone out yet?"))).then(load); }}>Delete</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ─── Templates ──────────────────────────────────────────────────────────────

function Templates() {
  const { brand, openComposer } = useSocial();
  const [items, setItems] = useState<PostTemplate[]>([]);
  const [name, setName] = useState("");
  const [caption, setCaption] = useState("");
  const [type, setType] = useState<PostType>("native");
  const [error, setError] = useState("");
  const load = useCallback(async () => { if (brand) { const r = await api.templates(brand.id); if (r.ok) setItems(r.data.templates); } }, [brand]);
  useEffect(() => { void load(); }, [load]);

  const save = async () => {
    if (!brand) return;
    setError("");
    const r = await api.saveTemplate(brand.id, { name, caption, type });
    if (!r.ok) { setError(r.error); return; }
    setName(""); setCaption("");
    await load();
  };

  return (
    <div style={{ display: "grid", gap: 14 }}>
      <p style={{ ...muted, margin: 0 }}>Save the posts you reuse. Press <b>Use</b> to start a new post from a template.</p>
      <div style={{ ...card, padding: "0.9rem 1rem", display: "grid", gap: 10 }}>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 10 }}>
          <div><label htmlFor="tpl-name" style={label}>Template name</label><input id="tpl-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={100} style={input} /></div>
          <div><label htmlFor="tpl-type" style={label}>Type</label><select id="tpl-type" value={type} onChange={(e) => setType(e.target.value as PostType)} style={input}>{POST_TYPES.filter((t) => t !== "imported").map((t) => <option key={t} value={t}>{t}</option>)}</select></div>
        </div>
        <div><label htmlFor="tpl-cap" style={label}>Caption</label><textarea id="tpl-cap" rows={3} value={caption} onChange={(e) => setCaption(e.target.value)} style={{ ...input, resize: "vertical" }} /></div>
        {error ? <p role="alert" style={{ color: "#EF4444", margin: 0, fontSize: "0.86rem" }}>{error}</p> : null}
        <div><button type="button" className="btn-primary" onClick={() => void save()}>Save template</button></div>
      </div>
      <div style={{ display: "grid", gap: 8 }}>
        {items.length === 0 ? <p style={muted}>No templates yet.</p> : null}
        {items.map((t) => (
          <div key={t.id} style={{ ...card, padding: "0.7rem 1rem", display: "flex", justifyContent: "space-between", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
            <div style={{ minWidth: 0 }}>
              <b style={{ fontSize: "0.9rem" }}>{t.name}</b> <span style={muted}>· {t.type}</span>
              <div style={{ ...muted, maxWidth: 560, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{t.caption}</div>
            </div>
            <div style={{ display: "flex", gap: 6 }}>
              <button type="button" className="btn-secondary" style={small} onClick={() => openComposer(null, { caption: t.caption, link: t.link, type: t.type })}>Use</button>
              <button type="button" className="btn-secondary" style={{ ...small, color: "#EF4444" }} onClick={() => brand && void api.deleteTemplate(brand.id, t.id).then(load)}>Delete</button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

// ─── Approval ───────────────────────────────────────────────────────────────

function Approval() {
  const { brand, accounts, postsVersion } = useSocial();
  const [posts, setPosts] = useState<SocialPost[] | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    if (!brand) return;
    const r = await api.postsAll(brand.id, new URLSearchParams({ status: "pending_approval" }));
    if (r.ok) setPosts(r.data.items); else setError(r.error);
  }, [brand]);
  useEffect(() => { void load(); }, [load, postsVersion]);

  const decide = async (p: SocialPost, ok: boolean) => {
    if (!brand) return;
    let note = "";
    if (!ok) { const n = (await promptDialog("What should change? (shown to the author)")); if (n === null) return; note = n; }
    const r = ok ? await api.approve(brand.id, p.id) : await api.reject(brand.id, p.id, note);
    if (!r.ok) setError(r.error); else setError("");
    await load();
  };

  return (
    <div style={{ display: "grid", gap: 10 }}>
      <p style={{ ...muted, margin: 0 }}>Posts waiting for a review. Approve to put a post in the queue, or ask for changes to send it back as a draft with your note.</p>
      {error ? <p role="alert" style={{ color: "#EF4444", margin: 0 }}>{error}</p> : null}
      {posts === null ? <p style={muted}>Loading…</p> : null}
      {posts?.length === 0 ? <p style={muted}>Nothing is waiting for approval.</p> : null}
      {posts?.map((p) => (
        <div key={p.id} style={{ ...card, padding: "0.8rem 1rem", display: "flex", justifyContent: "space-between", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 4 }}>
              <StatusPill status={p.status} />
              <span style={muted}>{fmt(p.scheduledAt)}</span>
              <span style={{ display: "flex", gap: 3 }}>{p.accountIds.map((id) => { const a = accounts.find((x) => x.id === id); return a ? <PlatformDot key={id} platform={a.platform} size={18} /> : null; })}</span>
            </div>
            <div style={{ fontSize: "0.9rem", whiteSpace: "pre-wrap" }}>{p.caption || "(media only)"}</div>
          </div>
          <div style={{ display: "flex", gap: 6 }}>
            <button type="button" className="btn-primary" style={{ padding: "4px 14px" }} onClick={() => void decide(p, true)}>Approve</button>
            <button type="button" className="btn-secondary" style={{ padding: "4px 14px" }} onClick={() => void decide(p, false)}>Request changes</button>
          </div>
        </div>
      ))}
    </div>
  );
}

export function ContentHub() {
  const [sub, setSub] = useState<Sub>("Bulk upload");
  return (
    <div style={{ display: "grid", gap: "1rem" }}>
      <div role="tablist" aria-label="Content" style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        {SUBTABS.map((t) => (
          <button key={t} type="button" role="tab" aria-selected={sub === t} onClick={() => setSub(t)}
            style={{ padding: "6px 14px", borderRadius: 999, cursor: "pointer", fontSize: "0.84rem", fontWeight: 600, border: `1px solid ${sub === t ? "var(--accent)" : "var(--border)"}`, background: sub === t ? "color-mix(in srgb, var(--accent) 16%, transparent)" : "transparent", color: sub === t ? "var(--accent)" : "var(--text-primary)" }}>{t}</button>
        ))}
      </div>
      {sub === "Bulk upload" ? <BulkUpload /> : sub === "Recurring" ? <Recurring /> : sub === "Templates" ? <Templates /> : sub === "Approval" ? <Approval /> : sub === "Review" ? <ReviewTab /> : sub === "RSS" ? <RssTab /> : <CategoryTab />}
    </div>
  );
}
