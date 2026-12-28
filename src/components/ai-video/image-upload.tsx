"use client";

// A picture upload box for AI Video Creation: drop pictures on it or press "Upload image", see each one as a small preview, and remove it. It only collects the files;
// the screen that uses it sends them. The browser's own "Choose file" button is hidden. Accepts JPG, PNG and WebP up to 10 MB each (the server checks again).

import { useEffect, useRef, useState } from "react";

const TYPES = ["image/png", "image/jpeg", "image/webp"];
const MAX_BYTES = 10 * 1024 * 1024;
const muted: React.CSSProperties = { color: "var(--text-muted)", fontSize: "0.82rem", lineHeight: 1.5 };

export function ImageUpload({ files, onChange, max = 1, label, hint, disabled }: { files: File[]; onChange: (f: File[]) => void; max?: number; label?: string; hint?: string; disabled?: boolean }) {
  const [error, setError] = useState("");
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const [previews, setPreviews] = useState<string[]>([]);
  useEffect(() => {
    const urls = files.map((f) => URL.createObjectURL(f));
    setPreviews(urls);
    return () => urls.forEach((u) => URL.revokeObjectURL(u));
  }, [files]);

  function add(list: FileList | File[]) {
    setError("");
    const all = Array.from(list);
    const ok = all.filter((f) => TYPES.includes(f.type) && f.size <= MAX_BYTES);
    if (ok.length < all.length) setError(all.some((f) => !TYPES.includes(f.type)) ? "Only JPG, PNG and WebP pictures can be used." : "Each picture must be under 10 MB.");
    const room = max - files.length;
    if (ok.length > room) setError(room <= 0 ? `You can add up to ${max} picture${max === 1 ? "" : "s"}. Remove one first.` : `You can add up to ${max} pictures. Only the first ${room} were added.`);
    const next = max === 1 ? ok.slice(0, 1) : [...files, ...ok.slice(0, Math.max(0, room))];
    if (next.length) onChange(next);
  }

  return (
    <div style={{ display: "grid", gap: 8 }}>
      <div
        onDragOver={(e) => { e.preventDefault(); if (!disabled) setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); if (!disabled) add(e.dataTransfer.files); }}
        style={{ border: `1px dashed ${over ? "var(--accent)" : "var(--border)"}`, background: over ? "var(--bg-hover, rgba(127,127,127,.12))" : "transparent", borderRadius: 12, padding: "1rem", display: "grid", gap: 8, justifyItems: "center", textAlign: "center" }}
      >
        <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ opacity: 0.7 }}><path d="M12 16V4" /><path d="m7 9 5-5 5 5" /><path d="M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3" /></svg>
        <span style={muted}>{label ?? "Drop an image here, or upload one."} JPG, PNG or WebP, up to 10 MB{max > 1 ? ` each, up to ${max} images` : ""}.</span>
        {hint ? <span style={muted}>{hint}</span> : null}
        <input ref={input} type="file" accept="image/png,image/jpeg,image/webp" multiple={max > 1} disabled={disabled} style={{ display: "none" }} onChange={(e) => { if (e.target.files) add(e.target.files); e.target.value = ""; }} />
        <button type="button" className="btn-secondary" disabled={disabled || (max > 1 && files.length >= max)} onClick={() => input.current?.click()}>{files.length ? (max > 1 ? "Add another image" : "Replace image") : "Upload image"}</button>
      </div>
      {previews.length ? (
        <div style={{ display: "grid", gap: "0.6rem", gridTemplateColumns: "repeat(auto-fill, minmax(110px, 1fr))" }}>
          {previews.map((src, n) => (
            <div key={`${files[n].name}${n}`} style={{ position: "relative", aspectRatio: "3 / 4", borderRadius: 10, overflow: "hidden", background: "var(--bg-hover, rgba(127,127,127,.12))" }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={src} alt={files[n].name} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
              {max > 1 ? <span style={{ position: "absolute", left: 6, top: 6, background: "rgba(0,0,0,.6)", color: "#fff", borderRadius: 6, padding: "1px 6px", fontSize: 11 }}>{n === 0 ? "Main" : n + 1}</span> : null}
              <button type="button" aria-label={`Remove ${files[n].name}`} disabled={disabled} onClick={() => onChange(files.filter((_, i) => i !== n))} style={{ position: "absolute", right: 6, top: 6, background: "rgba(0,0,0,.6)", color: "#fff", border: 0, borderRadius: 6, cursor: "pointer", padding: "0 6px" }}>×</button>
            </div>
          ))}
        </div>
      ) : null}
      {error ? <span role="alert" style={{ ...muted, color: "var(--danger, #f87171)" }}>{error}</span> : null}
    </div>
  );
}
