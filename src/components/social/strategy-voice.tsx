"use client";

// Social Media > Strategy > Voice: the voice card (how the brand sounds), learned from example posts, and a tone check. Drafts are measured against this card.

import { useEffect, useState } from "react";
import type { ToneCheck, VoiceProfile } from "@/lib/social-ai/rules";
import { api } from "./api";
import { ERR, Field } from "./strategy-audience";
import { card, input, label, muted } from "./ui";

const lines = (a: string[] | undefined) => (a ?? []).join("\n");
const FORMALITY = ["Very casual", "Casual", "Balanced", "Formal", "Very formal"];

export function VoiceArea({ brandId }: { brandId: string }) {
  const [v, setV] = useState({ toneWords: "", formality: 3, humour: 1, pov: "we", avgSentenceLen: 0, emojiRate: 0, hashtagAvg: 0, ctaStyle: "", always: "", never: "", phrases: "", anchors: "" });
  const [saved, setSaved] = useState<VoiceProfile | null>(null);
  const [examples, setExamples] = useState("");
  const [test, setTest] = useState("");
  const [check, setCheck] = useState<ToneCheck | null>(null);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  const fill = (p: Partial<VoiceProfile>) => setV((x) => ({
    toneWords: p.toneWords ? lines(p.toneWords) : x.toneWords, formality: p.formality ?? x.formality, humour: p.humour ?? x.humour, pov: p.pov ?? x.pov,
    avgSentenceLen: p.avgSentenceLen ?? x.avgSentenceLen, emojiRate: p.emojiRate ?? x.emojiRate, hashtagAvg: p.hashtagAvg ?? x.hashtagAvg, ctaStyle: p.ctaStyle ?? x.ctaStyle,
    always: p.always ? lines(p.always) : x.always, never: p.never ? lines(p.never) : x.never, phrases: p.phrases ? lines(p.phrases) : x.phrases, anchors: p.anchors ? lines(p.anchors) : x.anchors,
  }));
  useEffect(() => { void api.voice(brandId).then((r) => { if (r.ok && r.data.voice) { setSaved(r.data.voice); fill(r.data.voice); } }); }, [brandId]);

  const learn = async () => {
    setBusy(true); setError(""); setNote("");
    const posts = examples.split(/\n\s*\n/).map((s) => s.trim()).filter(Boolean);
    const r = await api.learnVoice(brandId, posts);
    setBusy(false);
    if (!r.ok) { setError(r.error); return; }
    fill(r.data.suggestion);
    setNote(`Measured from ${r.data.count} post${r.data.count === 1 ? "" : "s"} (${r.data.from}). Edit the card, then save it.`);
  };
  const save = async () => {
    setBusy(true); setError(""); setNote("");
    const r = await api.saveVoice(brandId, v);
    setBusy(false);
    if (!r.ok) { setError(r.error); return; }
    setSaved(r.data.voice); setNote("Voice card saved and approved.");
  };
  const run = async () => {
    setError(""); setCheck(null);
    const r = await api.checkVoice(brandId, test);
    if (!r.ok) { setError(r.error); return; }
    setCheck(r.data);
  };
  const num = (k: "avgSentenceLen" | "emojiRate" | "hashtagAvg", name: string, id: string) => (
    <div><label htmlFor={id} style={label}>{name}</label><input id={id} type="number" min={0} value={v[k]} onChange={(e) => setV({ ...v, [k]: Number(e.target.value) })} style={input} /></div>
  );

  return (
    <div style={{ display: "grid", gap: "1rem" }}>
      <section style={{ ...card, padding: "1rem 1.2rem", display: "grid", gap: 10 }} aria-label="Learn the voice">
        <h2 style={{ margin: 0, fontSize: "1rem" }}>Learn your voice</h2>
        <p style={{ ...muted, margin: 0 }}>Paste three or more of your best posts, separated by a blank line. We measure sentence length, emojis and hashtags. Leave it empty to use your published posts.</p>
        <textarea aria-label="Example posts" rows={6} value={examples} onChange={(e) => setExamples(e.target.value)} placeholder="Paste example posts here…" style={{ ...input, resize: "vertical" }} />
        <div><button type="button" className="btn-secondary" disabled={busy} onClick={() => void learn()}>Learn from these posts</button></div>
      </section>

      <section style={{ ...card, padding: "1rem 1.2rem", display: "grid", gap: 12 }} aria-label="Voice card">
        <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
          <h2 style={{ margin: 0, fontSize: "1rem" }}>Voice card</h2>
          <span style={muted}>{saved?.approvedAt ? `Approved ${new Date(saved.approvedAt).toLocaleDateString()}` : "Not saved yet"}{saved?.drift ? ` · recent drafts match it ${saved.drift.score}%` : ""}</span>
        </div>
        <Field id="vc-tone" name="Tone words (one per line)" value={v.toneWords} max={400} rows={3} onChange={(x) => setV({ ...v, toneWords: x })} placeholder="warm&#10;practical&#10;plain-spoken" />
        <div style={{ display: "grid", gap: 10, gridTemplateColumns: "repeat(auto-fit,minmax(150px,1fr))" }}>
          <div><label htmlFor="vc-form" style={label}>Formality</label><select id="vc-form" value={v.formality} onChange={(e) => setV({ ...v, formality: Number(e.target.value) })} style={input}>{FORMALITY.map((f, i) => <option key={f} value={i + 1}>{f}</option>)}</select></div>
          <div><label htmlFor="vc-hum" style={label}>Humour (0 to 5)</label><input id="vc-hum" type="number" min={0} max={5} value={v.humour} onChange={(e) => setV({ ...v, humour: Number(e.target.value) })} style={input} /></div>
          <div><label htmlFor="vc-pov" style={label}>Speaks as</label><select id="vc-pov" value={v.pov} onChange={(e) => setV({ ...v, pov: e.target.value })} style={input}><option value="we">We</option><option value="I">I</option><option value="you">You (to the reader)</option></select></div>
          {num("avgSentenceLen", "Words per sentence", "vc-len")}
          {num("emojiRate", "Emojis per 100 words", "vc-emo")}
          {num("hashtagAvg", "Hashtags per post", "vc-tag")}
        </div>
        <Field id="vc-cta" name="How you ask for action" value={v.ctaStyle} max={200} onChange={(x) => setV({ ...v, ctaStyle: x })} placeholder="Soft, one question at the end" />
        <div style={{ display: "grid", gap: 10, gridTemplateColumns: "repeat(auto-fit,minmax(220px,1fr))" }}>
          <Field id="vc-always" name="Always do (one per line)" value={v.always} max={1600} rows={3} onChange={(x) => setV({ ...v, always: x })} />
          <Field id="vc-never" name="Never say (one per line)" value={v.never} max={2400} rows={3} onChange={(x) => setV({ ...v, never: x })} hint="Words or phrases that must not appear in a draft." />
          <Field id="vc-phr" name="Signature phrases (one per line)" value={v.phrases} max={1440} rows={3} onChange={(x) => setV({ ...v, phrases: x })} />
        </div>
        <Field id="vc-anch" name="Example posts that sound like you (one block each)" value={v.anchors} max={7500} rows={4} onChange={(x) => setV({ ...v, anchors: x })} />
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <button type="button" className="btn-primary" disabled={busy} onClick={() => void save()}>Save voice card</button>
          {note ? <span role="status" style={muted}>{note}</span> : null}
        </div>
        {error ? <p role="alert" style={ERR}>{error}</p> : null}
      </section>

      <section style={{ ...card, padding: "1rem 1.2rem", display: "grid", gap: 8 }} aria-label="Tone check">
        <h2 style={{ margin: 0, fontSize: "1rem" }}>Tone check</h2>
        <textarea aria-label="Text to check" rows={4} value={test} onChange={(e) => setTest(e.target.value)} placeholder="Paste a draft to see how well it matches the card…" style={{ ...input, resize: "vertical" }} />
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <button type="button" className="btn-secondary" disabled={!test.trim()} onClick={() => void run()}>Check tone</button>
          {check ? <b role="status" style={{ fontSize: "1.1rem" }}>{check.score}% match</b> : null}
        </div>
        {check?.violations.length ? <ul style={{ ...muted, margin: 0, paddingLeft: 18 }}>{check.violations.map((x) => <li key={x}>{x}</li>)}</ul> : null}
      </section>
    </div>
  );
}
