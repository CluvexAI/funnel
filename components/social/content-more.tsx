"use client";

// Social Media app > Content: Review-to-post, RSS-to-post and Category queue. New items from feeds and reviews always wait for approval; nothing is published by itself.

import { useCallback, useEffect, useState } from "react";
import { DEFAULT_REVIEW_TEMPLATE, type RssFeed, type ReviewRule, type SocialCategory, type SocialReview } from "@/lib/social/more";
import { api } from "./api";
import { useSocial } from "./context";
import { PlatformDot, card, input, label, muted } from "./ui";

const small: React.CSSProperties = { padding: "2px 9px", fontSize: "0.74rem" };
const fmt = (t: number | null) => (t === null ? "never" : new Date(t).toLocaleString(undefined, { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }));
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function Accounts({ ids, setIds }: { ids: string[]; setIds: (v: string[]) => void }) {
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

// ─── RSS ────────────────────────────────────────────────────────────────────

export function RssTab() {
  const { brand, postsVersion } = useSocial();
  const [feeds, setFeeds] = useState<RssFeed[]>([]);
  const [url, setUrl] = useState("");
  const [frequency, setFrequency] = useState("daily");
  const [ids, setIds] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState("");
  const load = useCallback(async () => { if (brand) { const r = await api.feeds(brand.id); if (r.ok) setFeeds(r.data.feeds); } }, [brand]);
  useEffect(() => { void load(); }, [load, postsVersion]);

  const add = async () => {
    if (!brand) return;
    setError("");
    const r = await api.createFeed(brand.id, { url, accountIds: ids, frequency });
    if (!r.ok) { setError(r.error); return; }
    setUrl(""); await load();
  };
  const check = async (id: string) => {
    if (!brand) return;
    setBusy(id); setNote(""); setError("");
    const r = await api.checkFeed(brand.id, id);
    setBusy("");
    if (!r.ok) setError(r.error); else setNote(r.data.result.created ? `${r.data.result.created} new post${r.data.result.created === 1 ? "" : "s"} waiting for approval.` : "Checked. Nothing new.");
    await load();
  };

  return (
    <div style={{ display: "grid", gap: 14 }}>
      <p style={{ ...muted, margin: 0 }}>Turn a blog or news feed into posts. New items become posts <b>waiting for approval</b>, at most five per check. The first check only remembers what is already in the feed.</p>
      <div style={{ ...card, padding: "0.9rem 1rem", display: "grid", gap: 10 }}>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 10 }}>
          <div><label htmlFor="rss-url" style={label}>Feed address</label><input id="rss-url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://example.com/feed.xml" style={input} /></div>
          <div><label htmlFor="rss-freq" style={label}>Check</label><select id="rss-freq" value={frequency} onChange={(e) => setFrequency(e.target.value)} style={input}><option value="hourly">Every hour</option><option value="daily">Every day</option></select></div>
        </div>
        <div><span style={label}>Post to</span><Accounts ids={ids} setIds={setIds} /></div>
        {error ? <p role="alert" style={{ color: "#EF4444", margin: 0, fontSize: "0.86rem" }}>{error}</p> : null}
        <div><button type="button" className="btn-primary" onClick={() => void add()}>Add feed</button></div>
      </div>
      {note ? <p style={{ ...muted, color: "#22C55E", margin: 0 }} aria-live="polite">{note}</p> : null}
      <div style={{ ...card, overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 640 }}>
          <thead><tr style={{ textAlign: "left", ...muted }}>{["Feed", "Check", "Last checked", "Posts made", "Status", ""].map((h) => <th key={h} style={{ padding: "8px 10px", fontWeight: 600, borderBottom: "1px solid var(--border)" }}>{h}</th>)}</tr></thead>
          <tbody>
            {feeds.length === 0 ? <tr><td colSpan={6} style={{ padding: 22, textAlign: "center", ...muted }}>No feeds yet.</td></tr> : null}
            {feeds.map((f) => (
              <tr key={f.id} style={{ borderBottom: "1px solid var(--border)" }}>
                <td style={{ padding: "8px 10px", maxWidth: 260, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{f.url}{f.lastError ? <div style={{ color: "#EF4444", fontSize: "0.74rem", whiteSpace: "normal" }}>{f.lastError}</div> : null}</td>
                <td style={{ padding: "8px 10px", textTransform: "capitalize" }}>{f.frequency}</td>
                <td style={{ padding: "8px 10px", fontSize: "0.82rem" }}>{fmt(f.lastCheckedAt)}</td>
                <td style={{ padding: "8px 10px" }}>{f.created}</td>
                <td style={{ padding: "8px 10px", fontSize: "0.82rem", color: f.status === "active" ? "#22C55E" : "#EAB308" }}>{f.status === "active" ? "Active" : "Paused"}</td>
                <td style={{ padding: "8px 10px", textAlign: "right", whiteSpace: "nowrap" }}>
                  <button type="button" className="btn-secondary" style={small} disabled={busy === f.id} onClick={() => void check(f.id)}>{busy === f.id ? "Checking…" : "Check now"}</button>{" "}
                  <button type="button" className="btn-secondary" style={small} onClick={() => brand && void api.setFeed(brand.id, f.id, f.status === "active" ? "paused" : "active").then(load)}>{f.status === "active" ? "Pause" : "Resume"}</button>{" "}
                  <button type="button" className="btn-secondary" style={{ ...small, color: "#EF4444" }} onClick={() => brand && void api.deleteFeed(brand.id, f.id).then(load)}>Delete</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ─── Review-to-post ─────────────────────────────────────────────────────────

export function ReviewTab() {
  const { brand, postsVersion } = useSocial();
  const [rules, setRules] = useState<ReviewRule[]>([]);
  const [reviews, setReviews] = useState<SocialReview[]>([]);
  const [ids, setIds] = useState<string[]>([]);
  const [min, setMin] = useState(4);
  const [template, setTemplate] = useState(DEFAULT_REVIEW_TEMPLATE);
  const [sample, setSample] = useState({ author: "", rating: 5, text: "" });
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    if (!brand) return;
    const [a, b] = await Promise.all([api.reviewRules(brand.id), api.reviews(brand.id)]);
    if (a.ok) setRules(a.data.rules);
    if (b.ok) setReviews(b.data.reviews);
  }, [brand]);
  useEffect(() => { void load(); }, [load, postsVersion]);

  const addRule = async () => {
    if (!brand) return;
    setError("");
    const r = await api.createReviewRule(brand.id, { accountIds: ids, minRating: min, template });
    if (!r.ok) { setError(r.error); return; }
    await load();
  };
  const addReview = async () => {
    if (!brand) return;
    setError("");
    const r = await api.addReview(brand.id, sample);
    if (!r.ok) { setError(r.error); return; }
    setSample({ author: "", rating: 5, text: "" }); await load();
  };

  return (
    <div style={{ display: "grid", gap: 14 }}>
      <p style={{ ...muted, margin: 0 }}>Turn good customer reviews into posts. A review at or above the minimum rating becomes a post <b>waiting for approval</b>, once. Only post reviews you are allowed to quote.</p>
      <div style={{ ...card, padding: "0.9rem 1rem", display: "grid", gap: 10 }}>
        <div><span style={label}>Post to</span><Accounts ids={ids} setIds={setIds} /></div>
        <div style={{ maxWidth: 220 }}><label htmlFor="rv-min" style={label}>Minimum rating</label><select id="rv-min" value={min} onChange={(e) => setMin(Number(e.target.value))} style={input}>{[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{n} star{n === 1 ? "" : "s"} and above</option>)}</select></div>
        <div><label htmlFor="rv-tpl" style={label}>Post text ({"{rating}"}, {"{author}"} and {"{text}"} are filled in)</label><textarea id="rv-tpl" rows={4} value={template} onChange={(e) => setTemplate(e.target.value)} style={{ ...input, resize: "vertical" }} /></div>
        {error ? <p role="alert" style={{ color: "#EF4444", margin: 0, fontSize: "0.86rem" }}>{error}</p> : null}
        <div><button type="button" className="btn-primary" onClick={() => void addRule()}>Create rule</button></div>
      </div>

      <div style={{ ...card, overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 480 }}>
          <thead><tr style={{ textAlign: "left", ...muted }}>{["Minimum rating", "Accounts", "Status", ""].map((h) => <th key={h} style={{ padding: "8px 10px", fontWeight: 600, borderBottom: "1px solid var(--border)" }}>{h}</th>)}</tr></thead>
          <tbody>
            {rules.length === 0 ? <tr><td colSpan={4} style={{ padding: 22, textAlign: "center", ...muted }}>No rules yet.</td></tr> : null}
            {rules.map((r) => (
              <tr key={r.id} style={{ borderBottom: "1px solid var(--border)" }}>
                <td style={{ padding: "8px 10px" }}>{"★".repeat(r.minRating)} and above</td>
                <td style={{ padding: "8px 10px" }}>{r.accountIds.length}</td>
                <td style={{ padding: "8px 10px", fontSize: "0.82rem", color: r.status === "active" ? "#22C55E" : "#EAB308" }}>{r.status === "active" ? "Active" : "Paused"}</td>
                <td style={{ padding: "8px 10px", textAlign: "right", whiteSpace: "nowrap" }}>
                  <button type="button" className="btn-secondary" style={small} onClick={() => brand && void api.setReviewRule(brand.id, r.id, r.status === "active" ? "paused" : "active").then(load)}>{r.status === "active" ? "Pause" : "Resume"}</button>{" "}
                  <button type="button" className="btn-secondary" style={{ ...small, color: "#EF4444" }} onClick={() => brand && void api.deleteReviewRule(brand.id, r.id).then(load)}>Delete</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div style={{ ...card, padding: "0.9rem 1rem", display: "grid", gap: 8 }}>
        <h3 style={{ margin: 0, fontSize: "0.98rem" }}>Reviews</h3>
        <p style={{ ...muted, margin: 0 }}>Reviews from your Google Business Profile and Facebook page will arrive here once real connections are available. Until then, add a sample review to try your rules.</p>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: 8 }}>
          <input aria-label="Reviewer name" value={sample.author} onChange={(e) => setSample({ ...sample, author: e.target.value })} placeholder="Reviewer name" style={input} />
          <select aria-label="Rating" value={sample.rating} onChange={(e) => setSample({ ...sample, rating: Number(e.target.value) })} style={input}>{[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{n} star{n === 1 ? "" : "s"}</option>)}</select>
        </div>
        <textarea aria-label="Review text" rows={2} value={sample.text} onChange={(e) => setSample({ ...sample, text: e.target.value })} placeholder="Review text" style={{ ...input, resize: "vertical" }} />
        <div><button type="button" className="btn-secondary" onClick={() => void addReview()}>Add sample review</button></div>
        {reviews.map((r) => (
          <div key={r.id} style={{ border: "1px solid var(--border)", borderRadius: 10, padding: "6px 10px", fontSize: "0.84rem" }}>
            <b>{"★".repeat(r.rating)}</b> {r.author} <span style={{ ...muted, fontSize: "0.72rem" }}>· sample · {r.used ? "made into a post" : "not used"}</span>
            <div style={{ whiteSpace: "pre-wrap" }}>{r.text}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

// ─── Category queue ─────────────────────────────────────────────────────────

export function CategoryTab() {
  const { brand } = useSocial();
  const [cats, setCats] = useState<SocialCategory[]>([]);
  const [name, setName] = useState("");
  const [recycle, setRecycle] = useState(false);
  const [slots, setSlots] = useState<{ day: number; time: string }[]>([]);
  const [day, setDay] = useState(1);
  const [time, setTime] = useState("09:00");
  const [error, setError] = useState("");
  const load = useCallback(async () => { if (brand) { const r = await api.categories(brand.id); if (r.ok) setCats(r.data.categories); } }, [brand]);
  useEffect(() => { void load(); }, [load]);

  const create = async () => {
    if (!brand) return;
    setError("");
    const r = await api.createCategory(brand.id, { name, slots, recycle });
    if (!r.ok) { setError(r.error); return; }
    setName(""); setSlots([]); setRecycle(false); await load();
  };

  return (
    <div style={{ display: "grid", gap: 14 }}>
      <p style={{ ...muted, margin: 0 }}>A category is a queue with fixed weekly time slots (in UTC). Choose it in <b>New Post</b> and the post takes the next free slot. An <b>evergreen</b> category queues each published post again.</p>
      <div style={{ ...card, padding: "0.9rem 1rem", display: "grid", gap: 10 }}>
        <div style={{ maxWidth: 360 }}><label htmlFor="cat-name" style={label}>Category name</label><input id="cat-name" value={name} maxLength={100} onChange={(e) => setName(e.target.value)} placeholder="For example: Weekly tips" style={input} /></div>
        <div>
          <span style={label}>Time slots (UTC)</span>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
            <select aria-label="Weekday" value={day} onChange={(e) => setDay(Number(e.target.value))} style={{ ...input, width: "auto" }}>{DAYS.map((d, i) => <option key={d} value={i}>{d}</option>)}</select>
            <input aria-label="Time" type="time" value={time} onChange={(e) => setTime(e.target.value)} style={{ ...input, width: "auto" }} />
            <button type="button" className="btn-secondary" onClick={() => setSlots((s) => (s.some((x) => x.day === day && x.time === time) ? s : [...s, { day, time }]))}>Add slot</button>
          </div>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 8 }}>
            {slots.map((s) => <button key={`${s.day}${s.time}`} type="button" className="btn-secondary" style={small} onClick={() => setSlots(slots.filter((x) => x !== s))} title="Remove">{DAYS[s.day]} {s.time} ✕</button>)}
          </div>
        </div>
        <label style={{ display: "flex", gap: 8, alignItems: "center", fontSize: "0.86rem" }}><input type="checkbox" checked={recycle} onChange={(e) => setRecycle(e.target.checked)} />Evergreen: queue published posts again</label>
        {error ? <p role="alert" style={{ color: "#EF4444", margin: 0, fontSize: "0.86rem" }}>{error}</p> : null}
        <div><button type="button" className="btn-primary" onClick={() => void create()}>Create category</button></div>
      </div>
      <div style={{ display: "grid", gap: 8 }}>
        {cats.length === 0 ? <p style={muted}>No categories yet.</p> : null}
        {cats.map((c) => (
          <div key={c.id} style={{ ...card, padding: "0.7rem 1rem", display: "flex", justifyContent: "space-between", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
            <div>
              <b style={{ fontSize: "0.9rem" }}>{c.name}</b> {c.recycle ? <span style={{ ...muted, fontSize: "0.72rem" }}>· evergreen</span> : null}
              <div style={muted}>{c.slots.map((s) => `${DAYS[s.day]} ${s.time}`).join(" · ")}</div>
            </div>
            <button type="button" className="btn-secondary" style={{ ...small, color: "#EF4444" }} onClick={() => brand && void api.deleteCategory(brand.id, c.id).then(load)}>Delete</button>
          </div>
        ))}
      </div>
    </div>
  );
}
