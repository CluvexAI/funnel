"use client";

// Social Media > Strategy: Audience, Voice, Trends, Suggestions and Learnings, for the Social Media AI Employee. Browser-only state is read after mount.

import { useCallback, useEffect, useState } from "react";
import type { LearningReport } from "@/lib/social-ai/employee";
import type { AiSettings } from "@/lib/social-ai/store";
import { api } from "./api";
import { useSocial } from "./context";
import { AudienceArea, ERR, Field } from "./strategy-audience";
import { SuggestionsArea, TrendsArea } from "./strategy-trends";
import { VoiceArea } from "./strategy-voice";
import { card, muted } from "./ui";

const AREAS = ["Audience", "Voice", "Trends", "Suggestions", "Learnings"] as const;
type Area = (typeof AREAS)[number];

function EmployeeSettings({ brandId }: { brandId: string }) {
  const [s, setS] = useState<AiSettings | null>(null);
  const [banned, setBanned] = useState("");
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  useEffect(() => { void api.aiSettings(brandId).then((r) => { if (r.ok) { setS(r.data.settings); setBanned(r.data.settings.bannedClaims.join("\n")); } }); }, [brandId]);
  if (!s) return null;
  const save = async (patch: object, ok: string) => {
    setError(""); setNote("");
    const r = await api.saveAiSettings(brandId, patch);
    if (!r.ok) { setError(r.error); return; }
    setS(r.data.settings); setNote(ok);
  };
  return (
    <section style={{ ...card, padding: "0.9rem 1.1rem", display: "grid", gap: 10 }} aria-label="Employee settings">
      <label style={{ display: "flex", gap: 8, alignItems: "center", fontSize: "0.88rem" }}>
        <input type="checkbox" checked={s.weeklyAuto} onChange={(e) => void save({ weeklyAuto: e.target.checked }, e.target.checked ? "Every week the employee will scan, draft and put up to 3 drafts in your Approval queue." : "Weekly suggestions are off.")} />
        <span><b>Suggest posts every week</b> <span style={muted}>(uses credits; drafts wait in the Approval queue, nothing is published)</span></span>
      </label>
      <div style={{ display: "grid", gap: 10, gridTemplateColumns: "repeat(auto-fit,minmax(220px,1fr))" }}>
        <div>
          <Field id="as-banned" name="Claims never to make (one per line)" value={banned} max={2000} rows={3} onChange={setBanned} hint="A draft that contains one of these cannot be sent." />
          <button type="button" className="btn-secondary" style={{ marginTop: 6, padding: "2px 10px", fontSize: "0.76rem" }} onClick={() => void save({ bannedClaims: banned.split("\n").map((x) => x.trim()).filter(Boolean) }, "Saved.")}>Save claims</button>
        </div>
        <div>
          <label htmlFor="as-thr" style={{ fontSize: "0.7rem", textTransform: "uppercase", letterSpacing: "0.06em", color: "var(--text-muted)", fontWeight: 600 }}>Quality bar ({s.threshold})</label>
          <input id="as-thr" type="range" min={40} max={95} value={s.threshold} onChange={(e) => setS({ ...s, threshold: Number(e.target.value) })} onMouseUp={() => void save({ threshold: s.threshold }, "Saved.")} onKeyUp={() => void save({ threshold: s.threshold }, "Saved.")} style={{ width: "100%" }} />
          <div style={{ ...muted, fontSize: "0.74rem" }}>The critic rewrites a draft until it reaches this score (at most 3 times).</div>
        </div>
      </div>
      {note ? <span role="status" style={muted}>{note}</span> : null}
      {error ? <p role="alert" style={ERR}>{error}</p> : null}
    </section>
  );
}

function LearningsArea({ brandId }: { brandId: string }) {
  const [r, setR] = useState<LearningReport | null>(null);
  const [error, setError] = useState("");
  useEffect(() => { void api.learnings(brandId).then((x) => { if (x.ok) setR(x.data); else setError(x.error); }); }, [brandId]);
  if (error) return <p role="alert" style={ERR}>{error}</p>;
  if (!r) return <p style={muted}>Loading…</p>;
  const table = (title: string, rows: LearningReport["byHook"]) => (
    <section style={{ ...card, padding: "0.9rem 1.1rem" }} aria-label={title}>
      <h3 style={{ margin: "0 0 0.5rem", fontSize: "0.92rem" }}>{title}</h3>
      {rows.length === 0 ? <p style={{ ...muted, margin: 0 }}>Not enough data yet. At least 3 posts with results are needed for each group.</p> : rows.map((x) => (
        <div key={x.key} style={{ display: "flex", justifyContent: "space-between", gap: 8, padding: "4px 0", borderTop: "1px solid var(--border)", fontSize: "0.84rem" }}>
          <span>{x.key} <span style={muted}>({x.n} posts)</span></span>
          <span>{x.verdict === "not enough data" ? <span style={muted}>not enough data</span> : <b>{x.mean.toFixed(1)}× your usual · {x.verdict}</b>}</span>
        </div>
      ))}
    </section>
  );
  return (
    <div style={{ display: "grid", gap: "0.9rem" }}>
      <p style={{ ...muted, margin: 0 }}>Results of posts the employee wrote, compared with the median of this brand&apos;s own posts, so a small account is judged fairly. {r.measured} post{r.measured === 1 ? "" : "s"} measured so far.</p>
      {r.notEnough ? <div role="note" style={{ ...card, padding: "0.7rem 1rem" }}><b style={{ fontSize: "0.86rem" }}>Not enough data to learn from yet</b><div style={muted}>Send drafts to approval, publish them, and sync results. Conclusions appear after a few posts.</div></div> : null}
      {table("By hook type", r.byHook)}
      {table("By audience", r.byIcp)}
      {table("By platform", r.byPlatform)}
      <section style={{ ...card, padding: "0.9rem 1.1rem" }} aria-label="Calibration">
        <h3 style={{ margin: "0 0 0.4rem", fontSize: "0.92rem" }}>How good are the predictions?</h3>
        <p style={{ ...muted, margin: 0 }}>{r.calibration === null ? "Not enough posts yet. The predicted engagement potential is only checked against results after 30 measured posts." : `Predicted potential and real results agree with a correlation of ${r.calibration.toFixed(2)} (1 is perfect, 0 is no better than chance).`}</p>
      </section>
      {r.rejectedReasons.length ? <section style={{ ...card, padding: "0.9rem 1.1rem" }} aria-label="Rejected"><h3 style={{ margin: "0 0 0.4rem", fontSize: "0.92rem" }}>Why you rejected drafts</h3><ul style={{ ...muted, margin: 0, paddingLeft: 18 }}>{r.rejectedReasons.map((x) => <li key={x}>{x}</li>)}</ul></section> : null}
    </div>
  );
}

export function Strategy() {
  const { brand } = useSocial();
  const [mounted, setMounted] = useState(false);
  const [area, setArea] = useState<Area>("Audience");
  const [version, setVersion] = useState(0);
  useEffect(() => {
    setMounted(true);
    try { const a = window.localStorage.getItem("cluvex.social.strategy"); if (AREAS.includes(a as Area)) setArea(a as Area); } catch { /* the first area */ }
  }, []);
  const pick = (a: Area) => { setArea(a); try { window.localStorage.setItem("cluvex.social.strategy", a); } catch { /* not remembered */ } };
  const bumped = useCallback(() => setVersion((v) => v + 1), []);

  if (!brand) return <p style={muted}>Add a brand first.</p>;
  return (
    <div style={{ display: "grid", gap: "1rem" }}>
      <div>
        <h2 style={{ margin: 0, fontSize: "1.15rem" }}>Strategy for {brand.name}</h2>
        <p style={{ ...muted, margin: "0.2rem 0 0" }}>Tell the Social Media AI Employee who you serve and how you sound. It finds ideas, writes drafts in your voice and puts them in the Approval queue. It never publishes on its own.</p>
      </div>
      <div role="tablist" aria-label="Strategy" style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        {AREAS.map((a) => <button key={a} type="button" role="tab" aria-selected={mounted && area === a} className={mounted && area === a ? "btn-primary" : "btn-secondary"} onClick={() => pick(a)}>{a}</button>)}
      </div>
      {!mounted ? null : area === "Audience" ? <AudienceArea key={brand.id} brandId={brand.id} />
        : area === "Voice" ? <VoiceArea key={brand.id} brandId={brand.id} />
        : area === "Trends" ? <TrendsArea key={brand.id} brandId={brand.id} onDrafted={bumped} />
        : area === "Suggestions" ? <div style={{ display: "grid", gap: "0.9rem" }}><EmployeeSettings key={brand.id} brandId={brand.id} /><SuggestionsArea brandId={brand.id} version={version} /></div>
        : <LearningsArea key={brand.id} brandId={brand.id} />}
    </div>
  );
}
