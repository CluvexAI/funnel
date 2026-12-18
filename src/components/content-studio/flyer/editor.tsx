// The editor for one design: a live preview (the same SVG the server exports), a phone-size preview, layer controls, the quality report, and the export,
// attach and "make it again" actions. Saving re-checks quality, so the report always matches what is on screen.

"use client";

import { useMemo, useState } from "react";
import { toast } from "@/components/pipeline/ui";
import { flyerToSvg } from "@/lib/content-studio/flyer/render-svg";
import { ASPECTS, EXPORT_PRESETS, type ExportFormat, type FlyerAspect, type FlyerProject, type FlyerSpec, type FlyerVariant, type Layer, type TextLayer } from "@/lib/content-studio/flyer/types";
import type { GoogleCheck } from "@/lib/content-studio/flyer/export";
import { attachVariant, checkVariant, deleteVariant, duplicateVariant, exportVariant, newKey, restyleVariant, saveVariant, starVariant, zipUrl } from "./api";
import { QualityPanel } from "./quality-panel";

const label = (l: Layer): string => (l.kind === "text" ? `${l.role}: ${l.text.slice(0, 22)}` : l.kind === "shape" ? "Shape" : l.kind === "image" ? "Picture" : l.kind === "logo" ? "Logo" : "Background");
const ASPECT_NAME: Record<FlyerAspect, string> = { landscape: "Landscape", square: "Square", portrait: "Portrait" };

export function Preview({ spec, width }: { spec: FlyerSpec; width?: number }) {
  const html = useMemo(() => flyerToSvg(spec, { responsive: true, idPrefix: width ? `p${width}` : "e" }), [spec, width]);
  const { w, h } = ASPECTS[spec.aspect];
  return <div style={{ width: width ?? "100%", aspectRatio: `${w} / ${h}`, borderRadius: 8, overflow: "hidden", background: "#fff" }} dangerouslySetInnerHTML={{ __html: html }} />;
}

export function Editor({ portalId, flyer, variant, onFlyer, onClose }: { portalId: string; flyer: FlyerProject; variant: FlyerVariant; onFlyer: (f: FlyerProject) => void; onClose: () => void }) {
  const [spec, setSpec] = useState<FlyerSpec>(variant.spec);
  const [pick, setPick] = useState<string>(() => variant.spec.layers.find((l) => l.kind === "text" && l.role === "headline")?.id ?? variant.spec.layers[0]?.id ?? "");
  const [busy, setBusy] = useState("");
  const [preset, setPreset] = useState<string>(variant.spec.aspect === "landscape" ? "landscape" : variant.spec.aspect);
  const [format, setFormat] = useState<ExportFormat>("jpg");
  const [exported, setExported] = useState<{ url: string; bytes: number; width: number; height: number; google: GoogleCheck } | null>(null);
  const dirty = JSON.stringify(spec) !== JSON.stringify(variant.spec);
  const layer = spec.layers.find((l) => l.id === pick);
  const edit = (patch: Partial<Layer>) => setSpec((s) => ({ ...s, layers: s.layers.map((l) => (l.id === pick ? ({ ...l, ...patch } as Layer) : l)) }));
  const run = async (name: string, fn: () => Promise<void>) => { setBusy(name); try { await fn(); } catch (e) { toast(e instanceof Error ? e.message : "Something went wrong.", "error"); } finally { setBusy(""); } };

  const save = () => run("save", async () => { const r = await saveVariant(portalId, flyer.id, variant.id, spec, flyer.rev); onFlyer(r.flyer); toast("Saved and checked.", "success"); });
  const attach = () => run("attach", async () => { if (dirty) throw new Error("Save your changes first."); const r = await attachVariant(portalId, flyer.id, variant.id); onFlyer(r.flyer); toast(r.created ? "Added to a new Google Business post draft. Find it in Drafts & Approvals." : "Attached.", "success"); });
  const doExport = () => run("export", async () => { if (dirty) throw new Error("Save your changes first."); const r = await exportVariant(portalId, flyer.id, variant.id, { preset, format }); onFlyer(r.flyer); setExported({ ...r.file, google: r.google }); });
  const again = (o: { aspect?: FlyerAspect; newBackground?: boolean }) => run("again", async () => { const r = await restyleVariant(portalId, flyer.id, variant.id, { ...o, key: newKey() }); onFlyer(r.flyer); toast("A new design was added to the list.", "success"); });

  return (
    <div style={{ display: "grid", gap: 12, gridTemplateColumns: "repeat(auto-fit,minmax(320px,1fr))" }}>
      <div style={{ display: "grid", gap: 10, alignContent: "start" }}>
        <Preview spec={spec} />
        <div style={{ display: "flex", gap: 12, alignItems: "flex-end" }}>
          <div><div style={{ fontSize: 11, opacity: 0.7, marginBottom: 4 }}>On a phone</div><div style={{ padding: 4, border: "2px solid #444", borderRadius: 12 }}><Preview spec={spec} width={150} /></div></div>
          <div style={{ fontSize: 12, opacity: 0.75, flex: 1 }}>{variant.note || "Check that the offer is still readable at this size."}</div>
        </div>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          <button className="btn-primary" disabled={!dirty || busy !== ""} onClick={save}>{busy === "save" ? "Saving…" : "Save changes"}</button>
          <button className="btn-ghost" disabled={!dirty} onClick={() => setSpec(variant.spec)}>Undo changes</button>
          <button className="btn-ghost" onClick={() => run("star", async () => onFlyer((await starVariant(portalId, flyer.id, variant.id, !variant.favourite)).flyer))}>{variant.favourite ? "★ Starred" : "☆ Star"}</button>
          <button className="btn-ghost" onClick={() => run("dup", async () => { onFlyer((await duplicateVariant(portalId, flyer.id, variant.id)).flyer); toast("Duplicated.", "success"); })}>Duplicate</button>
          <button className="btn-ghost" onClick={() => { if (window.confirm("Delete this design?")) run("del", async () => { onFlyer((await deleteVariant(portalId, flyer.id, variant.id)).flyer); onClose(); }); }}>Delete</button>
          <button className="btn-ghost" onClick={onClose}>Close</button>
        </div>
        <div className="card" style={{ padding: 10, display: "grid", gap: 8 }}>
          <b style={{ fontSize: 13 }}>Make it again</b>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            <button className="btn-secondary" disabled={busy !== ""} onClick={() => again({ newBackground: true })}>New picture only</button>
            {(Object.keys(ASPECT_NAME) as FlyerAspect[]).filter((a) => a !== spec.aspect).map((a) => <button key={a} className="btn-secondary" disabled={busy !== ""} onClick={() => again({ aspect: a })}>As {ASPECT_NAME[a].toLowerCase()}</button>)}
          </div>
          <div style={{ fontSize: 11, opacity: 0.7 }}>This keeps the words and layout and adds a new design to the list. A new AI picture uses 1 credit. Manual edits are not carried over.</div>
        </div>
      </div>

      <div style={{ display: "grid", gap: 10, alignContent: "start" }}>
        <QualityPanel q={variant.quality} checking={busy === "check"} onCheck={() => run("check", async () => { if (dirty) throw new Error("Save your changes first."); onFlyer((await checkVariant(portalId, flyer.id, variant.id)).flyer); })} />
        <div className="card" style={{ padding: 10, display: "grid", gap: 8 }}>
          <b style={{ fontSize: 13 }}>Edit</b>
          <select className="input" value={pick} onChange={(e) => setPick(e.target.value)}>{spec.layers.map((l) => <option key={l.id} value={l.id}>{label(l)}{l.locked ? " (locked)" : ""}</option>)}</select>
          {layer && !layer.locked && (
            <div style={{ display: "grid", gap: 6, fontSize: 12 }}>
              {layer.kind === "text" && (<>
                <textarea className="input" rows={2} value={layer.text} maxLength={240} onChange={(e) => edit({ text: e.target.value } as Partial<TextLayer>)} />
                <label>Size {Math.round(layer.size)}<input type="range" min={12} max={200} value={layer.size} onChange={(e) => edit({ size: Number(e.target.value) } as Partial<TextLayer>)} /></label>
                <label>Colour <input type="color" value={layer.colour} onChange={(e) => edit({ colour: e.target.value } as Partial<TextLayer>)} /></label>
                <label>Outline {layer.stroke}<input type="range" min={0} max={8} value={layer.stroke} onChange={(e) => edit({ stroke: Number(e.target.value) } as Partial<TextLayer>)} /></label>
              </>)}
              {layer.kind === "shape" && <label>Colour <input type="color" value={layer.fill} onChange={(e) => edit({ fill: e.target.value } as Partial<Layer>)} /></label>}
              {layer.kind === "background" && <label>Darken the picture {Math.round(layer.darken * 100)}%<input type="range" min={0} max={90} value={layer.darken * 100} onChange={(e) => edit({ darken: Number(e.target.value) / 100 } as Partial<Layer>)} /></label>}
              {layer.kind !== "background" && (<>
                <label>Left {Math.round(layer.x * 100)}%<input type="range" min={0} max={100} value={layer.x * 100} onChange={(e) => edit({ x: Number(e.target.value) / 100 })} /></label>
                <label>Top {Math.round(layer.y * 100)}%<input type="range" min={0} max={100} value={layer.y * 100} onChange={(e) => edit({ y: Number(e.target.value) / 100 })} /></label>
                <label>Width {Math.round(layer.w * 100)}%<input type="range" min={5} max={100} value={layer.w * 100} onChange={(e) => edit({ w: Number(e.target.value) / 100 })} /></label>
              </>)}
            </div>
          )}
          {layer?.locked && <div style={{ fontSize: 12, opacity: 0.75 }}>This part is locked.</div>}
        </div>
        <div className="card" style={{ padding: 10, display: "grid", gap: 8 }}>
          <b style={{ fontSize: 13 }}>Download or use</b>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            <select className="input" style={{ width: "auto" }} value={preset} onChange={(e) => setPreset(e.target.value)}>{EXPORT_PRESETS.map((p) => <option key={p.id} value={p.id} disabled={p.aspect !== spec.aspect}>{p.name}</option>)}</select>
            <select className="input" style={{ width: "auto" }} value={format} onChange={(e) => setFormat(e.target.value as ExportFormat)}><option value="jpg">JPG</option><option value="png">PNG</option><option value="webp">WebP</option></select>
            <button className="btn-secondary" disabled={busy !== ""} onClick={doExport}>{busy === "export" ? "Making…" : "Export"}</button>
            <a className="btn-ghost" href="#zip" onClick={(e) => { e.preventDefault(); run("zip", async () => { const r = await fetch(zipUrl(portalId, flyer.id), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ format }) }); if (!r.ok) throw new Error("The zip could not be made."); const url = URL.createObjectURL(await r.blob()); const a = document.createElement("a"); a.href = url; a.download = "flyers.zip"; a.click(); URL.revokeObjectURL(url); }); }}>All designs (.zip)</a>
          </div>
          {exported && (
            <div style={{ fontSize: 12, display: "grid", gap: 4 }}>
              <a href={exported.url} target="_blank" rel="noreferrer">Open the file ({exported.width}×{exported.height}, {Math.round(exported.bytes / 1024)} KB)</a>
              <div style={{ color: exported.google.attachable ? "#16a34a" : "#dc2626" }}>{exported.google.attachable ? "Google Business accepts this file." : "Google Business will not accept this file."} {exported.google.problems.join(" ")}</div>
            </div>
          )}
          <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
            <button className="btn-primary" disabled={busy !== ""} onClick={attach}>{busy === "attach" ? "Adding…" : "Add to a Google Business post"}</button>
            {variant.attachedTo && <span className="badge">On a post draft</span>}
          </div>
          <div style={{ fontSize: 11, opacity: 0.7 }}>The post is a draft. Nothing is published until you approve and schedule it in Drafts &amp; Approvals. Exports are saved in the media library.</div>
        </div>
      </div>
    </div>
  );
}
