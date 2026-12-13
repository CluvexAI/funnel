"use client";

// Quick Studio > Image to video: add one picture or several, say how they should move, and make one clip from each. With several pictures the clips are either
// joined into one video or kept as separate videos. The pictures are copied to Kie AI as they are added (free). The clips are made by the Long video machinery
// (a few at a time, refunds, retry), so the result shows in the list below this form. Nothing is charged until "Make" is pressed.

import { useEffect, useRef, useState } from "react";
import type { LongProject } from "./long-video";

export interface ImageModel { id: string; label: string; provider: string; durations: number[]; resolutions: string[]; note?: string }
export interface ImagesConfig { models: ImageModel[]; defaultModel: string; maxImages: number; maxBytes: number; clipPrice: number }
interface Pic { key: string; name: string; preview: string; state: "uploading" | "ready" | "error"; ref?: string; error?: string; prompt: string }

const card: React.CSSProperties = { background: "var(--bg-panel)", border: "1px solid var(--border)", borderRadius: 16, padding: "1rem 1.1rem" };
const muted: React.CSSProperties = { color: "var(--text-muted)", fontSize: "0.82rem", lineHeight: 1.5 };
const field: React.CSSProperties = { width: "100%", background: "var(--bg-hover, rgba(127,127,127,.12))", color: "inherit", border: "1px solid var(--border)", borderRadius: 10, padding: "0.55rem 0.7rem", font: "inherit" };

export function ImageForm({ config, credits, preview, onCreated }: { config: ImagesConfig; credits: number | null; preview?: boolean; onCreated: (p: LongProject) => void }) {
  const [pics, setPics] = useState<Pic[]>([]);
  const [prompt, setPrompt] = useState("");
  const [model, setModel] = useState(config.defaultModel);
  const [seconds, setSeconds] = useState(5);
  const [join, setJoin] = useState(true);
  const [aspect, setAspect] = useState("16:9");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const previews = useRef<string[]>([]);
  useEffect(() => () => { for (const u of previews.current) URL.revokeObjectURL(u); }, []);

  const info = config.models.find((m) => m.id === model) ?? config.models[0];
  const ready = pics.filter((p) => p.state === "ready");
  const uploading = pics.some((p) => p.state === "uploading");
  const cost = ready.length * config.clipPrice;

  async function upload(file: File, key: string) {
    const body = new FormData();
    body.append("file", file);
    try {
      const res = await fetch("/api/ai-video/quick/images", { method: "POST", body });
      const data = (await res.json().catch(() => ({}))) as { image?: { ref: string }; error?: string };
      setPics((all) => all.map((p) => (p.key === key ? (res.ok && data.image ? { ...p, state: "ready", ref: data.image.ref } : { ...p, state: "error", error: data.error ?? "Could not add this picture." }) : p)));
    } catch { setPics((all) => all.map((p) => (p.key === key ? { ...p, state: "error", error: "Could not add this picture. Try again." } : p))); }
  }

  function add(list: FileList | File[]) {
    setError("");
    const room = config.maxImages - pics.length;
    const files = Array.from(list).filter((f) => f.type.startsWith("image/"));
    if (files.length < Array.from(list).length) setError("Only PNG, JPG and WebP pictures can be used.");
    if (files.length > room) setError(`At most ${config.maxImages} pictures at a time.`);
    for (const f of files.slice(0, Math.max(0, room))) {
      const key = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
      const url = URL.createObjectURL(f);
      previews.current.push(url);
      if (f.size > config.maxBytes) { setPics((all) => [...all, { key, name: f.name, preview: url, state: "error", error: "Over 10 MB.", prompt: "" }]); continue; }
      setPics((all) => [...all, { key, name: f.name, preview: url, state: "uploading", prompt: "" }]);
      if (!preview) void upload(f, key);
    }
  }

  async function make() {
    setBusy(true); setError("");
    try {
      const res = await fetch("/api/ai-video/quick/long", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "images", images: ready.map((p) => ({ ref: p.ref, prompt: p.prompt })), prompt, seconds, model, join: ready.length > 1 && join, aspect }),
      });
      const data = (await res.json().catch(() => ({}))) as { project?: LongProject; error?: string };
      if (!res.ok || !data.project) { setError(data.error ?? "Could not start. Try again."); return; }
      onCreated(data.project);
      setPics([]); setPrompt("");
    } catch { setError("Could not start. Try again."); } finally { setBusy(false); }
  }

  return (
    <div style={{ ...card, display: "grid", gap: "0.8rem" }}>
      <div
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => { e.preventDefault(); add(e.dataTransfer.files); }}
        style={{ border: "1px dashed var(--border)", borderRadius: 12, padding: "0.9rem", display: "grid", gap: 6, textAlign: "center" }}
      >
        <span style={muted}>Drop pictures here, or choose them. PNG, JPG or WebP, up to 10 MB each, up to {config.maxImages} pictures.</span>
        <label>
          <input type="file" accept="image/png,image/jpeg,image/webp" multiple style={{ display: "none" }} onChange={(e) => { if (e.target.files) add(e.target.files); e.target.value = ""; }} />
          <span className="btn-secondary" role="button" style={{ display: "inline-block", cursor: "pointer" }}>{pics.length ? "Add more pictures" : "Choose pictures"}</span>
        </label>
      </div>

      {pics.length ? (
        <div style={{ display: "grid", gap: "0.6rem", gridTemplateColumns: "repeat(auto-fill, minmax(150px, 1fr))" }}>
          {pics.map((p, n) => (
            <div key={p.key} style={{ display: "grid", gap: 4, alignContent: "start" }}>
              <div style={{ position: "relative", aspectRatio: "1 / 1", borderRadius: 10, overflow: "hidden", background: "var(--bg-hover, rgba(127,127,127,.12))" }}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={p.preview} alt={p.name} style={{ width: "100%", height: "100%", objectFit: "cover", opacity: p.state === "ready" ? 1 : 0.5 }} />
                <span style={{ position: "absolute", left: 6, top: 6, background: "rgba(0,0,0,.6)", color: "#fff", borderRadius: 6, padding: "1px 6px", fontSize: 11 }}>{n + 1}</span>
                <button type="button" aria-label={`Remove picture ${n + 1}`} onClick={() => setPics((all) => all.filter((x) => x.key !== p.key))} style={{ position: "absolute", right: 6, top: 6, background: "rgba(0,0,0,.6)", color: "#fff", border: 0, borderRadius: 6, cursor: "pointer", padding: "0 6px" }}>×</button>
              </div>
              <span style={muted}>{p.state === "uploading" ? "Adding…" : p.state === "error" ? <span role="alert" style={{ color: "var(--danger, #f87171)" }}>{p.error}</span> : "Ready"}</span>
              {p.state === "ready" ? <input value={p.prompt} maxLength={600} placeholder="How it moves (optional)" aria-label={`How picture ${n + 1} moves`} onChange={(e) => setPics((all) => all.map((x) => (x.key === p.key ? { ...x, prompt: e.target.value } : x)))} style={{ ...field, padding: "0.35rem 0.5rem", fontSize: "0.8rem" }} /> : null}
            </div>
          ))}
        </div>
      ) : null}

      <label style={{ display: "grid", gap: 4 }}>
        <span style={muted}>How should the pictures move? (used for every picture without its own note)</span>
        <textarea value={prompt} onChange={(e) => setPrompt(e.target.value)} maxLength={600} rows={2} style={{ ...field, resize: "vertical" }} placeholder="Slow push-in, the steam rises from the cup, soft morning light" />
      </label>

      <div style={{ display: "grid", gap: "0.7rem", gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))" }}>
        <label style={{ display: "grid", gap: 4 }}>
          <span style={muted}>Model</span>
          <select value={model} onChange={(e) => setModel(e.target.value)} style={field}>{config.models.map((m) => <option key={m.id} value={m.id}>{m.provider} · {m.label}</option>)}</select>
        </label>
        <label style={{ display: "grid", gap: 4 }}>
          <span style={muted}>Length of each clip</span>
          <select value={seconds} onChange={(e) => setSeconds(Number(e.target.value))} style={field}>{(info?.durations ?? [5]).map((d) => <option key={d} value={d}>{d} seconds</option>)}</select>
        </label>
        {ready.length > 1 ? (
          <div style={{ display: "grid", gap: 4 }}>
            <span style={muted}>With several pictures</span>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              <button type="button" aria-pressed={join} className={join ? "btn-primary" : "btn-secondary"} onClick={() => setJoin(true)}>One video from all</button>
              <button type="button" aria-pressed={!join} className={!join ? "btn-primary" : "btn-secondary"} onClick={() => setJoin(false)}>A video for each</button>
            </div>
          </div>
        ) : null}
        {ready.length > 1 && join ? (
          <div style={{ display: "grid", gap: 4 }}>
            <span style={muted}>Shape of the joined video</span>
            <div style={{ display: "flex", gap: 6 }}>{["16:9", "9:16", "1:1"].map((a) => <button key={a} type="button" aria-pressed={aspect === a} className={aspect === a ? "btn-primary" : "btn-secondary"} onClick={() => setAspect(a)}>{a}</button>)}</div>
          </div>
        ) : null}
      </div>
      {info?.note ? <p style={{ ...muted, margin: 0 }}>{info.note} Each clip follows the shape of its picture.</p> : null}

      {error ? <p role="alert" style={{ ...muted, margin: 0, color: "var(--danger, #f87171)" }}>{error}</p> : null}
      <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
        <button type="button" className="btn-primary" disabled={busy || uploading || ready.length === 0} onClick={() => void make()}>
          {busy ? "Starting…" : ready.length > 1 ? (join ? `Make one video from ${ready.length} pictures` : `Make ${ready.length} videos`) : "Make video"}
        </button>
        {credits !== null && ready.length ? <span style={muted}>{ready.length} clip{ready.length === 1 ? "" : "s"} · {cost} Build Credits{credits !== null ? ` (you have ${credits})` : ""}. Returned for a clip that fails.</span> : null}
        <span style={muted}>Clips take a few minutes each. Keep this page open.</span>
      </div>
    </div>
  );
}
