"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { uploadFile } from "@/components/courses/upload";
import { PRESETS } from "@/lib/thumbnails/presets";
import { COUNTS } from "@/lib/thumbnails/variants";
import { ASPECT_KEYS, ASPECTS, type AspectKey, type BackgroundSource, type PresetKey } from "@/lib/thumbnails/types";
import { api, type ListData, type ProjectData } from "./api";
import { TgStyle } from "./thumb-view";

const STEPS = ["Video", "Look", "Generate"] as const;
const field: React.CSSProperties = { width: "100%", boxSizing: "border-box" };
const hexOf = (v: string): string => (/^#[0-9a-fA-F]{6}$/.test(v.trim()) ? v.trim().toUpperCase() : "");

/** Three short steps: the video, the look, then the cost and the run. */
export function ThumbnailWizard() {
  const router = useRouter();
  const [step, setStep] = useState(0);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [niche, setNiche] = useState("");
  const [language, setLanguage] = useState("English");
  const [preset, setPreset] = useState<PresetKey>("creator");
  const [brandKit, setBrandKit] = useState(false);
  const [background, setBackground] = useState<BackgroundSource>("designed");
  const [faceImage, setFaceImage] = useState("");
  const [sourceImages, setSourceImages] = useState<string[]>([]);
  const [overlayImages, setOverlayImages] = useState<{ src: string; ar: number }[]>([]);
  const [count, setCount] = useState<number>(6);
  const [aspect, setAspect] = useState<AspectKey>("16:9");
  const [info, setInfo] = useState<ListData | null>(null);
  const [accent, setAccent] = useState("");
  const [busy, setBusy] = useState(false);
  const [upBusy, setUpBusy] = useState(false);
  const [error, setError] = useState("");
  const [stage, setStage] = useState("");

  useEffect(() => {
    void api<ListData>("/api/thumbnails").then((r) => { if (r.ok) setInfo(r.data); });
    setAccent(hexOf(getComputedStyle(document.documentElement).getPropertyValue("--accent")));
  }, []);

  const units = info ? (info.model ? 1 : 0) + (background === "ai" && info.aiImages ? count : 0) : 0;
  const cost = info ? units * info.price : 0;
  const short = info?.credits != null && cost > info.credits;

  async function upload(files: FileList | null, into: "face" | "bg" | "overlay") {
    if (!files?.length) return;
    setUpBusy(true); setError("");
    try {
      if (into === "face") setFaceImage(await uploadFile(files[0], "image"));
      else if (into === "overlay") {
        const added: { src: string; ar: number }[] = [];
        for (const f of Array.from(files).slice(0, 2 - overlayImages.length)) {
          const src = await uploadFile(f, "image");
          const ar = await new Promise<number>((resolve) => { const i = new Image(); i.onload = () => resolve(i.naturalWidth / Math.max(1, i.naturalHeight)); i.onerror = () => resolve(1); i.src = src; });
          added.push({ src, ar });
        }
        setOverlayImages((s) => [...s, ...added].slice(0, 2));
      }
      else { const urls: string[] = []; for (const f of Array.from(files).slice(0, 8 - sourceImages.length)) urls.push(await uploadFile(f, "image")); setSourceImages((s) => [...s, ...urls].slice(0, 8)); }
    } catch (e) { setError(e instanceof Error ? e.message : "The upload failed."); }
    setUpBusy(false);
  }

  async function run() {
    setBusy(true); setError(""); setStage("Setting up the project…");
    const made = await api<{ id: string }>("/api/thumbnails", "POST", {
      name: title.slice(0, 60),
      brief: { title, description, niche, language, preset, brandKit, brandPrimary: accent, brandSecondary: "", logo: "", background, faceImage, sourceImages: background === "upload" ? sourceImages : [], overlayImages, aspect },
    });
    if (!made.ok) { setBusy(false); setError(made.error); return; }
    setStage(background === "ai" ? "Writing hooks… making backgrounds… rendering variants…" : "Writing hooks… rendering variants…");
    const gen = await api<ProjectData>(`/api/thumbnails/${made.data.id}/generate`, "POST", { count });
    setBusy(false);
    if (!gen.ok) { setError(gen.error); if (gen.code !== "credits" && gen.code !== "quota") router.push(`/thumbnail-generator/${made.data.id}`); return; }
    router.push(`/thumbnail-generator/${made.data.id}`);
  }

  const canNext = step === 0 ? title.trim().length >= 3 : step === 1 ? background !== "upload" || sourceImages.length > 0 : true;

  return (
    <div style={{ maxWidth: 880, margin: "0 auto" }}>
      <TgStyle />
      <Link href="/thumbnail-generator" style={{ display: "inline-flex", fontSize: "0.82rem", color: "var(--text-secondary)", textDecoration: "none", marginBottom: 8 }}>← Back to My thumbnails</Link>
      <h1 className="page-title">Create thumbnails</h1>
      <ol aria-label="Progress" style={{ display: "flex", gap: 16, listStyle: "none", padding: 0, margin: "0 0 1rem", flexWrap: "wrap" }}>
        {STEPS.map((n, i) => <li key={n} aria-current={step === i ? "step" : undefined} style={{ fontSize: "0.82rem", fontWeight: step === i ? 800 : 600, color: step === i ? "var(--text-primary)" : "var(--text-secondary)" }}>{i < step ? "✓" : i + 1}. {n}</li>)}
      </ol>

      <div className="tg-card" style={{ padding: "1.1rem", display: "grid", gap: "0.9rem" }}>
        {step === 0 ? (
          <>
            <div><label className="tg-lbl" htmlFor="tg-title">Video title *</label><input id="tg-title" className="input" style={field} maxLength={100} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. 7 mistakes new YouTubers make" /></div>
            <div><label className="tg-lbl" htmlFor="tg-desc">What is the video about? (optional, 1–3 sentences)</label><textarea id="tg-desc" className="input" style={{ ...field, minHeight: 80 }} maxLength={400} value={description} onChange={(e) => setDescription(e.target.value)} /></div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(220px,1fr))", gap: "0.8rem" }}>
              <div><label className="tg-lbl" htmlFor="tg-niche">Audience or niche (optional)</label><input id="tg-niche" className="input" style={field} maxLength={60} value={niche} onChange={(e) => setNiche(e.target.value)} /></div>
              <div><label className="tg-lbl" htmlFor="tg-lang">Language of the text</label><input id="tg-lang" className="input" style={field} maxLength={30} value={language} onChange={(e) => setLanguage(e.target.value)} /></div>
            </div>
          </>
        ) : null}

        {step === 1 ? (
          <>
            <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
              <legend className="tg-lbl">Size and shape</legend>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                {ASPECT_KEYS.map((k) => <button key={k} type="button" aria-pressed={aspect === k} className={aspect === k ? "btn btn-primary" : "btn btn-secondary"} title={`${ASPECTS[k].w} × ${ASPECTS[k].h}`} onClick={() => setAspect(k)}>{k}</button>)}
              </div>
              <p style={{ fontSize: "0.78rem", color: "var(--text-secondary)", margin: "0.4rem 0 0" }}>{ASPECTS[aspect].name}: {ASPECTS[aspect].use} ({ASPECTS[aspect].w} × {ASPECTS[aspect].h}). You can change it later in the editor.</p>
            </fieldset>
            <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
              <legend className="tg-lbl">Style</legend>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(230px,1fr))", gap: "0.6rem" }}>
                {PRESETS.map((p) => (
                  <button key={p.key} type="button" aria-pressed={preset === p.key} onClick={() => setPreset(p.key)} className="tg-card" style={{ textAlign: "left", padding: "0.7rem", cursor: "pointer", color: "inherit", borderColor: preset === p.key ? "var(--accent)" : undefined, boxShadow: preset === p.key ? "0 0 0 2px var(--accent)" : undefined }}>
                    <strong>{p.name}</strong><div style={{ fontSize: "0.78rem", color: "var(--text-secondary)" }}>{p.blurb}</div>
                  </button>
                ))}
              </div>
            </fieldset>
            <label style={{ display: "flex", gap: 8, alignItems: "center", fontSize: "0.85rem" }}><input type="checkbox" checked={brandKit} onChange={(e) => setBrandKit(e.target.checked)} /> Use my brand colour{accent ? <span aria-hidden style={{ width: 14, height: 14, borderRadius: 4, background: accent, display: "inline-block" }} /> : null}</label>
            <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
              <legend className="tg-lbl">Background</legend>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                {([["designed", "Designed art"], ["upload", "My photos"], ["ai", "AI image"]] as const).map(([k, n]) => (
                  <button key={k} type="button" aria-pressed={background === k} className={background === k ? "btn btn-primary" : "btn btn-secondary"} onClick={() => setBackground(k)} disabled={k === "ai" && info !== null && !info.aiImages} title={k === "ai" && info && !info.aiImages ? "AI images are not set up on this server." : undefined}>{n}</button>
                ))}
              </div>
              {background === "ai" ? <p style={{ fontSize: "0.78rem", color: "var(--text-secondary)", margin: "0.4rem 0 0" }}>Each variant gets its own picture. Text is never drawn by the AI: we add it, so it is sharp and spelled right.</p> : null}
              {background === "upload" ? (
                <div style={{ marginTop: 8 }}>
                  <input type="file" accept="image/png,image/jpeg,image/webp" multiple aria-label="Background photos" onChange={(e) => { void upload(e.target.files, "bg"); e.target.value = ""; }} />
                  <p style={{ fontSize: "0.76rem", color: "var(--text-secondary)", margin: "4px 0" }}>Only use photos you have the right to use. Up to 8; {sourceImages.length} added.</p>
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>{sourceImages.map((u) => <span key={u} className="tg-chip">{u.split("/").pop()?.slice(0, 14)} <button type="button" aria-label="Remove photo" className="btn btn-ghost" style={{ padding: "0 4px" }} onClick={() => setSourceImages((s) => s.filter((x) => x !== u))}>✕</button></span>)}</div>
                </div>
              ) : null}
            </fieldset>
            <div>
              <label className="tg-lbl" htmlFor="tg-overlay">Add your own image (optional, up to 2)</label>
              <input id="tg-overlay" type="file" accept="image/png,image/jpeg,image/webp" multiple disabled={overlayImages.length >= 2} onChange={(e) => { void upload(e.target.files, "overlay"); e.target.value = ""; }} />
              <p style={{ fontSize: "0.76rem", color: "var(--text-secondary)", margin: "4px 0" }}>A product, screenshot or logo. It is placed beside the words on every thumbnail, and you can drag it left or right and make it larger or smaller in the editor. Only use pictures you have the right to use.</p>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>{overlayImages.map((o) => <span key={o.src} className="tg-chip">{o.src.split("/").pop()?.slice(0, 14)} <button type="button" aria-label="Remove image" className="btn btn-ghost" style={{ padding: "0 4px" }} onClick={() => setOverlayImages((s) => s.filter((x) => x.src !== o.src))}>✕</button></span>)}</div>
            </div>
            <div>
              <label className="tg-lbl" htmlFor="tg-face">Face photo (optional)</label>
              <input id="tg-face" type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => { void upload(e.target.files, "face"); e.target.value = ""; }} />
              <p style={{ fontSize: "0.76rem", color: "var(--text-secondary)", margin: "4px 0" }}>Only use photos you have the right to use. With a face, some variants put you next to the text.{faceImage ? " Added." : ""} {faceImage ? <button type="button" className="btn btn-ghost" onClick={() => setFaceImage("")}>Remove</button> : null}</p>
            </div>
          </>
        ) : null}

        {step === 2 ? (
          <>
            <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
              <legend className="tg-lbl">How many thumbnails?</legend>
              <div style={{ display: "flex", gap: 8 }}>{COUNTS.map((n) => <button key={n} type="button" aria-pressed={count === n} className={count === n ? "btn btn-primary" : "btn btn-secondary"} onClick={() => setCount(n)}>{n}</button>)}</div>
            </fieldset>
            <p style={{ margin: 0, fontSize: "0.9rem" }} aria-live="polite">
              {info ? (units === 0 ? <>This run is <strong>free</strong>{info.model ? "" : ": no AI model is set up, so the built-in rules write the words"}.</> : <>This run costs <strong>{cost} credit{cost === 1 ? "" : "s"}</strong>{info.model ? " (AI hooks" : " ("}{background === "ai" && info.aiImages ? `${info.model ? " + " : ""}${count} AI images` : ""}).</>) : "Checking the cost…"}
              {info?.credits != null ? <> You have {info.credits}.</> : null}
            </p>
            {short ? <p role="alert" style={{ color: "var(--danger, #EF4444)", margin: 0, fontSize: "0.85rem" }}>Not enough credits for this run. Ask your admin to top up, or choose Designed art.</p> : null}
            {busy ? <p role="status" style={{ margin: 0, fontWeight: 600 }}>{stage}</p> : null}
          </>
        ) : null}

        {error ? <p role="alert" style={{ color: "var(--danger, #EF4444)", margin: 0, fontSize: "0.85rem" }}>{error}</p> : null}
      </div>

      <div style={{ display: "flex", justifyContent: "space-between", gap: 8, marginTop: "1rem" }}>
        <button type="button" className="btn btn-secondary" disabled={step === 0 || busy} onClick={() => setStep((s) => s - 1)}>Back</button>
        {step < 2
          ? <button type="button" className="btn btn-primary" disabled={!canNext || upBusy} onClick={() => setStep((s) => s + 1)}>{upBusy ? "Uploading…" : "Next"}</button>
          : <button type="button" className="btn btn-primary" disabled={busy || short} onClick={() => void run()}>{busy ? "Making thumbnails…" : `Make ${count} thumbnails`}</button>}
      </div>
    </div>
  );
}
