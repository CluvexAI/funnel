"use client";

import { useMemo, useState } from "react";
import { Modal } from "@/components/websites/modal";
import { applyTheme, inTheme } from "@/lib/thumbnails/colours";
import { COLOUR_THEMES } from "@/lib/thumbnails/presets";
import type { ThumbnailVariant } from "@/lib/thumbnails/types";
import { ThumbView } from "./thumb-view";

/** Colour variations: the same thumbnail in every colour theme, side by side. Tick the ones you like and add them to the project as new thumbnails (free). */
export function ColourDialog({ variant, onClose, onAdd }: { variant: ThumbnailVariant; onClose: () => void; onAdd: (themes: string[]) => Promise<string | null> }) {
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const options = useMemo(() => COLOUR_THEMES.map((t) => ({ t, spec: applyTheme(variant.spec, t.key), current: inTheme(variant.spec, t.key) })), [variant]);
  const free = options.filter((o) => !o.current).map((o) => o.t.key);
  const toggle = (k: string) => setPicked((p) => (p.includes(k) ? p.filter((x) => x !== k) : [...p, k]));

  async function add() {
    setBusy(true); setError("");
    const e = await onAdd(picked);
    setBusy(false);
    if (e) setError(e);
  }

  return (
    <Modal wide title="Colour variations" onClose={() => { if (!busy) onClose(); }} footer={<>
      <span style={{ marginRight: "auto", fontSize: "0.82rem", color: "var(--text-secondary)" }}>{picked.length} selected · free</span>
      <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => setPicked(picked.length === free.length ? [] : free)}>{picked.length === free.length ? "Clear" : "Select all"}</button>
      <button type="button" className="btn btn-secondary" disabled={busy} onClick={onClose}>Cancel</button>
      <button type="button" className="btn btn-primary" disabled={busy || !picked.length} onClick={() => void add()}>{busy ? "Adding…" : `Add ${picked.length || ""} thumbnail${picked.length === 1 ? "" : "s"}`}</button>
    </>}>
      <p style={{ margin: "0 0 0.8rem", fontSize: "0.85rem", color: "var(--text-secondary)" }}>The same words, layout and pictures in a different colour. Pick the colours you want to try.</p>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(min(210px,100%),1fr))", gap: "0.7rem" }}>
        {options.map(({ t, spec, current }) => (
          <button key={t.key} type="button" disabled={current} aria-pressed={picked.includes(t.key)} onClick={() => toggle(t.key)}
            style={{ padding: 6, textAlign: "left", cursor: current ? "default" : "pointer", color: "inherit", background: "var(--bg-panel)", border: `1px solid ${picked.includes(t.key) ? "var(--accent)" : "var(--border)"}`, boxShadow: picked.includes(t.key) ? "0 0 0 2px var(--accent)" : undefined, borderRadius: 12 }}>
            <div style={{ borderRadius: 8, overflow: "hidden" }}><ThumbView spec={spec} idPrefix={`cv-${t.key}`} label={`${t.name} version`} /></div>
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.78rem", marginTop: 4 }}><strong>{t.name}</strong><span style={{ color: "var(--text-muted)" }}>{current ? "Current" : picked.includes(t.key) ? "✓ Selected" : ""}</span></div>
          </button>
        ))}
      </div>
      {error ? <p role="alert" style={{ color: "var(--danger, #EF4444)", fontSize: "0.85rem", marginBottom: 0 }}>{error}</p> : null}
    </Modal>
  );
}
