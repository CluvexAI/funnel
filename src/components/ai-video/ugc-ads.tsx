"use client";

// AI Video Creation > UGC Ads: a short vertical ad where a creator (one of your Characters) talks to the camera, with product shots, captions and an end card.
// Steps: the product, the creator, the style, the script (Claude writes three; you edit; a review checks it), then the cost and "Make UGC ad". The server checks
// everything again. The finished ad is watched and downloaded in the Long video tab.

import { useMemo, useState } from "react";
import { ImageUpload } from "./image-upload";
import { scriptShape, talkSeconds } from "@/lib/ai-video/ugc/plan";
import { getTemplate } from "@/lib/ai-video/ugc/templates";
import { wordCount } from "@/lib/ai-video/characters/prompts";

export interface UgcConfig {
  templates: { key: string; label: string; feel: string; needsProduct: boolean }[];
  lengths: number[]; captions: string[]; voices: { id: string; label: string }[]; maxPhotos: number;
  prices: { sheet: number; image: number; clip: number; voiced: number };
}
interface Script { hook: string; lines: string[]; cta: string }
interface Review { score: number; issues: { severity: "fix" | "tip"; line: string; problem: string }[] }
interface Estimate { seconds: number; credits: number; balance: number | null; enough: boolean; scenes: { kind: string; role: string; seconds: number; line?: string }[] }

const card: React.CSSProperties = { background: "var(--bg-panel)", border: "1px solid var(--border)", borderRadius: 16, padding: "1rem 1.1rem", display: "grid", gap: 10 };
const muted: React.CSSProperties = { color: "var(--text-muted)", fontSize: "0.82rem", lineHeight: 1.5 };
const field: React.CSSProperties = { width: "100%", background: "var(--bg-hover, rgba(127,127,127,.12))", color: "inherit", border: "1px solid var(--border)", borderRadius: 10, padding: "0.55rem 0.7rem", font: "inherit" };

async function call<T>(url: string, body: object): Promise<{ ok: boolean; data: T & { error?: string } }> {
  const res = await fetch(url, { method: "POST", cache: "no-store", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  return { ok: res.ok, data };
}

export function UgcPanel({ config, characters, credits, onMade }: { config: UgcConfig; characters: { id: string; name: string; ready: boolean }[]; credits: number | null; onMade: () => void }) {
  const ready = characters.filter((c) => c.ready);
  const [product, setProduct] = useState("");
  const [offer, setOffer] = useState("");
  const [benefits, setBenefits] = useState(["", "", ""]);
  const [price, setPrice] = useState("");
  const [audience, setAudience] = useState("");
  const [cta, setCta] = useState("");
  const [brandColor, setBrandColor] = useState("#111827");
  const [photos, setPhotos] = useState<File[]>([]);
  const [refs, setRefs] = useState<{ key: string; ref: string }[]>([]);
  const [characterId, setCharacterId] = useState(ready[0]?.id ?? "");
  const [template, setTemplate] = useState(config.templates[0]?.key ?? "testimonial");
  const [seconds, setSeconds] = useState(30);
  const [captions, setCaptions] = useState(config.captions[0] ?? "bold");
  const [voice, setVoice] = useState("");
  const [aiTag, setAiTag] = useState(true);
  const [variants, setVariants] = useState<{ script: Script; review: Review }[]>([]);
  const [script, setScript] = useState<Script | null>(null);
  const [review, setReview] = useState<Review | null>(null);
  const [estimate, setEstimate] = useState<Estimate | null>(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [note, setNote] = useState("");

  const tpl = useMemo(() => getTemplate(template), [template]);
  const shape = useMemo(() => (tpl ? scriptShape(tpl, seconds) : null), [tpl, seconds]);
  const brief = { product, offer, benefits: benefits.filter((b) => b.trim()), price, audience, cta, brandColor };
  const options = { template, seconds, captions, voice, aiTag };

  async function uploadPhotos(): Promise<string[] | null> {
    const out: string[] = [];
    for (const f of photos) {
      const key = `${f.name}:${f.size}:${f.lastModified}`;
      const have = refs.find((r) => r.key === key);
      if (have) { out.push(have.ref); continue; }
      const form = new FormData();
      form.append("file", f);
      const res = await fetch("/api/ai-video/quick/images", { method: "POST", body: form });
      const d = (await res.json().catch(() => ({}))) as { image?: { ref: string }; error?: string };
      if (!res.ok || !d.image) { setError(d.error ?? "A product photo could not be added."); return null; }
      out.push(d.image.ref);
      setRefs((r) => [...r, { key, ref: d.image!.ref }]);
    }
    return out;
  }

  async function write() {
    setBusy("script"); setError(""); setNote(""); setEstimate(null);
    const r = await call<{ variants: { script: Script; review: Review }[]; planner: string; note?: string }>("/api/ai-video/ugc/script", { brief, options });
    setBusy("");
    if (!r.ok) { setError(r.data.error ?? "Could not write the script."); return; }
    setVariants(r.data.variants);
    setScript(r.data.variants[0]?.script ?? null);
    setReview(r.data.variants[0]?.review ?? null);
    setNote(r.data.note ?? (r.data.planner === "claude" ? "Written by Claude from what you entered." : "Written from templates (Claude is not set up), using only what you entered."));
  }
  async function check() {
    if (!script) return;
    setBusy("review"); setError("");
    const r = await call<{ review: Review }>("/api/ai-video/ugc/review", { brief, options, script });
    setBusy("");
    if (!r.ok) setError(r.data.error ?? "Could not check the script."); else setReview(r.data.review);
  }
  async function cost() {
    if (!script) return;
    setBusy("estimate"); setError("");
    const productRefs = await uploadPhotos();
    if (!productRefs) { setBusy(""); return; }
    const r = await call<Estimate>("/api/ai-video/ugc/estimate", { brief, options, script, characterId, productRefs });
    setBusy("");
    if (!r.ok) setError(r.data.error ?? "Could not work out the cost."); else setEstimate(r.data);
  }
  async function make() {
    if (!script) return;
    setBusy("make"); setError("");
    const productRefs = await uploadPhotos();
    if (!productRefs) { setBusy(""); return; }
    const r = await call<object>("/api/ai-video/quick/long", { mode: "ugc", brief, options, script, characterId, productRefs });
    setBusy("");
    if (!r.ok) { setError(r.data.error ?? "Could not start the ad."); return; }
    onMade();
  }

  const setLine = (i: number, v: string) => script && setScript({ ...script, lines: script.lines.map((l, k) => (k === i ? v : l)) });
  const briefReady = product.trim().length >= 2 && offer.trim().length >= 5 && brief.benefits.length >= 1 && cta.trim().length >= 2;
  const fixes = review?.issues.filter((i) => i.severity === "fix") ?? [];

  if (!ready.length) return <div style={card}><strong>Make a creator first</strong><span style={muted}>A UGC ad needs a creator. Open the Characters tab, add a photo of a person who agreed to be used, and make their character sheet. Then come back here.</span></div>;

  return (
    <div style={{ display: "grid", gap: 14 }}>
      <div style={card}>
        <strong>1. The product</strong>
        <input style={field} placeholder="Product or service name" value={product} maxLength={80} onChange={(e) => setProduct(e.target.value)} />
        <input style={field} placeholder="What it is, in one line" value={offer} maxLength={200} onChange={(e) => setOffer(e.target.value)} />
        {benefits.map((b, i) => <input key={i} style={field} placeholder={`Benefit ${i + 1}${i === 0 ? "" : " (optional)"}`} value={b} maxLength={120} onChange={(e) => setBenefits(benefits.map((x, k) => (k === i ? e.target.value : x)))} />)}
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(180px,1fr))", gap: 8 }}>
          <input style={field} placeholder="Price or offer (optional)" value={price} maxLength={60} onChange={(e) => setPrice(e.target.value)} />
          <input style={field} placeholder="Who it is for (optional)" value={audience} maxLength={120} onChange={(e) => setAudience(e.target.value)} />
          <input style={field} placeholder="Call to action, e.g. Shop now" value={cta} maxLength={40} onChange={(e) => setCta(e.target.value)} />
          <label style={{ ...muted, display: "flex", alignItems: "center", gap: 8 }}>Brand colour <input type="color" value={brandColor} onChange={(e) => setBrandColor(e.target.value)} /></label>
        </div>
        <ImageUpload files={photos} onChange={setPhotos} max={config.maxPhotos} label="Product photos (optional)" hint={`Up to ${config.maxPhotos} photos. They are used for product shots; the first can also be held by the creator.`} />
      </div>

      <div style={card}>
        <strong>2. Creator and style</strong>
        <select style={field} value={characterId} onChange={(e) => setCharacterId(e.target.value)} aria-label="Creator">{ready.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(200px,1fr))", gap: 8 }}>
          {config.templates.map((t) => (
            <button key={t.key} type="button" className={template === t.key ? "btn-primary" : "btn-secondary"} onClick={() => { setTemplate(t.key); setVariants([]); setScript(null); setReview(null); setEstimate(null); }} style={{ textAlign: "left", display: "grid", gap: 2 }}>
              <span>{t.label}</span><span style={{ fontSize: "0.75rem", opacity: 0.8 }}>{t.feel}{t.needsProduct ? " (best with a product photo)" : ""}</span>
            </button>
          ))}
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          <span style={muted}>Length</span>
          {config.lengths.map((s) => <button key={s} type="button" className={seconds === s ? "btn-primary" : "btn-secondary"} onClick={() => { setSeconds(s); setVariants([]); setScript(null); setReview(null); setEstimate(null); }}>{s}s</button>)}
          <span style={muted}>Captions</span>
          <select style={{ ...field, width: "auto" }} value={captions} onChange={(e) => setCaptions(e.target.value)} aria-label="Captions">{config.captions.map((c) => <option key={c} value={c}>{c === "none" ? "No captions" : c === "bold" ? "Bold captions" : "Clean captions"}</option>)}</select>
          <select style={{ ...field, width: "auto" }} value={voice} onChange={(e) => { setVoice(e.target.value); setEstimate(null); }} aria-label="Voice"><option value="">Creator&apos;s own voice (video model)</option>{config.voices.map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}</select>
        </div>
        <label style={{ ...muted, display: "flex", gap: 8, alignItems: "center" }}><input type="checkbox" checked={aiTag} onChange={(e) => setAiTag(e.target.checked)} /> Show a small &quot;AI-generated creator&quot; label on the video (recommended; some ad platforms require it)</label>
      </div>

      <div style={card}>
        <strong>3. The script</strong>
        <button type="button" className="btn-secondary" disabled={!briefReady || busy !== ""} onClick={() => void write()}>{busy === "script" ? "Writing…" : variants.length ? "Write three new versions" : "Write my script"}</button>
        {!briefReady ? <span style={muted}>Fill in the product, what it is, one benefit and the call to action first.</span> : null}
        {note ? <span style={muted}>{note}</span> : null}
        {variants.length > 1 ? (
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {variants.map((v, i) => <button key={i} type="button" className={script === v.script ? "btn-primary" : "btn-secondary"} onClick={() => { setScript(v.script); setReview(v.review); setEstimate(null); }}>Version {i + 1} · {v.review.score}/100</button>)}
          </div>
        ) : null}
        {script && shape ? (
          <div style={{ display: "grid", gap: 8 }}>
            {([["Hook", script.hook, shape.budgets.hook, (v: string) => setScript({ ...script, hook: v })], ...script.lines.map((l, i) => [`Line ${i + 1}`, l, shape.budgets.body[i] ?? 20, (v: string) => setLine(i, v)]), ["Call to action", script.cta, shape.budgets.cta, (v: string) => setScript({ ...script, cta: v })]] as [string, string, number, (v: string) => void][]).map(([label, val, cap, set]) => (
              <label key={label} style={{ display: "grid", gap: 3 }}>
                <span style={muted}>{label} · {wordCount(val)} of {cap} words · about {talkSeconds(val)}s</span>
                <textarea style={{ ...field, minHeight: 54 }} value={val} onChange={(e) => { set(e.target.value); setEstimate(null); }} />
              </label>
            ))}
            <button type="button" className="btn-secondary" disabled={busy !== ""} onClick={() => void check()}>{busy === "review" ? "Checking…" : "Check my script"}</button>
            {review ? (
              <div style={{ ...muted, display: "grid", gap: 4 }}>
                <strong style={{ color: "inherit" }}>Script check: {review.score}/100</strong>
                {review.issues.length === 0 ? <span>No problems found.</span> : review.issues.map((i, k) => <span key={k}>{i.severity === "fix" ? "Fix: " : "Tip: "}{i.problem}</span>)}
              </div>
            ) : null}
          </div>
        ) : null}
      </div>

      <div style={card}>
        <strong>4. Cost and make</strong>
        <button type="button" className="btn-secondary" disabled={!script || busy !== ""} onClick={() => void cost()}>{busy === "estimate" ? "Working it out…" : "See the cost"}</button>
        {estimate ? (
          <span style={muted}>{estimate.scenes.length} scenes · about {estimate.seconds}s · {estimate.credits} Build Credits{estimate.balance !== null ? ` (you have ${estimate.balance})` : ""}{estimate.enough ? "" : ". You do not have enough credits."}</span>
        ) : credits !== null ? <span style={muted}>You have {credits} Build Credits.</span> : null}
        {fixes.length ? <span style={{ color: "#ef4444", fontSize: "0.82rem" }}>Fix the script first: {fixes[0].problem}</span> : null}
        <button type="button" className="btn-primary" disabled={!script || !characterId || fixes.length > 0 || (estimate !== null && !estimate.enough) || busy !== ""} onClick={() => void make()}>{busy === "make" ? "Starting…" : "Make UGC ad"}</button>
        <span style={muted}>Credits are taken as each clip is made, and given back for a clip that fails. The finished ad shows in the Long video tab, with an SRT captions file to download.</span>
      </div>
      {error ? <div role="alert" style={{ color: "#ef4444", fontSize: "0.88rem" }}>{error}</div> : null}
    </div>
  );
}
