"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { uploadFile } from "@/components/courses/upload";
import { addImage, imageBox, moveImageOrder, newImageLayer, placeSide, removeImage, scaleWidth, updateImage, withSize } from "@/lib/thumbnails/layers";
import { applyTheme, inTheme } from "@/lib/thumbnails/colours";
import { COLOUR_THEMES, LAYOUTS, PALETTES, resolvePalette } from "@/lib/thumbnails/presets";
import { scoreSpec } from "@/lib/thumbnails/score";
import { ASPECT_KEYS, ASPECTS, DESIGNED_ART, FONT_KEYS, LAYOUT_KEYS, MAX_IMAGES, dimsOf, type AspectKey, PALETTE_KEYS, type Badge, type BadgeKind, type Emphasis, type ImageShape, type PaletteKey, type ThumbnailBrief, type ThumbnailSpec } from "@/lib/thumbnails/types";
import { Stage, type Selection } from "./stage";

const row: React.CSSProperties = { display: "grid", gap: 4, marginBottom: "0.7rem" };
const box: React.CSSProperties = { border: "1px solid var(--border)", borderRadius: 10, padding: "0.6rem", margin: "0 0 0.8rem" };
const BADGES: [BadgeKind, string][] = [["number", "Number"], ["label", "Label"], ["arrow", "Arrow"], ["circle", "Circle"]];
const FILE_TYPES = "image/png,image/jpeg,image/webp";

/** Reads a picture's shape in the browser, so a new picture keeps its proportions. */
const aspectOf = (url: string): Promise<number> => new Promise((resolve) => { const i = new Image(); i.onload = () => resolve(i.naturalWidth / Math.max(1, i.naturalHeight)); i.onerror = () => resolve(1); i.src = url; });

export interface AiBackground { available: boolean; price: number; make: (prompt: string) => Promise<{ ok: true; url: string } | { ok: false; error: string }> }

/** The editor: a large canvas where pictures and badges are dragged, and the controls beside it. Every change is applied to the draft at once and drawn live in the
 *  browser (no server call). Saving is the studio's job. */
export function EditorDrawer({ spec, brief, title, saving, exporting, ai, onChange, onClose, onDownload, onSave }: {
  spec: ThumbnailSpec; brief: ThumbnailBrief; title: string; saving: "idle" | "saving" | "saved" | "error"; exporting: boolean; ai: AiBackground;
  onChange: (s: ThumbnailSpec) => void; onClose: () => void; onDownload: (format: "jpg" | "png") => void; onSave: () => void;
}) {
  const [selected, setSelected] = useState<Selection>(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [prompt, setPrompt] = useState("");

  // The editor covers the whole window, so the page behind it must not scroll too.
  useEffect(() => { const prev = document.body.style.overflow; document.body.style.overflow = "hidden"; return () => { document.body.style.overflow = prev; }; }, []);
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === "Escape" && !(e.target as HTMLElement | null)?.closest?.("input,textarea,select")) onClose(); }; window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k); }, [onClose]);

  const set = (patch: Partial<ThumbnailSpec>) => onChange({ ...spec, ...patch });
  const images = spec.images ?? [];
  const dims = dimsOf(spec);
  const words = spec.hook.join(" ").split(" ").filter(Boolean);
  const score = scoreSpec(spec, { title });
  const faceOk = !!brief.faceImage;
  const setHookLine = (i: number, v: string) => { const h = [...spec.hook]; h[i] = v; set({ hook: h.filter((l, k) => l.trim() || k < 1).slice(0, 3) }); };
  const palettePick = (k: PaletteKey) => set({ paletteKey: k, palette: resolvePalette(k, brief.brandKit ? { primary: brief.brandPrimary, secondary: brief.brandSecondary } : { primary: "", secondary: "" }) });
  const bg = spec.background;
  const setBadge = (i: number, patch: Partial<Badge>) => set({ badges: spec.badges.map((b, k) => (k === i ? { ...b, ...patch } : b)) });
  const img = selected?.kind === "image" ? images[selected.index] : undefined;

  async function addPicture(files: FileList | null) {
    if (!files?.length) return;
    setBusy("add"); setError("");
    try {
      let next = spec;
      for (const f of Array.from(files).slice(0, MAX_IMAGES - images.length)) { const url = await uploadFile(f, "image"); next = addImage(next, newImageLayer(url, await aspectOf(url), dims)); }
      onChange(next);
      setSelected({ kind: "image", index: (next.images?.length ?? 1) - 1 });
    } catch (e) { setError(e instanceof Error ? e.message : "The upload failed."); }
    setBusy("");
  }

  async function newBackground(files: FileList | null) {
    if (!files?.length) return;
    setBusy("bg"); setError("");
    try { set({ background: { kind: "image", src: await uploadFile(files[0], "image"), x: 0, y: 0, zoom: 1, blur: 0, darken: 0.25 } }); } catch (e) { setError(e instanceof Error ? e.message : "The upload failed."); }
    setBusy("");
  }

  async function aiBackground() {
    setBusy("ai"); setError("");
    const r = await ai.make(prompt);
    if (r.ok) set({ background: { kind: "image", src: r.url, x: 0, y: 0, zoom: 1, blur: 0, darken: 0.25 } }); else setError(r.error);
    setBusy("");
  }

  const remove = (s: NonNullable<Selection>) => { if (s.kind === "image") onChange(removeImage(spec, s.index)); else set({ badges: spec.badges.filter((_, k) => k !== s.index) }); setSelected(null); };

  if (typeof document === "undefined") return null;
  // Rendered on <body>, not inside the page: the page content has its own layer that sits below the top bar and the sidebar, which hid the top buttons.
  return createPortal(
    <div role="dialog" aria-modal="true" aria-label="Edit thumbnail" className="tg-ed tg-scroll" style={{ zIndex: 100, background: "var(--bg-base, var(--bg-panel))" }}>
      <section className="tg-scroll" style={{ padding: "1rem", display: "flex", flexDirection: "column", gap: "0.7rem" }}>
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", position: "sticky", top: 0, zIndex: 3, margin: "-1rem -1rem 0", padding: "1.1rem 1rem 0.8rem", background: "var(--bg-base, var(--bg-panel))", borderBottom: "1px solid var(--border)" }}>
          <button type="button" className="btn btn-secondary" onClick={onClose}>← Back to thumbnails</button>
          <span style={{ flex: 1 }} />
          <span role="status" style={{ fontSize: "0.78rem", color: saving === "error" ? "var(--danger, #EF4444)" : "var(--text-muted)" }}>{saving === "saving" ? "Saving…" : saving === "saved" ? "✓ Saved" : saving === "error" ? "Not saved" : "All changes are saved automatically"}</span>
          <button type="button" className="btn btn-secondary" disabled={saving === "saving" || exporting} onClick={onSave}>💾 Save</button>
          {(["jpg", "png"] as const).map((f) => <button key={f} type="button" className="btn btn-primary" disabled={exporting} onClick={() => onDownload(f)}>{exporting ? "Preparing…" : `↓ Download ${f.toUpperCase()}`}</button>)}
        </div>
        <div style={{ maxWidth: 1100, width: "100%", margin: "0 auto" }}>
          <Stage spec={spec} selected={selected} onSelect={setSelected} onChange={onChange} onRemove={remove} />
          <p style={{ margin: "0.5rem 0 0", fontSize: "0.78rem", color: "var(--text-secondary)" }}>
            Drag a picture or badge to move it. Click a picture, then drag a corner square to make it larger or smaller, or a side square to stretch it lengthwise or widthwise.{bg.kind === "image" && bg.zoom > 1 ? " Drag an empty spot to move the background." : " Zoom the background in to move it by dragging."} Arrow keys nudge the selected item.
          </p>
          <p style={{ margin: "0.2rem 0 0", fontSize: "0.78rem", color: "var(--text-secondary)" }}>Score {score.total}/100{score.checks.length ? `: ${score.checks.map((c) => c.tip).slice(0, 2).join(" ")}` : ". Looks good."}</p>
        </div>
      </section>

      <aside aria-label="Thumbnail controls" className="tg-scroll" style={{ borderLeft: "1px solid var(--border)", background: "var(--bg-panel)", padding: "1.25rem 1rem 1rem" }}>
        {error ? <p role="alert" style={{ color: "var(--danger, #EF4444)", fontSize: "0.82rem", marginTop: 0 }}>{error}</p> : null}

        <fieldset style={box}>
          <legend className="tg-lbl">Pictures ({images.length}/{MAX_IMAGES})</legend>
          <p style={{ margin: "0 0 6px", fontSize: "0.76rem", color: "var(--text-secondary)" }}>Add a product shot, screenshot or logo. Only use pictures you have the right to use.</p>
          <label className={images.length >= MAX_IMAGES || busy === "add" ? "btn btn-secondary" : "btn btn-primary"} style={{ display: "inline-block", cursor: images.length >= MAX_IMAGES ? "not-allowed" : "pointer", opacity: images.length >= MAX_IMAGES ? 0.5 : 1 }}>
            {busy === "add" ? "Uploading…" : "+ Add picture"}
            <input type="file" accept={FILE_TYPES} multiple hidden disabled={images.length >= MAX_IMAGES || busy === "add"} aria-label="Add picture" onChange={(e) => { void addPicture(e.target.files); e.target.value = ""; }} />
          </label>
          {images.length ? (
            <ul style={{ listStyle: "none", margin: "0.6rem 0 0", padding: 0, display: "grid", gap: 4 }}>
              {images.map((l, i) => (
                <li key={`${l.src}-${i}`}>
                  <button type="button" aria-pressed={selected?.kind === "image" && selected.index === i} className="btn btn-secondary" style={{ width: "100%", justifyContent: "flex-start", gap: 8, borderColor: selected?.kind === "image" && selected.index === i ? "var(--accent)" : undefined }} onClick={() => setSelected({ kind: "image", index: i })}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={l.src} alt="" width={34} height={24} style={{ objectFit: "cover", borderRadius: 3 }} /> Picture {i + 1}
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
          {img && selected?.kind === "image" ? (
            <div style={{ marginTop: "0.7rem", display: "grid", gap: 6 }}>
              <div role="group" aria-label="Position" style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                {(["left", "center", "right"] as const).map((s) => <button key={s} type="button" className="btn btn-secondary" onClick={() => onChange(updateImage(spec, selected.index, { x: placeSide(img, s) }))}>{s === "left" ? "← Left" : s === "right" ? "Right →" : "Center"}</button>)}
              </div>
              <div role="group" aria-label="Size" style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                <button type="button" className="btn btn-secondary" onClick={() => onChange(updateImage(spec, selected.index, { w: scaleWidth(img.w, 1 / 1.2) }))}>− Smaller</button>
                <button type="button" className="btn btn-secondary" onClick={() => onChange(updateImage(spec, selected.index, { w: scaleWidth(img.w, 1.2) }))}>+ Larger</button>
              </div>
              <div style={row}><label className="tg-lbl" htmlFor="ed-iw">Size</label><input id="ed-iw" type="range" min={0.06} max={1.2} step={0.01} value={img.w} onChange={(e) => onChange(updateImage(spec, selected.index, { w: Number(e.target.value) }))} /></div>
              <p style={{ margin: 0, fontSize: "0.76rem", color: "var(--text-secondary)" }}>Drag a side square to make the picture longer or wider on its own, or use the sliders:</p>
              <div style={row}><label className="tg-lbl" htmlFor="ed-iwid">Width</label><input id="ed-iwid" type="range" min={0.06} max={1.2} step={0.01} value={imageBox(img, dims).w} onChange={(e) => onChange(updateImage(spec, selected.index, withSize(Number(e.target.value), imageBox(img, dims).h, dims)))} /></div>
              <div style={row}><label className="tg-lbl" htmlFor="ed-ihei">Height</label><input id="ed-ihei" type="range" min={0.06} max={1.2} step={0.01} value={imageBox(img, dims).h} onChange={(e) => onChange(updateImage(spec, selected.index, withSize(imageBox(img, dims).w, Number(e.target.value), dims)))} /></div>
              <label style={{ display: "flex", gap: 8, alignItems: "center", fontSize: "0.84rem" }}><input type="checkbox" checked={img.stretch === true} onChange={(e) => onChange(updateImage(spec, selected.index, { stretch: e.target.checked }))} /> Stretch the whole picture to fill the box (otherwise it is cropped)</label>
              <div style={row}><label className="tg-lbl" htmlFor="ed-ir">Rotate</label><input id="ed-ir" type="range" min={-45} max={45} step={1} value={img.rotate} onChange={(e) => onChange(updateImage(spec, selected.index, { rotate: Number(e.target.value) }))} /></div>
              <div style={row}><label className="tg-lbl" htmlFor="ed-ix">Left / right</label><input id="ed-ix" type="range" min={0} max={1} step={0.01} value={img.x} onChange={(e) => onChange(updateImage(spec, selected.index, { x: Number(e.target.value) }))} /></div>
              <div style={row}><label className="tg-lbl" htmlFor="ed-iy">Up / down</label><input id="ed-iy" type="range" min={0} max={1} step={0.01} value={img.y} onChange={(e) => onChange(updateImage(spec, selected.index, { y: Number(e.target.value) }))} /></div>
              <div style={row}><label className="tg-lbl" htmlFor="ed-is">Shape</label><select id="ed-is" className="input" value={img.shape} onChange={(e) => onChange(updateImage(spec, selected.index, { shape: e.target.value as ImageShape }))}><option value="rect">Square corners</option><option value="rounded">Rounded corners</option><option value="round">Round</option></select></div>
              <label style={{ display: "flex", gap: 8, alignItems: "center", fontSize: "0.84rem" }}><input type="checkbox" checked={img.border} onChange={(e) => onChange(updateImage(spec, selected.index, { border: e.target.checked }))} /> White border</label>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                <button type="button" className="btn btn-secondary" disabled={selected.index >= images.length - 1} onClick={() => { onChange(moveImageOrder(spec, selected.index, 1)); setSelected({ kind: "image", index: selected.index + 1 }); }}>Bring forward</button>
                <button type="button" className="btn btn-secondary" disabled={selected.index === 0} onClick={() => { onChange(moveImageOrder(spec, selected.index, -1)); setSelected({ kind: "image", index: selected.index - 1 }); }}>Send back</button>
                <button type="button" className="btn btn-ghost" onClick={() => remove(selected)}>Remove</button>
              </div>
            </div>
          ) : null}
        </fieldset>

        <fieldset style={box}>
          <legend className="tg-lbl">Background</legend>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 8 }}>
            <label className="btn btn-secondary" style={{ cursor: "pointer" }}>
              {busy === "bg" ? "Uploading…" : "Upload photo"}
              <input type="file" accept={FILE_TYPES} hidden disabled={busy === "bg"} aria-label="Upload background photo" onChange={(e) => { void newBackground(e.target.files); e.target.value = ""; }} />
            </label>
            <button type="button" className="btn btn-secondary" aria-pressed={bg.kind === "designed"} onClick={() => set({ background: { kind: "designed", art: "orbs", seed: Math.floor(Math.random() * 100000), darken: 0 } })}>Designed art</button>
          </div>
          {ai.available ? (
            <div style={{ ...row, marginBottom: "0.5rem" }}>
              <label className="tg-lbl" htmlFor="ed-ai">Or describe a background for AI to make</label>
              <input id="ed-ai" className="input" maxLength={300} value={prompt} placeholder="e.g. a neon city street at night" onChange={(e) => setPrompt(e.target.value)} />
              <button type="button" className="btn btn-secondary" disabled={busy === "ai" || prompt.trim().length < 3} onClick={() => void aiBackground()}>{busy === "ai" ? "Making the picture…" : `Make it with AI${ai.price ? ` (${ai.price} credit${ai.price === 1 ? "" : "s"})` : ""}`}</button>
            </div>
          ) : null}
          {bg.kind === "image" ? (
            <>
              {([["zoom", 1, 2.5, 0.05, "Zoom"], ["x", -1, 1, 0.05, "Move left / right"], ["y", -1, 1, 0.05, "Move up / down"], ["blur", 0, 20, 1, "Blur"], ["darken", 0, 0.8, 0.05, "Darken"]] as const).map(([k, lo, hi, st, n]) => (
                <div key={k} style={row}><label className="tg-lbl" htmlFor={`ed-bg-${k}`}>{n}</label><input id={`ed-bg-${k}`} type="range" min={lo} max={hi} step={st} value={bg[k]} onChange={(e) => set({ background: { ...bg, [k]: Number(e.target.value) } })} /></div>
              ))}
            </>
          ) : (
            <>
              <div style={row}><label className="tg-lbl" htmlFor="ed-art">Pattern</label><select id="ed-art" className="input" value={bg.art} onChange={(e) => set({ background: { ...bg, art: e.target.value as typeof bg.art } })}>{DESIGNED_ART.map((a) => <option key={a} value={a}>{a[0].toUpperCase() + a.slice(1)}</option>)}</select></div>
              <button type="button" className="btn btn-secondary" onClick={() => set({ background: { ...bg, seed: Math.floor(Math.random() * 100000) } })}>Shuffle shapes</button>
            </>
          )}
        </fieldset>

        <fieldset style={box}>
          <legend className="tg-lbl">Words</legend>
          <div style={row}><span className="tg-lbl">Words on the image (up to 5)</span>
            {[0, 1, 2].map((i) => (i <= spec.hook.length ? <input key={i} className="input" aria-label={`Line ${i + 1}`} maxLength={24} value={spec.hook[i] ?? ""} placeholder={i === 0 ? "Main words" : "Another line (optional)"} onChange={(e) => setHookLine(i, e.target.value)} /> : null))}
          </div>
          <div style={row}><label className="tg-lbl" htmlFor="ed-hl">Highlighted word</label>
            <select id="ed-hl" className="input" value={spec.highlight} onChange={(e) => set({ highlight: e.target.value })}><option value="">None</option>{[...new Set(words)].map((w) => <option key={w} value={w}>{w}</option>)}</select>
          </div>
          <div style={row}><label className="tg-lbl" htmlFor="ed-em">Highlight style</label>
            <select id="ed-em" className="input" value={spec.emphasis} onChange={(e) => set({ emphasis: e.target.value as Emphasis })}><option value="box">Coloured box</option><option value="underline">Underline</option><option value="none">None</option></select>
          </div>
          <div style={row}><label className="tg-lbl" htmlFor="ed-font">Font</label>
            <select id="ed-font" className="input" value={spec.font} onChange={(e) => set({ font: e.target.value as ThumbnailSpec["font"] })}>{FONT_KEYS.map((f) => <option key={f} value={f}>{f[0].toUpperCase() + f.slice(1)}</option>)}</select>
          </div>
          <div style={row}><label className="tg-lbl" htmlFor="ed-size">Text size</label>
            <input id="ed-size" type="range" min={0.5} max={1.2} step={0.05} value={spec.text.scale} onChange={(e) => set({ text: { ...spec.text, scale: Number(e.target.value) } })} /></div>
          <div style={row}><label className="tg-lbl" htmlFor="ed-stroke">Outline thickness</label>
            <input id="ed-stroke" type="range" min={0} max={20} step={1} value={spec.text.strokeWidth} onChange={(e) => set({ text: { ...spec.text, strokeWidth: Number(e.target.value) } })} /></div>
          <label style={{ display: "flex", gap: 8, alignItems: "center", fontSize: "0.84rem", marginBottom: "0.5rem" }}><input type="checkbox" checked={spec.text.upper} onChange={(e) => set({ text: { ...spec.text, upper: e.target.checked } })} /> Capital letters</label>
          <label style={{ display: "flex", gap: 8, alignItems: "center", fontSize: "0.84rem", marginBottom: "0.5rem" }}><input type="checkbox" checked={spec.text.shadow} onChange={(e) => set({ text: { ...spec.text, shadow: e.target.checked } })} /> Shadow</label>
          <div style={row}><span className="tg-lbl">Text colour</span><input type="color" aria-label="Text colour" value={spec.palette.text} onChange={(e) => set({ palette: { ...spec.palette, text: e.target.value.toUpperCase() } })} /></div>
        </fieldset>

        <fieldset style={box}>
          <legend className="tg-lbl">Layout and colours</legend>
          <div style={row}>
            <span className="tg-lbl" id="ed-aspect-l">Aspect ratio</span>
            <div role="group" aria-labelledby="ed-aspect-l" style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              {ASPECT_KEYS.map((k) => <button key={k} type="button" title={`${ASPECTS[k].name}: ${ASPECTS[k].use} (${ASPECTS[k].w} × ${ASPECTS[k].h})`} aria-pressed={(spec.aspect ?? "16:9") === k} className={(spec.aspect ?? "16:9") === k ? "btn btn-primary" : "btn btn-secondary"} onClick={() => set({ aspect: k === "16:9" ? undefined : (k as AspectKey) })}>{k}</button>)}
            </div>
            <span style={{ fontSize: "0.74rem", color: "var(--text-secondary)" }}>{ASPECTS[spec.aspect ?? "16:9"].name}: {ASPECTS[spec.aspect ?? "16:9"].use}. Downloads are {dims.w} × {dims.h}.</span>
          </div>
          <div style={row}><label className="tg-lbl" htmlFor="ed-layout">Layout</label>
            <select id="ed-layout" className="input" value={spec.layout} onChange={(e) => { const k = e.target.value as ThumbnailSpec["layout"]; set({ layout: k, text: { ...spec.text, align: LAYOUTS[k].align }, face: faceOk && LAYOUTS[k].face ? (spec.face ?? { src: brief.faceImage, scale: 1, offsetY: 0 }) : undefined }); }}>
              {LAYOUT_KEYS.filter((k) => faceOk || !LAYOUTS[k].needsFace).map((k) => <option key={k} value={k}>{LAYOUTS[k].name}</option>)}
            </select>
          </div>
          <div style={row}>
            <span className="tg-lbl" id="ed-theme-l">Colour theme</span>
            <div role="group" aria-labelledby="ed-theme-l" style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              {COLOUR_THEMES.map((t) => {
                const on = inTheme(spec, t.key);
                return <button key={t.key} type="button" title={t.name} aria-label={`${t.name} colours`} aria-pressed={on} onClick={() => onChange(applyTheme(spec, t.key))}
                  style={{ width: 30, height: 30, borderRadius: "50%", padding: 0, cursor: "pointer", border: on ? "3px solid var(--accent)" : "2px solid var(--border)", background: `linear-gradient(135deg, ${t.palette.bg1} 0 45%, ${t.palette.bg2} 45% 70%, ${t.palette.accent} 70%)` }} />;
              })}
            </div>
          </div>
          <div style={row}><label className="tg-lbl" htmlFor="ed-pal">Colours</label>
            <select id="ed-pal" className="input" value={spec.paletteKey} onChange={(e) => palettePick(e.target.value as PaletteKey)}>
              {PALETTE_KEYS.filter((k) => k !== "brand" || brief.brandKit).map((k) => <option key={k} value={k}>{k === "brand" ? "My brand" : k[0].toUpperCase() + k.slice(1)}</option>)}
            </select>
            <div aria-hidden style={{ display: "flex", gap: 4 }}>{Object.values(spec.paletteKey === "brand" ? spec.palette : PALETTES[spec.paletteKey as Exclude<PaletteKey, "brand">] ?? spec.palette).map((c, i) => <span key={i} style={{ width: 18, height: 18, borderRadius: 4, background: c, border: "1px solid var(--border)" }} />)}</div>
          </div>
          {spec.face ? (
            <>
              <div style={row}><label className="tg-lbl" htmlFor="ed-fs">Face size</label><input id="ed-fs" type="range" min={0.6} max={1.4} step={0.05} value={spec.face.scale} onChange={(e) => set({ face: { ...spec.face!, scale: Number(e.target.value) } })} /></div>
              <div style={row}><label className="tg-lbl" htmlFor="ed-fy">Face up / down</label><input id="ed-fy" type="range" min={-0.3} max={0.3} step={0.02} value={spec.face.offsetY} onChange={(e) => set({ face: { ...spec.face!, offsetY: Number(e.target.value) } })} /></div>
            </>
          ) : null}
        </fieldset>

        <fieldset style={{ ...box, marginBottom: 0 }}>
          <legend className="tg-lbl">Badges (keep it to one)</legend>
          {spec.badges.map((b, i) => (
            <div key={i} style={{ display: "flex", gap: 6, alignItems: "center", marginBottom: 6, flexWrap: "wrap", outline: selected?.kind === "badge" && selected.index === i ? "2px solid var(--accent)" : undefined, borderRadius: 6, padding: 2 }}>
              <button type="button" className="btn btn-ghost" style={{ width: 62, fontWeight: 700, fontSize: "0.78rem" }} onClick={() => setSelected({ kind: "badge", index: i })}>{BADGES.find(([k]) => k === b.kind)?.[1]}</button>
              {b.kind === "number" || b.kind === "label" ? <input className="input" aria-label="Badge text" maxLength={12} style={{ width: 100 }} value={b.text} onChange={(e) => setBadge(i, { text: e.target.value })} /> : null}
              <input type="range" aria-label="Badge size" min={0.5} max={2.5} step={0.1} value={b.scale} onChange={(e) => setBadge(i, { scale: Number(e.target.value) })} style={{ width: 100 }} />
              <button type="button" className="btn btn-ghost" aria-label="Remove badge" onClick={() => remove({ kind: "badge", index: i })}>✕</button>
            </div>
          ))}
          {spec.badges.length < 3 ? <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>{BADGES.map(([k, n]) => <button key={k} type="button" className="btn btn-secondary" onClick={() => set({ badges: [...spec.badges, { kind: k, text: k === "number" ? "1" : k === "label" ? "WATCH" : "", x: 0.5, y: 0.5, scale: 1 }] })}>+ {n}</button>)}</div> : null}
        </fieldset>
      </aside>
    </div>,
    document.body,
  );
}
