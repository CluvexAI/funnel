"use client";

// Social Media app > Statistics: posts and their statuses for a period against the period before it, per platform, from the posts kept in Cluvex.
// Likes, followers, impressions and comments come from the platforms; they show as "Not available" until real connections can report them.

import { useCallback, useEffect, useState } from "react";
import { platformInfo, type SocialPost } from "@/lib/social/shared";
import { api } from "./api";
import { useSocial } from "./context";
import { card, input, muted } from "./ui";

type Stats = Awaited<ReturnType<typeof api.stats>> extends { ok: true; data: infer D } | { ok: false } ? D : never;
const DAY = 86_400_000;
const RANGES = [{ label: "Last 7 days", days: 7 }, { label: "Last 30 days", days: 30 }, { label: "Last 90 days", days: 90 }];

function Delta({ now, before }: { now: number; before: number }) {
  if (now === before) return <span style={muted}>no change</span>;
  const up = now > before;
  const pct = before === 0 ? null : Math.round(((now - before) / before) * 100);
  return <span style={{ fontSize: "0.78rem", fontWeight: 600, color: up ? "#22C55E" : "#EF4444" }}>{up ? "▲" : "▼"} {pct === null ? `${Math.abs(now - before)} more` : `${Math.abs(pct)}%`} <span style={{ ...muted, fontWeight: 400 }}>vs before</span></span>;
}

export function Statistics() {
  const { brand, accounts, postsVersion } = useSocial();
  const [published, setPublished] = useState<SocialPost[]>([]);
  const [entry, setEntry] = useState({ postId: "", likes: "0", comments: "0", impressions: "0" });
  const [fol, setFol] = useState({ accountId: "", followers: "" });
  const [saved, setSaved] = useState("");
  const [syncing, setSyncing] = useState(false);
  const [days, setDays] = useState(30);
  const [account, setAccount] = useState("");
  const [data, setData] = useState<Stats | null>(null);
  const [error, setError] = useState("");
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  const load = useCallback(async () => {
    if (!brand || !mounted) return;
    const to = Date.now();
    const sp = new URLSearchParams({ from: String(to - days * DAY), to: String(to) });
    if (account) sp.set("accounts", account);
    const r = await api.stats(brand.id, sp);
    if (r.ok) { setData(r.data as Stats); setError(""); } else setError(r.error);
  }, [brand, mounted, days, account]);
  useEffect(() => { void load(); }, [load, postsVersion]);
  useEffect(() => {
    if (brand) void api.postsAll(brand.id, new URLSearchParams({ status: "published" })).then((r) => { if (r.ok) setPublished(r.data.items); });
  }, [brand, postsVersion]);

  const refresh = async () => {
    if (!brand) return;
    setSyncing(true); setError("");
    const r = await api.sync(brand.id); // asks the connected platforms for the latest numbers
    setSyncing(false);
    if (!r.ok) setError(r.error); else if (r.data.errors.length) setError(r.data.errors.join(" "));
    await load();
  };

  const saveResult = async () => {
    if (!brand) return;
    setError(""); setSaved("");
    const n = (v: string) => (v.trim() === "" ? 0 : Number(v));
    const r = await api.saveResult(brand.id, { postId: entry.postId, likes: n(entry.likes), comments: n(entry.comments), impressions: n(entry.impressions) });
    if (!r.ok) { setError(r.error); return; }
    setSaved("Results saved."); await load();
  };
  const saveFollowers = async () => {
    if (!brand) return;
    setError(""); setSaved("");
    const r = await api.saveFollowers(brand.id, fol.accountId || accounts[0]?.id || "", Number(fol.followers));
    if (!r.ok) { setError(r.error); return; }
    setSaved("Follower count saved."); setFol({ ...fol, followers: "" }); await load();
  };

  const cur = data?.current, prev = data?.previous;
  const kpis: { label: string; k: "posts" | "published" | "scheduled" | "failed" }[] = [{ label: "Number of posts", k: "posts" }, { label: "Published", k: "published" }, { label: "Scheduled", k: "scheduled" }, { label: "Failed", k: "failed" }];
  const platforms = Object.entries(cur?.byPlatform ?? {}).sort((a, b) => b[1] - a[1]);
  const max = Math.max(1, ...platforms.map(([, n]) => n));

  return (
    <div style={{ display: "grid", gap: "1rem" }}>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        <select aria-label="Period" value={days} onChange={(e) => setDays(Number(e.target.value))} style={{ ...input, width: "auto" }}>
          {RANGES.map((r) => <option key={r.days} value={r.days}>{r.label}</option>)}
        </select>
        <select aria-label="Account" value={account} onChange={(e) => setAccount(e.target.value)} style={{ ...input, width: "auto", maxWidth: 240 }}>
          <option value="">All accounts</option>
          {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
        </select>
        <button type="button" className="btn-secondary" disabled={syncing} onClick={() => void refresh()}>{syncing ? "Syncing…" : "Refresh"}</button>
        <span style={muted}>Compared with the {days} days before. Connected accounts are synced about every 30 minutes; Refresh does it now. Test accounts have nothing to sync.</span>
      </div>
      {error ? <p role="alert" style={{ color: "#EF4444", margin: 0 }}>{error}</p> : null}

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))", gap: 10 }}>
        {kpis.map(({ label, k }) => (
          <div key={k} style={{ ...card, padding: "0.9rem 1rem" }}>
            <div style={muted}>{label}</div>
            <div style={{ fontSize: "1.8rem", fontWeight: 700, lineHeight: 1.2 }}>{cur ? cur[k] : "…"}</div>
            {cur && prev ? <Delta now={cur[k]} before={prev[k]} /> : null}
          </div>
        ))}
        {([["Total likes", "likes"], ["Total followers", "followers"], ["Total impressions", "impressions"], ["Total comments", "comments"], ["People who engaged", "engagement"]] as const).filter(([, k]) => k !== "engagement" || (data?.results.current.engagement ?? 0) > 0).map(([l, k]) => {
          const now = data?.results.current[k] ?? null;
          const before = data?.results.previous[k] ?? null;
          const has = now !== null && (k === "followers" || (data?.results.current.posts ?? 0) > 0);
          return (
            <div key={l} style={{ ...card, padding: "0.9rem 1rem", opacity: has ? 1 : 0.7 }}>
              <div style={muted}>{l}</div>
              {has ? (
                <>
                  <div style={{ fontSize: "1.8rem", fontWeight: 700, lineHeight: 1.2 }}>{now}</div>
                  {before !== null && k !== "followers" ? <Delta now={now} before={before} /> : null}
                  <div style={{ ...muted, fontSize: "0.72rem" }}>{k === "engagement" ? "reported by the platform" : "from the platform or entered by hand"}</div>
                </>
              ) : (
                <>
                  <div style={{ fontSize: "1.3rem", fontWeight: 700, lineHeight: 1.6 }}>Not available</div>
                  <span style={{ ...muted, fontSize: "0.74rem" }}>Enter results below, or connect a real account</span>
                </>
              )}
            </div>
          );
        })}
      </div>

      <div style={{ ...card, padding: "1rem 1.1rem" }}>
        <h2 style={{ margin: "0 0 10px", fontSize: "1rem" }}>Posts per platform</h2>
        {platforms.length === 0 ? <p style={muted}>No posts in this period.</p> : (
          <div style={{ display: "grid", gap: 8 }}>
            {platforms.map(([p, n]) => (
              <div key={p} style={{ display: "grid", gridTemplateColumns: "150px 1fr 40px", gap: 10, alignItems: "center" }}>
                <span style={{ fontSize: "0.86rem" }}>{platformInfo(p)?.label ?? p}</span>
                <div style={{ background: "var(--bg-hover, rgba(127,127,127,.15))", borderRadius: 999, height: 10 }}><div style={{ width: `${(n / max) * 100}%`, height: 10, borderRadius: 999, background: platformInfo(p)?.color ?? "var(--accent)" }} /></div>
                <b style={{ textAlign: "right" }}>{n}</b>
              </div>
            ))}
          </div>
        )}
      </div>
      <section style={{ ...card, padding: "1rem 1.1rem", display: "grid", gap: 10 }}>
        <h2 style={{ margin: 0, fontSize: "1rem" }}>Enter results by hand</h2>
        <p style={{ ...muted, margin: 0 }}>Real connections will fill these numbers in by themselves. Until then, copy them from the platform for your published posts.</p>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 8 }}>
          <select aria-label="Published post" value={entry.postId} onChange={(e) => setEntry({ ...entry, postId: e.target.value })} style={{ ...input, gridColumn: "span 2" }}>
            <option value="">Choose a published post…</option>
            {published.map((p) => <option key={p.id} value={p.id}>{(p.caption || "(media only)").slice(0, 60)}</option>)}
          </select>
          {(["likes", "comments", "impressions"] as const).map((k) => <input key={k} aria-label={k} type="number" min={0} value={entry[k]} onChange={(e) => setEntry({ ...entry, [k]: e.target.value })} placeholder={k} style={input} />)}
        </div>
        <div><button type="button" className="btn-secondary" disabled={!entry.postId} onClick={() => void saveResult()}>Save results</button></div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          <select aria-label="Account for followers" value={fol.accountId || accounts[0]?.id || ""} onChange={(e) => setFol({ ...fol, accountId: e.target.value })} style={{ ...input, width: "auto", maxWidth: 240 }}>{accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select>
          <input aria-label="Followers today" type="number" min={0} value={fol.followers} onChange={(e) => setFol({ ...fol, followers: e.target.value })} placeholder="Followers today" style={{ ...input, width: 160 }} />
          <button type="button" className="btn-secondary" disabled={!fol.followers || !accounts.length} onClick={() => void saveFollowers()}>Save follower count</button>
        </div>
        {saved ? <span style={{ ...muted, color: "#22C55E" }} aria-live="polite">{saved}</span> : null}
      </section>
      <p style={{ ...muted, fontSize: "0.76rem", margin: 0 }}>{data?.note}</p>
    </div>
  );
}
