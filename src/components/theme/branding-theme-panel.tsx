"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { buildTheme, safeHex, themeCss } from "@/lib/theme/engine";
import { ACCENT_PRESETS, DEFAULT_ACCENT, SCHEMES, schemeById, type Scheme } from "@/lib/theme/schemes";
import type { ThemeConfig, ThemeState, ThemeVersion } from "@/lib/theme/store";
import { previewTheme } from "./theme-sync";
import { confirmDialog } from "@/components/ui/dialogs";

type Filter = "all" | "dark" | "light";
const AURORA: { key: ThemeConfig["aurora"]; label: string }[] = [{ key: "off", label: "Off" }, { key: "subtle", label: "Subtle" }, { key: "normal", label: "Normal" }];
const DEFAULT: ThemeConfig = { mode: "fixed", scheme: "midnight", dark: "midnight", light: "pure-white", accent: DEFAULT_ACCENT, aurora: "off" };
const pick = (id: string, fb: string): Scheme => schemeById(id) ?? schemeById(fb) ?? SCHEMES[0];

const chip = (on: boolean): React.CSSProperties => ({ padding: "0.35rem 0.85rem", borderRadius: 999, fontSize: "0.78rem", fontWeight: 700, cursor: "pointer", background: "transparent", color: "var(--text-primary)", border: on ? "2px solid var(--text-primary)" : "1px solid var(--border)" });

/** Admin Settings → Branding: dashboard colour scheme + accent for every console. Admin accounts only (renders nothing for anyone else). */
export function BrandingThemePanel() {
  const [state, setState] = useState<ThemeState | null>(null);
  const [cfg, setCfg] = useState<ThemeConfig>(DEFAULT);
  const [filter, setFilter] = useState<Filter>("all");
  const [hex, setHex] = useState(DEFAULT_ACCENT);
  const [previewing, setPreviewing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/control/theme", { cache: "no-store" });
      if (!res.ok) return;
      const j = (await res.json()) as { state: ThemeState };
      setState(j.state);
      const base = j.state.draft ?? j.state.published ?? DEFAULT;
      setCfg(base); setHex(base.accent);
    } catch { /* not an admin, or offline */ }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const css = useMemo(() => themeCss({ mode: cfg.mode, scheme: pick(cfg.scheme, "midnight"), dark: pick(cfg.dark, "midnight"), light: pick(cfg.light, "pure-white"), accent: cfg.accent, aurora: cfg.aurora }).css, [cfg]);
  const built = useMemo(() => buildTheme(pick(cfg.mode === "system" ? cfg.dark : cfg.scheme, "midnight"), cfg.accent, cfg.aurora), [cfg]);
  const failing = built.report.filter((r) => !r.pass);

  useEffect(() => { if (previewing) previewTheme(css); return () => { if (previewing) previewTheme(null); }; }, [previewing, css]);

  if (!state) return null;
  const dirty = JSON.stringify(cfg) !== JSON.stringify(state.published ?? DEFAULT);

  const post = async (body: Record<string, unknown>, ok: string) => {
    setBusy(true); setMsg("");
    try {
      const res = await fetch("/api/control/theme", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const j = (await res.json()) as { ok?: boolean; error?: string; state?: ThemeState };
      if (!res.ok || !j.state) { setMsg(j.error ?? "Could not save."); return; }
      setState(j.state);
      const base = j.state.draft ?? j.state.published ?? DEFAULT;
      setCfg(base); setHex(base.accent); setMsg(ok); setPreviewing(false);
    } catch { setMsg("Could not reach the server."); } finally { setBusy(false); }
  };

  const setAccent = (v: string) => { setHex(v); const h = safeHex(v); if (h) setCfg((c) => ({ ...c, accent: h })); };
  const shown = SCHEMES.filter((s) => filter === "all" || s.mode === filter);
  const surprise = () => { const s = SCHEMES[Math.floor(Math.random() * SCHEMES.length)]; const a = ACCENT_PRESETS[Math.floor(Math.random() * 9)]; setCfg((c) => ({ ...c, scheme: s.id, accent: a.hex })); setHex(a.hex); };

  return (
    <div id="dashboard-scheme" style={{ marginBottom: "1.25rem", paddingTop: "1rem", borderTop: "1px solid var(--border)" }}>
      <h3 style={{ fontSize: "0.9rem", fontWeight: 700, margin: "0 0 0.25rem" }}>Dashboard colour scheme <span style={{ fontSize: "0.65rem", color: "var(--text-muted)", fontWeight: 600 }}>· all consoles</span></h3>
      <p style={{ fontSize: "0.72rem", color: "var(--text-muted)", margin: "0 0 0.75rem" }}>Pick the background scheme and accent for every dashboard. Try it on your own screen first; nothing changes for anyone else until you press Publish. Light schemes are in beta.</p>

      <div role="group" aria-label="Scheme filter" style={{ display: "flex", gap: "0.4rem", marginBottom: "0.6rem", flexWrap: "wrap" }}>
        {(["all", "dark", "light"] as Filter[]).map((f) => <button key={f} type="button" aria-pressed={filter === f} style={chip(filter === f)} onClick={() => setFilter(f)}>{f === "all" ? "All" : f === "dark" ? "Dark" : "Light"}</button>)}
        <button type="button" style={chip(false)} onClick={surprise}>Surprise me</button>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(120px,1fr))", gap: "0.6rem", marginBottom: "0.9rem" }}>
        {shown.map((s) => {
          const on = (cfg.mode === "system" ? (s.mode === "dark" ? cfg.dark : cfg.light) : cfg.scheme) === s.id;
          return (
            <button key={s.id} type="button" aria-pressed={on} aria-label={`${s.name} (${s.mode})`}
              onClick={() => setCfg((c) => c.mode === "system" ? (s.mode === "dark" ? { ...c, dark: s.id } : { ...c, light: s.id }) : { ...c, scheme: s.id })}
              style={{ padding: 0, borderRadius: 10, overflow: "hidden", cursor: "pointer", background: s.base, border: on ? "2px solid var(--accent)" : `1px solid ${s.border}`, textAlign: "left" }}>
              <div style={{ display: "flex", gap: 4, padding: 6, height: 54 }}>
                <span style={{ width: 14, background: s.panel, borderRadius: 3, border: `1px solid ${s.border}` }} />
                <span style={{ flex: 1, display: "grid", gap: 4 }}>
                  <span style={{ background: s.panel, borderRadius: 3, border: `1px solid ${s.border}` }} />
                  <span style={{ height: 8, background: cfg.accent, borderRadius: 3, width: "50%" }} />
                </span>
              </div>
              <div style={{ padding: "0.3rem 0.5rem", fontSize: "0.72rem", fontWeight: 700, color: s.text, background: s.panel }}>{s.name}</div>
            </button>
          );
        })}
      </div>

      <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", alignItems: "center", marginBottom: "0.9rem" }}>
        <span style={{ fontSize: "0.78rem", fontWeight: 700 }}>Accent</span>
        {ACCENT_PRESETS.map((a) => (
          <button key={a.key} type="button" title={a.name} aria-label={a.name} aria-pressed={cfg.accent === a.hex} onClick={() => setAccent(a.hex)}
            style={{ width: 28, height: 28, borderRadius: "50%", background: a.hex, cursor: "pointer", padding: 0, border: "1px solid var(--border)", outline: cfg.accent === a.hex ? "3px solid var(--text-primary)" : "none", outlineOffset: 2 }} />
        ))}
        <input className="input" value={hex} maxLength={7} aria-label="Accent, #RRGGBB" style={{ width: 96 }} onChange={(e) => setAccent(e.target.value)} />
      </div>

      <div style={{ display: "flex", gap: "1.25rem", flexWrap: "wrap", marginBottom: "0.9rem", alignItems: "center" }}>
        <div role="group" aria-label="Aurora" style={{ display: "flex", gap: "0.4rem", alignItems: "center" }}>
          <span style={{ fontSize: "0.78rem", fontWeight: 700 }}>Aurora</span>
          {AURORA.map((a) => <button key={a.key} type="button" aria-pressed={cfg.aurora === a.key} style={chip(cfg.aurora === a.key)} onClick={() => setCfg((c) => ({ ...c, aurora: a.key }))}>{a.label}</button>)}
        </div>
        <div role="group" aria-label="Mode" style={{ display: "flex", gap: "0.4rem", alignItems: "center" }}>
          <span style={{ fontSize: "0.78rem", fontWeight: 700 }}>Mode</span>
          <button type="button" aria-pressed={cfg.mode === "fixed"} style={chip(cfg.mode === "fixed")} onClick={() => setCfg((c) => ({ ...c, mode: "fixed" }))}>Fixed</button>
          <button type="button" aria-pressed={cfg.mode === "system"} style={chip(cfg.mode === "system")} onClick={() => setCfg((c) => ({ ...c, mode: "system" }))}>Follow system</button>
        </div>
      </div>

      {built.adjusted.length > 0 ? <p style={{ fontSize: "0.72rem", color: "var(--warning, #EAB308)", margin: "0 0 0.5rem" }}>Adjusted for readability: {built.adjusted.join(" ")}</p> : null}
      {failing.length > 0 ? <p role="alert" style={{ fontSize: "0.72rem", color: "var(--danger, #EF4444)", margin: "0 0 0.5rem" }}>Not readable enough to publish: {failing.map((f) => `${f.name} (${f.ratio.toFixed(1)}:1)`).join(", ")}.</p> : null}

      <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", marginBottom: "0.5rem" }}>
        <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => setPreviewing((p) => !p)}>{previewing ? "Stop preview" : "Preview on my dashboard"}</button>
        <button type="button" className="btn btn-primary" disabled={busy || failing.length > 0 || !dirty} onClick={() => post({ action: "publish", config: cfg, note: "Published from Branding" }, "Published. Open dashboards pick it up within a minute.")}>Publish</button>
        <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => post({ action: "draft", config: cfg }, "Draft saved.")}>Save draft</button>
        <button type="button" className="btn btn-secondary" disabled={busy || !state.draft} onClick={() => post({ action: "discard" }, "Draft discarded.")}>Discard draft</button>
        <button type="button" className="btn btn-secondary" disabled={busy} onClick={async () => { if ((await confirmDialog("Reset every dashboard to Midnight with the pink accent?"))) void post({ action: "reset", note: "Reset" }, "Reset to Midnight + pink."); }}>Reset to default</button>
      </div>
      {msg ? <p role="status" style={{ fontSize: "0.75rem", margin: "0 0 0.5rem" }}>{msg}</p> : null}

      {state.versions.length > 0 ? (
        <details style={{ marginTop: "0.5rem" }}>
          <summary style={{ fontSize: "0.78rem", fontWeight: 700, cursor: "pointer" }}>Version history ({state.versions.length})</summary>
          <ul style={{ listStyle: "none", padding: 0, margin: "0.5rem 0 0", display: "grid", gap: "0.35rem" }}>
            {state.versions.map((v: ThemeVersion) => (
              <li key={v.id} style={{ display: "flex", alignItems: "center", gap: "0.6rem", fontSize: "0.74rem" }}>
                <span style={{ width: 14, height: 14, borderRadius: "50%", background: v.config.accent, border: "1px solid var(--border)" }} />
                <span style={{ flex: 1 }}>{pick(v.config.scheme, "midnight").name} · {new Date(v.at).toLocaleString()} · {v.by}{v.note ? ` · ${v.note}` : ""}</span>
                <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => post({ action: "rollback", versionId: v.id }, "Rolled back.")}>Restore</button>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </div>
  );
}
