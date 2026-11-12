"use client";

// The measured parts of an audit, for the reseller: Google Business Profile reviews, keyword rankings in Google Maps, social
// profiles, and visitors. Visitors and viral posts cannot be measured from outside, so the reseller adds what the owner shares.

import { useState } from "react";
import { Modal, toast } from "@/components/pipeline/ui";
import { reviewHealth } from "@/lib/ai-audit/local";
import { strengthLabel } from "@/lib/ai-audit/dataforseo";
import type { Audit } from "@/lib/ai-audit/store";
import { visitorTrend } from "@/lib/ai-audit/plan";

const n = (v: number | null | undefined) => (v == null ? "—" : v.toLocaleString("en-IN"));
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const note = { fontSize: "0.8rem", color: "var(--text-secondary)", margin: "0.5rem 0 0", lineHeight: 1.5 } as const;
const h = { fontSize: "0.9rem", fontWeight: 700, margin: "0 0 0.6rem" } as const;

function FiguresModal({ audit, onClose, onSaved }: { audit: Audit; onClose: () => void; onSaved: () => void }) {
  const m = audit.signals?.manual ?? {};
  const [f, setF] = useState({
    monthlyVisitors: m.monthlyVisitors != null ? String(m.monthlyVisitors) : "", instagramFollowers: m.instagramFollowers != null ? String(m.instagramFollowers) : "",
    facebookFollowers: m.facebookFollowers != null ? String(m.facebookFollowers) : "", viralPostUrl: m.viralPostUrl ?? "", visitorHistory: (m.visitorHistory ?? []).map((v) => `${v.month}: ${v.visitors}`).join("\n"), viralPostReach: m.viralPostReach != null ? String(m.viralPostReach) : "", notes: m.notes ?? "",
  });
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });
  const save = async () => {
    setBusy(true);
    const r = await fetch(`/api/ai-audit/${audit.id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "figures", figures: f }) }).then((x) => x.json()).catch(() => null);
    setBusy(false);
    if (!r?.ok) return toast(String(r?.error ?? "Could not save."), "error");
    toast("Figures saved. They now appear in the report.", "success");
    onSaved();
    onClose();
  };
  const lab = { display: "block", fontSize: "0.75rem", fontWeight: 600, color: "var(--text-secondary)", margin: "0.7rem 0 0.3rem" } as const;
  return (
    <Modal title="Owner's figures" subtitle="Numbers the business owner shared (from Google Analytics, Facebook or Instagram Insights). Leave blank what you don't have." onClose={onClose} width={520}
      footer={<><button className="btn-secondary" onClick={onClose}>Cancel</button><button className="btn-primary" disabled={busy} onClick={() => void save()}>{busy ? "Saving…" : "Save"}</button></>}>
      <label style={lab} htmlFor="mf-v">Website / app visitors per month</label>
      <input id="mf-v" className="input" inputMode="numeric" value={f.monthlyVisitors} onChange={set("monthlyVisitors")} />
      <label style={lab} htmlFor="mf-h">Visitors month by month (one per line, oldest first)</label>
      <textarea id="mf-h" className="input" rows={4} placeholder={"Aug 2026: 1200\nSep 2026: 1500"} value={f.visitorHistory} onChange={set("visitorHistory")} />
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.75rem" }}>
        <div><label style={lab} htmlFor="mf-i">Instagram followers</label><input id="mf-i" className="input" inputMode="numeric" value={f.instagramFollowers} onChange={set("instagramFollowers")} /></div>
        <div><label style={lab} htmlFor="mf-f">Facebook followers</label><input id="mf-f" className="input" inputMode="numeric" value={f.facebookFollowers} onChange={set("facebookFollowers")} /></div>
      </div>
      <label style={lab} htmlFor="mf-u">Most viral post: link</label>
      <input id="mf-u" className="input" placeholder="https://" value={f.viralPostUrl} onChange={set("viralPostUrl")} />
      <label style={lab} htmlFor="mf-r">Most viral post: people reached</label>
      <input id="mf-r" className="input" inputMode="numeric" value={f.viralPostReach} onChange={set("viralPostReach")} />
      <label style={lab} htmlFor="mf-n">Notes (who visits, when, from where)</label>
      <textarea id="mf-n" className="input" rows={3} maxLength={400} value={f.notes} onChange={set("notes")} />
    </Modal>
  );
}

export function SignalSections({ audit, onSaved }: { audit: Audit; onSaved: () => void }) {
  const [editing, setEditing] = useState(false);
  const sg = audit.signals ?? {};
  const notes = audit.sectionNotes;
  const g = sg.gbp?.found ? sg.gbp : null;
  const health = reviewHealth(g?.histogram ?? null);
  const ranks = sg.ranks ?? [];
  const social = sg.social ?? [];
  const man = sg.manual;
  const seo = sg.seo;
  const max = g?.histogram ? Math.max(1, ...Object.values(g.histogram)) : 1;

  return (
    <>
      <div className="card" style={{ marginBottom: "0.9rem" }}>
        <h3 style={h}>Google Business Profile reviews</h3>
        <div style={{ display: "flex", gap: "1.5rem", flexWrap: "wrap", alignItems: "flex-start" }}>
          <div><div style={{ fontSize: "1.8rem", fontWeight: 800 }}>{n(g?.reviews ?? audit.business.reviews)}</div><div style={{ fontSize: "0.7rem", color: "var(--text-muted)" }}>reviews{(g?.rating ?? audit.business.rating) != null ? ` · ★ ${g?.rating ?? audit.business.rating}` : ""}</div></div>
          {g?.histogram ? (
            <div style={{ flex: 1, minWidth: 200, display: "grid", gap: 3 }}>
              {["5", "4", "3", "2", "1"].map((k) => (
                <div key={k} style={{ display: "grid", gridTemplateColumns: "26px 1fr 40px", gap: "0.4rem", alignItems: "center", fontSize: "0.7rem" }}>
                  <span>{k} ★</span><div style={{ background: "var(--bg-hover)", borderRadius: 99, height: 6 }}><div style={{ width: `${((g.histogram![k] ?? 0) / max) * 100}%`, height: 6, borderRadius: 99, background: Number(k) >= 4 ? "var(--green-400)" : Number(k) === 3 ? "var(--yellow-400)" : "var(--red-400)" }} /></div><span style={{ textAlign: "right" }}>{n(g.histogram![k])}</span>
                </div>
              ))}
            </div>
          ) : null}
        </div>
        {health ? <p style={note}><b>{health.positive}%</b> of reviews are 4-5 stars, <b>{health.negative}%</b> are 1-2 stars.</p> : null}
        {notes?.reviews ? <p style={note}>{notes.reviews}</p> : null}
      </div>

      <div className="card" style={{ marginBottom: "0.9rem" }}>
        <h3 style={h}>Keyword rankings in Google Maps</h3>
        {ranks.length === 0 ? <p style={note}>{notes?.rankings ?? "Rankings could not be measured (needs the business's category and city, and the Maps scraper running)."}</p> : (
          <>
            <div style={{ display: "grid", gap: "0.35rem" }}>
              {ranks.map((r) => (
                <div key={r.keyword} style={{ display: "flex", justifyContent: "space-between", gap: "0.75rem", fontSize: "0.8rem", borderBottom: "1px solid var(--border)", paddingBottom: "0.3rem" }}>
                  <span>&ldquo;{r.keyword}&rdquo;</span>
                  <b style={{ color: r.position ? (r.position <= 3 ? "var(--green-400)" : r.position <= 10 ? "var(--yellow-400)" : "var(--red-400)") : "var(--red-400)" }}>{r.position ? `#${r.position}` : `not in top ${r.total}`}</b>
                </div>
              ))}
            </div>
            <p style={note}>{notes?.rankings}</p>
          </>
        )}
      </div>

      {audit.business.website ? (
        <div className="card" style={{ marginBottom: "0.9rem" }}>
          <h3 style={h}>Website in Google</h3>
          {seo && (seo.totalKeywords != null || seo.domainStrength != null || seo.backlinks != null) ? (
            <>
              <div style={{ display: "flex", gap: "1.5rem", flexWrap: "wrap" }}>
                <div><div style={{ fontSize: "1.6rem", fontWeight: 800 }}>{seo.domainStrength != null ? `${seo.domainStrength}/100` : "—"}</div><div style={{ fontSize: "0.7rem", color: "var(--text-muted)" }}>Domain strength{seo.domainStrength != null ? ` · ${strengthLabel(seo.domainStrength)}` : ""}</div></div>
                <div><div style={{ fontSize: "1.6rem", fontWeight: 800 }}>{n(seo.totalKeywords)}</div><div style={{ fontSize: "0.7rem", color: "var(--text-muted)" }}>keywords ranked{seo.inTop10 != null ? ` · ${n(seo.inTop10)} on page one` : ""}</div></div>
                <div><div style={{ fontSize: "1.6rem", fontWeight: 800 }}>{n(seo.backlinks)}</div><div style={{ fontSize: "0.7rem", color: "var(--text-muted)" }}>backlinks{seo.referringDomains != null ? ` · ${n(seo.referringDomains)} sites` : ""}</div></div>
                {seo.estimatedTraffic != null ? <div><div style={{ fontSize: "1.6rem", fontWeight: 800 }}>{n(seo.estimatedTraffic)}</div><div style={{ fontSize: "0.7rem", color: "var(--text-muted)" }}>est. Google visits a month</div></div> : null}
              </div>
              {seo.top.length ? (
                <div style={{ display: "grid", gap: "0.3rem", marginTop: "0.8rem" }}>
                  {seo.top.map((k) => (
                    <div key={k.keyword} style={{ display: "grid", gridTemplateColumns: "1fr 70px 80px", gap: "0.5rem", fontSize: "0.78rem", borderBottom: "1px solid var(--border)", paddingBottom: "0.25rem" }}>
                      <span>&ldquo;{k.keyword}&rdquo;</span><b style={{ color: k.position <= 3 ? "var(--green-400)" : k.position <= 10 ? "var(--yellow-400)" : "var(--red-400)" }}>#{k.position}</b><span style={{ color: "var(--text-muted)", textAlign: "right" }}>{k.volume != null ? `${n(k.volume)}/mo` : ""}</span>
                    </div>
                  ))}
                </div>
              ) : null}
              {notes?.seo ? <p style={note}>{notes.seo}</p> : null}
              <p style={{ ...note, fontSize: "0.68rem", color: "var(--text-muted)" }}>Data from DataForSEO (Google India). &ldquo;Domain strength&rdquo; is DataForSEO&apos;s own 0-100 score, not Moz Domain Authority.</p>
            </>
          ) : null}
          {seo?.problems.length ? <p style={{ ...note, color: "var(--yellow-400)" }}>Some website data could not be fetched: {seo.problems.join(" · ")}</p> : null}
          {!seo ? <p style={note}>Website search data isn&apos;t available for this audit (the website is a social or directory page, or DataForSEO isn&apos;t set up).</p> : null}
        </div>
      ) : null}

      <div className="card" style={{ marginBottom: "0.9rem" }}>
        <h3 style={h}>Social profiles</h3>
        {social.length ? (
          <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
            {social.map((x) => <a key={x.network} className="badge badge-accent" href={x.url} target="_blank" rel="noopener noreferrer" style={{ textDecoration: "none" }}>{cap(x.network)}{x.name ? ` · ${x.name}` : ""}{x.followers != null ? ` · ${n(x.followers)} followers` : x.readable === false ? " · details not public" : ""}{x.posts != null ? ` · ${n(x.posts)} posts` : ""}</a>)}
          </div>
        ) : null}
        {man?.instagramFollowers || man?.facebookFollowers ? <p style={note}>Owner reports: {man.instagramFollowers ? `${n(man.instagramFollowers)} Instagram` : ""}{man.instagramFollowers && man.facebookFollowers ? " · " : ""}{man.facebookFollowers ? `${n(man.facebookFollowers)} Facebook` : ""} followers.</p> : null}
        <p style={note}>{notes?.social}</p>
      </div>

      <div className="card" style={{ marginBottom: "0.9rem" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem", marginBottom: "0.6rem" }}>
          <h3 style={{ ...h, margin: 0 }}>Visitors and viral posts</h3>
          <button className="btn-secondary no-print" style={{ fontSize: "0.72rem" }} onClick={() => setEditing(true)}>{man ? "Edit owner's figures" : "Add owner's figures"}</button>
        </div>
        {man?.visitorHistory?.length ? (
          <div style={{ display: "flex", gap: 6, alignItems: "flex-end", overflowX: "auto", margin: "0.5rem 0" }} role="img" aria-label={`Visitors by month: ${man.visitorHistory.map((v) => `${v.month} ${v.visitors}`).join(", ")}`}>
            {man.visitorHistory.map((v) => { const mx = Math.max(1, ...man.visitorHistory!.map((x) => x.visitors)); return (
              <div key={v.month} style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 2, fontSize: "0.65rem", minWidth: 42 }}><b>{n(v.visitors)}</b><div style={{ width: 22, height: Math.max(4, (v.visitors / mx) * 60), background: "var(--accent)", borderRadius: 3 }} /><span style={{ color: "var(--text-muted)" }}>{v.month}</span></div>
            ); })}
            {visitorTrend(man.visitorHistory) != null ? <span style={{ fontSize: "0.75rem", color: "var(--text-secondary)", marginLeft: 8 }}>{visitorTrend(man.visitorHistory)! >= 0 ? "▲" : "▼"} {Math.abs(visitorTrend(man.visitorHistory)!)}%</span> : null}
          </div>
        ) : null}
        {man?.monthlyVisitors ? <div style={{ fontSize: "1.5rem", fontWeight: 800 }}>{n(man.monthlyVisitors)} <span style={{ fontSize: "0.72rem", fontWeight: 400, color: "var(--text-muted)" }}>visitors a month (reported by the owner)</span></div> : null}
        {man?.viralPostUrl || man?.viralPostReach ? <p style={note}>Most viral post{man.viralPostReach ? ` reached ${n(man.viralPostReach)} people` : ""}{man.viralPostUrl ? <> · <a href={man.viralPostUrl} target="_blank" rel="noopener noreferrer" style={{ color: "var(--accent-light)" }}>view post</a></> : null}.</p> : null}
        <p style={note}>{notes?.visitors}</p>
      </div>
      {editing ? <FiguresModal audit={audit} onClose={() => setEditing(false)} onSaved={onSaved} /> : null}
    </>
  );
}
