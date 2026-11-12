// AI Ads — Ad Studio: the screen the Instant Ad Builder opens after "Create Ad". Left: a live ad preview (Facebook feed post / Google
// search result). Right: Ad Editor (Ad Copy, Headlines, Descriptions, Upload Media, Call To Action) and Ad Settings. The Claude AI Employee
// fills it from every earlier step; everything stays editable. Launch is handed back to the builder.

"use client";

import { useState } from "react";
import { createPortal } from "react-dom";
import type { ReactNode } from "react";
import { CTAS, IMAGE_THEMES, type AdImageSpec, type Cta } from "@/lib/ai-ads/create-ad";
import { fileToAdImage, renderAdSvg, svgToDataUrl } from "./ad-image";
import { GoogleGLogo } from "./google-connect-panel";
import type { Goal } from "./types";

export interface StudioValue {
  adCopies: string[]; // 3 slots
  headlines: string[]; // 3 slots
  descriptions: string[]; // 3 slots
  /** Which ad copy is published (Meta publishes one message). */
  copyUsed: number;
  cta: Cta;
  image: AdImageSpec;
  /** The owner's own picture (data URL) — replaces the generated image. */
  upload: string | null;
  goal: Goal;
  locations: string;
  ageMin: number;
  ageMax: number;
  utm: string;
}

const fieldStyle = {
  width: "100%",
  padding: "0.55rem 0.75rem",
  fontSize: "0.84rem",
  borderRadius: 8,
  border: "1px solid var(--border)",
  background: "var(--bg-elevated)",
  color: "var(--text-primary)",
} as const;

const GOAL_LABEL: Record<Goal, string> = { leads: "Leads", traffic: "Traffic", calls: "Calls", sales: "Sales" };

function Check({ ok }: { ok: boolean }) {
  return (
    <span aria-hidden="true" style={{ width: 20, height: 20, borderRadius: "50%", display: "inline-flex", alignItems: "center", justifyContent: "center", fontSize: "0.7rem", fontWeight: 900, flexShrink: 0, color: "#fff", background: ok ? "#22C55E" : "var(--bg-elevated)", border: ok ? "none" : "1px solid var(--border)" }}>
      {ok ? "✓" : ""}
    </span>
  );
}

function Section({ id, title, ok, open, onToggle, children }: { id: string; title: string; ok: boolean; open: boolean; onToggle: () => void; children: ReactNode }) {
  return (
    <div style={{ borderBottom: "1px solid var(--border)" }}>
      <button type="button" id={`ads-studio-sec-${id}`} aria-expanded={open} onClick={onToggle} style={{ display: "flex", alignItems: "center", gap: "0.65rem", width: "100%", textAlign: "left", background: "none", border: "none", cursor: "pointer", padding: "0.85rem 0.2rem", color: "var(--blue-600, var(--accent-light))", fontSize: "0.95rem", fontWeight: 600 }}>
        <Check ok={ok} />
        <span style={{ flex: 1 }}>{title}</span>
        <span aria-hidden="true" style={{ color: "var(--text-muted)", fontSize: "0.8rem" }}>{open ? "⌃" : "⌄"}</span>
      </button>
      {/* Collapsed sections stay in the DOM (just hidden) so their values are never lost. */}
      <div hidden={!open} style={{ padding: "0 0.2rem 1rem" }}>{children}</div>
    </div>
  );
}

// ─── Loading screens ─────────────────────────────────────────────────────────

const BUILD_MESSAGES = ["Hang on! We're building your ad masterpiece…", "Almost there… Optimizing your ad copy!"];

/** The "building your ad" waiting screen shown while the Claude AI Employee writes the ad. */
export function BuildingAd({ phase }: { phase: number }) {
  return (
    <div id="ads-building" role="status" aria-live="polite" style={{ minHeight: 280, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: "1.1rem", border: "1px solid var(--border)", borderRadius: 12, background: "var(--bg-elevated)" }}>
      <div style={{ fontSize: "0.95rem", color: "var(--text-primary)", textAlign: "center", padding: "0 1rem" }}>{BUILD_MESSAGES[Math.min(phase, BUILD_MESSAGES.length - 1)]}</div>
      <div style={{ display: "flex", gap: 10 }}>
        <span className="ads-dot" style={{ width: 14, height: 14, borderRadius: "50%", background: "var(--blue-600, #2851a3)", animation: "adsDot 1s infinite ease-in-out" }} />
        <span className="ads-dot" style={{ width: 14, height: 14, borderRadius: "50%", background: "#06b6d4", animation: "adsDot 1s infinite ease-in-out 0.25s" }} />
      </div>
      <style>{`@keyframes adsDot{0%,100%{transform:translateY(0);opacity:.55}50%{transform:translateY(-8px);opacity:1}}`}</style>
    </div>
  );
}

// ─── Previews ────────────────────────────────────────────────────────────────

type Kind = "copy" | "headline" | "description";
interface Selection { copy: number; headline: number; description: number }

const ring = (on: boolean): React.CSSProperties => (on ? { outline: "2px solid #FFB000", outlineOffset: 2, borderRadius: 4 } : {});

/** What the preview shows follows the box you click: the clicked copy / headline / description is the one displayed (and outlined). */
function FacebookPreview({ v, sel, kind, business, imageUrl, host }: { v: StudioValue; sel: Selection; kind: Kind | null; business: string; imageUrl: string; host: string }) {
  const copy = v.adCopies[sel.copy] ?? "";
  const headline = v.headlines[sel.headline] ?? "";
  const description = v.descriptions[sel.description] ?? "";
  const [expandedFor, setExpandedFor] = useState<number | null>(null);
  const expanded = expandedFor === sel.copy;
  const short = copy.length > 130 && !expanded ? `${copy.slice(0, 130).trimEnd()} …` : copy;
  return (
    <div style={{ background: "#fff", color: "#1c1e21", borderRadius: 10, overflow: "hidden", fontFamily: "system-ui, -apple-system, Segoe UI, Arial, sans-serif", boxShadow: "0 4px 16px rgba(0,0,0,0.25)" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "12px 14px" }}>
        <div aria-hidden="true" style={{ width: 40, height: 40, borderRadius: "50%", background: "#d8dadf" }} />
        <div style={{ flex: 1 }}>
          <div style={{ fontWeight: 700, fontSize: 14 }}>{business}</div>
          <div style={{ fontSize: 12, color: "#65676b" }}>Sponsored · 🌐</div>
        </div>
        <span style={{ color: "#65676b" }}>···</span>
      </div>
      <div id="ads-preview-copy" style={{ margin: "0 14px 10px", fontSize: 14, lineHeight: 1.4, whiteSpace: "pre-wrap", ...ring(kind === "copy") }}>
        {short || <span style={{ color: "#8a8d91" }}>Your ad copy appears here</span>}
        {copy.length > 130 && !expanded ? <button type="button" onClick={() => setExpandedFor(sel.copy)} style={{ background: "none", border: "none", color: "#65676b", cursor: "pointer", fontSize: 13, padding: 0, marginLeft: 6 }}>see more</button> : null}
      </div>
      {/* eslint-disable-next-line @next/next/no-img-element -- generated SVG / uploaded data URL */}
      <img src={imageUrl} alt="Ad preview" style={{ display: "block", width: "100%", aspectRatio: "1.91 / 1", objectFit: "cover", background: "#e4e6eb" }} />
      <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 14px", background: "#f0f2f5" }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 11, color: "#65676b", textTransform: "uppercase" }}>{host}</div>
          <div id="ads-preview-headline" style={{ fontSize: 15, fontWeight: 700, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", ...ring(kind === "headline") }}>{headline || <span style={{ color: "#8a8d91", fontWeight: 400 }}>Your headline</span>}</div>
          <div id="ads-preview-description" style={{ fontSize: 12, color: "#65676b", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", minHeight: 16, ...ring(kind === "description") }}>{description}</div>
        </div>
        <span style={{ background: "#e4e6eb", borderRadius: 6, padding: "8px 12px", fontSize: 13, fontWeight: 600 }}>{v.cta}</span>
      </div>
    </div>
  );
}

function GooglePreview({ v, sel, kind, host }: { v: StudioValue; sel: Selection; kind: Kind | null; host: string }) {
  // The clicked headline / description is shown first, the others follow.
  const first = <T,>(list: string[], i: number): string[] => [list[i], ...list.filter((_, j) => j !== i)].filter((x): x is string => !!x && !!x.trim());
  const heads = first(v.headlines, sel.headline).join(" | ") || "Your headlines";
  const desc = first(v.descriptions, sel.description).join(" ") || "Your descriptions appear here.";
  return (
    <div style={{ background: "#fff", color: "#202124", borderRadius: 10, padding: "16px 18px", fontFamily: "Arial, sans-serif", boxShadow: "0 4px 16px rgba(0,0,0,0.25)" }}>
      <div style={{ fontSize: 13 }}><strong>Ad</strong> · {host}</div>
      <div id="ads-preview-headline" style={{ fontSize: 20, color: "#1a0dab", margin: "4px 0 6px", lineHeight: 1.25, ...ring(kind === "headline") }}>{heads}</div>
      <div id="ads-preview-description" style={{ fontSize: 14, color: "#4d5156", lineHeight: 1.5, ...ring(kind === "description") }}>{desc}</div>
      <div style={{ fontSize: 12, color: "#70757a", marginTop: 10 }}>Google search ads are text-only — the image is used on Facebook.</div>
    </div>
  );
}

// ─── The studio ──────────────────────────────────────────────────────────────

export function AdStudio({
  title,
  value,
  onChange,
  platforms,
  businessName,
  siteHost,
  requiredSettings,
  launchLabel,
  launchDisabled,
  launching,
  warning,
  portal = true,
  onBack,
  onWizard,
  onLaunch,
}: {
  title: string;
  value: StudioValue;
  onChange: (patch: Partial<StudioValue>) => void;
  platforms: { meta: boolean; google: boolean };
  businessName: string;
  siteHost: string;
  /** Budget, publish mode and the ad accounts (Required Settings). */
  requiredSettings: ReactNode;
  launchLabel: string;
  launchDisabled: boolean;
  launching: boolean;
  warning?: string | null;
  /** Render over the whole window (a portal to <body>), not inside the dialog that opened it — a dialog's transform would otherwise shrink "fixed" to its own box. */
  portal?: boolean;
  onBack: () => void;
  onWizard: () => void;
  onLaunch: () => void;
}) {
  const [tab, setTab] = useState<"editor" | "settings">("editor");
  const [previewOf, setPreviewOf] = useState<"meta" | "google">(platforms.meta ? "meta" : "google");
  const [open, setOpen] = useState<Record<string, boolean>>({ copy: true, defaults: true });
  const [uploadError, setUploadError] = useState<string | null>(null);
  // Which box was clicked last: the preview shows that copy / headline / description.
  const [sel, setSel] = useState<Selection>({ copy: value.copyUsed, headline: 0, description: 0 });
  const [kind, setKind] = useState<Kind | null>(null);
  const pick = (k: Kind, i: number) => { setSel((cur) => ({ ...cur, [k]: i })); setKind(k); };
  const toggle = (k: string) => setOpen((o) => ({ ...o, [k]: !o[k] }));

  const setAt = (key: "adCopies" | "headlines" | "descriptions", i: number, text: string) => {
    const next = [...value[key]];
    next[i] = text;
    onChange({ [key]: next } as Partial<StudioValue>);
  };
  const filled = (list: string[]) => list.filter((x) => x.trim()).length;
  const [extraCopies, setExtraCopies] = useState(Math.max(1, filled(value.adCopies)));

  const brandName = businessName || "Business Name";
  const imageUrl = value.upload ?? svgToDataUrl(renderAdSvg(value.image, { name: brandName, cta: value.cta }));

  const rail = (id: "meta" | "google", label: string, glyph: ReactNode) => (
    <button key={id} type="button" title={label} aria-label={`Preview ${label}`} aria-pressed={previewOf === id} onClick={() => setPreviewOf(id)} style={{ width: 54, height: 54, border: "none", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", background: previewOf === id ? "rgba(255,255,255,0.16)" : "transparent", borderRadius: 12 }}>
      {glyph}
    </button>
  );

  const seg = (id: "editor" | "settings", label: string) => (
    <button type="button" id={`ads-studio-tab-${id}`} aria-pressed={tab === id} onClick={() => setTab(id)} style={{ flex: 1, padding: "0.6rem 1rem", borderRadius: 999, border: "none", cursor: "pointer", fontSize: "0.88rem", fontWeight: 600, background: tab === id ? "var(--bg-panel)" : "transparent", color: tab === id ? "var(--text-primary)" : "var(--text-muted)", boxShadow: tab === id ? "0 1px 4px rgba(0,0,0,0.25)" : "none" }}>
      {label}
    </button>
  );

  const node = (
    <div id="ads-studio" role="dialog" aria-modal="true" aria-label="Ad Studio" style={{ position: "fixed", inset: 0, zIndex: 1000, display: "flex", flexDirection: "column", background: "var(--bg-base, #0b0b12)" }}>
      {/* top bar */}
      <div style={{ display: "flex", alignItems: "center", gap: "0.8rem", padding: "0.7rem 1rem", background: "#070711", borderBottom: "1px solid var(--border)" }}>
        <button type="button" id="ads-instant-back" className="btn-secondary" onClick={onBack} style={{ fontSize: "0.82rem" }}>← Back</button>
        <strong style={{ fontSize: "0.9rem" }}>AI Ads</strong>
      </div>

      <div style={{ flex: 1, minHeight: 0, display: "flex" }}>
        {/* platform rail */}
        <div style={{ width: 66, background: "#2b3f7a", display: "flex", flexDirection: "column", alignItems: "center", gap: 6, paddingTop: 10 }}>
          <div aria-hidden="true" style={{ width: 54, height: 54, display: "flex", alignItems: "center", justifyContent: "center", color: "#fff", fontSize: "1.4rem" }}>📣</div>
          {platforms.meta ? rail("meta", "Facebook", <svg aria-hidden="true" width="28" height="28" viewBox="0 0 24 24"><circle cx="12" cy="12" r="12" fill="#1877F2" /><path d="M16.6 15.5l.5-3.5h-3.3v-2.2c0-1 .5-1.9 2-1.9h1.5V5s-1.4-.2-2.7-.2c-2.7 0-4.5 1.7-4.5 4.7V12H7v3.5h3.1V24h3.7v-8.5h2.8z" fill="#fff" /></svg>) : null}
          {platforms.google ? rail("google", "Google", <span style={{ background: "#fff", borderRadius: "50%", width: 30, height: 30, display: "inline-flex", alignItems: "center", justifyContent: "center" }}><GoogleGLogo size={18} /></span>) : null}
        </div>

        {/* preview panel */}
        <div style={{ flex: "1 1 52%", minWidth: 0, overflowY: "auto", background: "#3f5aa8", padding: "1rem 1.2rem 2rem" }}>
          <div style={{ maxWidth: 420, margin: "0 auto" }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 8, padding: "0.7rem", borderRadius: 999, background: "#2851a3", color: "#fff", fontWeight: 600, marginBottom: "1rem" }}>
              {previewOf === "meta" ? "Facebook" : "Google"} Ad Preview 👁
            </div>
            {previewOf === "meta" ? <FacebookPreview v={value} sel={sel} kind={kind} business={brandName} imageUrl={imageUrl} host={siteHost} /> : <GooglePreview v={value} sel={sel} kind={kind} host={siteHost} />}
          </div>
        </div>

        {/* editor / settings */}
        <div style={{ flex: "1 1 48%", minWidth: 0, maxWidth: 560, display: "flex", flexDirection: "column", background: "var(--bg-panel)", borderLeft: "1px solid var(--border)" }}>
          <div style={{ padding: "0.9rem 1rem 0.2rem" }}>
            <div style={{ display: "flex", alignItems: "flex-start", gap: "0.8rem" }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: "0.7rem", color: "var(--accent-light)" }}>Campaign</div>
                <div style={{ fontSize: "1.1rem", fontWeight: 600, margin: "0.1rem 0 0.8rem", color: "var(--text-primary)" }}>{title}</div>
              </div>
              <button type="button" aria-label="Close Ad Studio" id="ads-studio-close" onClick={onBack} style={{ width: 32, height: 32, borderRadius: "50%", border: "none", cursor: "pointer", background: "#2851a3", color: "#fff", fontSize: "0.9rem", flexShrink: 0 }}>✕</button>
            </div>
            <div role="tablist" style={{ display: "flex", padding: 4, borderRadius: 999, background: "var(--bg-elevated)", border: "1px solid var(--border)" }}>
              {seg("editor", "Ad Editor")}
              {seg("settings", "Ad Settings")}
            </div>
          </div>

          <div style={{ flex: 1, minHeight: 0, overflowY: "auto", padding: "0.6rem 1rem 1rem" }}>
            {/* ───────── Ad Editor ───────── */}
            <div hidden={tab !== "editor"}>
              <Section id="copy" title={`Ad Copy ${filled(value.adCopies)}/3`} ok={filled(value.adCopies) > 0} open={!!open.copy} onToggle={() => toggle("copy")}>
                {[0, 1, 2].map((i) => (
                  <div key={i} hidden={i >= extraCopies} style={{ marginBottom: "0.7rem" }}>
                    <label style={{ display: "block", border: "1px solid var(--blue-600, var(--border))", borderRadius: 10, padding: "0.45rem 0.7rem" }}>
                      <span style={{ display: "flex", justifyContent: "space-between", fontSize: "0.7rem", color: "var(--accent-light)" }}>
                        <span>Ad Copy {i + 1}</span>
                        <span>{value.adCopies[i]?.length ?? 0}</span>
                      </span>
                      <textarea
                        id={i === 0 ? "ads-creative-text" : `ads-creative-text-${i}`}
                        rows={5}
                        maxLength={500}
                        value={value.adCopies[i] ?? ""}
                        onChange={(e) => { pick("copy", i); setAt("adCopies", i, e.target.value); }}
                        onFocus={() => pick("copy", i)}
                        style={{ width: "100%", border: "none", outline: "none", resize: "vertical", background: "transparent", color: "var(--text-primary)", fontSize: "0.85rem", lineHeight: 1.5 }}
                      />
                    </label>
                    {extraCopies > 1 ? (
                      <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: "0.72rem", color: "var(--text-muted)", marginTop: 4 }}>
                        <input type="radio" name="ads-copy-used" checked={value.copyUsed === i} onChange={() => onChange({ copyUsed: i })} style={{ accentColor: "var(--accent)" }} />
                        Publish this copy
                      </label>
                    ) : null}
                  </div>
                ))}
                {extraCopies < 3 ? (
                  <button type="button" className="btn-ghost" id="ads-studio-add-copy" onClick={() => setExtraCopies((n) => Math.min(3, n + 1))} style={{ fontSize: "0.78rem", color: "var(--blue-600, var(--accent-light))" }}>⊕ Add Ad Copy</button>
                ) : null}
              </Section>

              <Section id="headlines" title={`Headlines ${filled(value.headlines)}/3`} ok={filled(value.headlines) > 0} open={!!open.headlines} onToggle={() => toggle("headlines")}>
                {[0, 1, 2].map((i) => (
                  <label key={i} style={{ display: "block", fontSize: "0.72rem", fontWeight: 700, color: "var(--text-label)", marginBottom: "0.55rem" }}>
                    Headline {i + 1}{i === 0 ? " *" : ""} <span style={{ float: "right", fontWeight: 500 }}>{value.headlines[i]?.length ?? 0}/30</span>
                    <input id={`ads-creative-headline-${i}`} maxLength={30} style={{ ...fieldStyle, marginTop: "0.25rem" }} value={value.headlines[i] ?? ""} onFocus={() => pick("headline", i)} onChange={(e) => { pick("headline", i); setAt("headlines", i, e.target.value); }} />
                  </label>
                ))}
                <div style={{ fontSize: "0.7rem", color: "var(--text-muted)" }}>Google uses all headlines; Facebook uses the first.</div>
              </Section>

              <Section id="descriptions" title={`Descriptions (Optional) ${filled(value.descriptions)}/3`} ok={filled(value.descriptions) > 0} open={!!open.descriptions} onToggle={() => toggle("descriptions")}>
                {[0, 1, 2].map((i) => (
                  <label key={i} style={{ display: "block", fontSize: "0.72rem", fontWeight: 700, color: "var(--text-label)", marginBottom: "0.55rem" }}>
                    Description {i + 1} <span style={{ float: "right", fontWeight: 500 }}>{value.descriptions[i]?.length ?? 0}/90</span>
                    <input id={i === 0 ? "ads-creative-description" : `ads-creative-description-${i}`} maxLength={90} style={{ ...fieldStyle, marginTop: "0.25rem" }} value={value.descriptions[i] ?? ""} onFocus={() => pick("description", i)} onChange={(e) => { pick("description", i); setAt("descriptions", i, e.target.value); }} />
                  </label>
                ))}
              </Section>

              <Section id="media" title="Upload Media" ok open={!!open.media} onToggle={() => toggle("media")}>
                {/* eslint-disable-next-line @next/next/no-img-element -- generated SVG / uploaded data URL */}
                <img src={imageUrl} alt="Ad image" style={{ display: "block", width: "100%", borderRadius: 10, aspectRatio: "1.91 / 1", objectFit: "cover", border: "1px solid var(--border)" }} />
                <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", marginTop: "0.6rem" }}>
                  <label className="btn-secondary" style={{ fontSize: "0.76rem", cursor: "pointer" }}>
                    Upload your own
                    <input
                      id="ads-studio-upload"
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      hidden
                      onChange={async (e) => {
                        const f = e.target.files?.[0];
                        e.target.value = "";
                        if (!f) return;
                        try { onChange({ upload: await fileToAdImage(f) }); setUploadError(null); } catch (err) { setUploadError(err instanceof Error ? err.message : "Could not use that picture."); }
                      }}
                    />
                  </label>
                  <button
                    type="button"
                    className="btn-ghost"
                    id="ads-studio-regenerate"
                    style={{ fontSize: "0.76rem" }}
                    onClick={() => onChange({ upload: null, image: { ...value.image, theme: IMAGE_THEMES[(IMAGE_THEMES.indexOf(value.image.theme) + 1) % IMAGE_THEMES.length] } })}
                  >
                    ↻ New AI image style
                  </button>
                  {value.upload ? <button type="button" className="btn-ghost" id="ads-studio-use-ai" style={{ fontSize: "0.76rem" }} onClick={() => onChange({ upload: null })}>Use the AI image</button> : null}
                </div>
                {uploadError ? <div role="alert" style={{ color: "#EF4444", fontSize: "0.74rem", marginTop: 6 }}>{uploadError}</div> : null}
                <div style={{ fontSize: "0.7rem", color: "var(--text-muted)", marginTop: 6 }}>The AI image is a designed offer graphic (1200×628). Upload a photo of your own work for the best results.</div>
              </Section>

              <Section id="cta" title="Call To Action" ok open={!!open.cta} onToggle={() => toggle("cta")}>
                <select id="ads-creative-cta" aria-label="Call to action" value={value.cta} onChange={(e) => onChange({ cta: e.target.value as Cta })} style={{ ...fieldStyle, cursor: "pointer" }}>
                  {CTAS.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </Section>
            </div>

            {/* ───────── Ad Settings ───────── */}
            <div hidden={tab !== "settings"}>
              <Section id="defaults" title="Default Settings" ok open={!!open.defaults} onToggle={() => toggle("defaults")}>
                {[
                  ["Ad Placement", "Automatic"],
                  ["Special Ad Category", "Not Applicable"],
                  ["Status when created", value.copyUsed >= 0 ? "Paused until you start it (safe default)" : ""],
                ].map(([k, val]) => (
                  <div key={k} style={{ display: "flex", justifyContent: "space-between", gap: "1rem", padding: "0.5rem 0.7rem", marginBottom: 6, borderRadius: 8, border: "1px solid var(--border)", background: "var(--bg-elevated)", fontSize: "0.82rem" }}>
                    <span style={{ color: "var(--accent-light)", fontSize: "0.72rem" }}>{k}</span>
                    <span style={{ color: "var(--text-primary)", textAlign: "right" }}>{val}</span>
                  </div>
                ))}
                <div style={{ fontSize: "0.7rem", color: "var(--text-muted)" }}>Set by the launch engine for safety — change status when you publish.</div>
              </Section>

              <Section id="audience" title="Audience Targeting" ok={!!value.locations.trim()} open={!!open.audience} onToggle={() => toggle("audience")}>
                <label style={{ display: "block", fontSize: "0.72rem", fontWeight: 700, color: "var(--text-label)", marginBottom: "0.6rem" }}>
                  Locations (comma separated)
                  <input id="ads-studio-locations" style={{ ...fieldStyle, marginTop: "0.25rem" }} value={value.locations} onChange={(e) => onChange({ locations: e.target.value })} placeholder="Kolkata, West Bengal" />
                </label>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.6rem" }}>
                  <label style={{ fontSize: "0.72rem", fontWeight: 700, color: "var(--text-label)" }}>Age from
                    <input id="ads-studio-age-min" inputMode="numeric" style={{ ...fieldStyle, marginTop: "0.25rem" }} value={String(value.ageMin)} onChange={(e) => onChange({ ageMin: Math.min(65, Math.max(18, Number(e.target.value.replace(/\D/g, "")) || 18)) })} />
                  </label>
                  <label style={{ fontSize: "0.72rem", fontWeight: 700, color: "var(--text-label)" }}>Age to
                    <input id="ads-studio-age-max" inputMode="numeric" style={{ ...fieldStyle, marginTop: "0.25rem" }} value={String(value.ageMax)} onChange={(e) => onChange({ ageMax: Math.min(65, Math.max(18, Number(e.target.value.replace(/\D/g, "")) || 65)) })} />
                  </label>
                </div>
              </Section>

              <Section id="objective" title="Campaign Objective" ok open={!!open.objective} onToggle={() => toggle("objective")}>
                <select id="ads-studio-goal" aria-label="Campaign objective" value={value.goal} onChange={(e) => onChange({ goal: e.target.value as Goal })} style={{ ...fieldStyle, cursor: "pointer" }}>
                  {(Object.keys(GOAL_LABEL) as Goal[]).map((g) => <option key={g} value={g}>{GOAL_LABEL[g]}</option>)}
                </select>
              </Section>

              <Section id="utm" title="UTM Parameters (Optional)" ok={!!value.utm.trim()} open={!!open.utm} onToggle={() => toggle("utm")}>
                <input id="ads-studio-utm" style={fieldStyle} value={value.utm} onChange={(e) => onChange({ utm: e.target.value })} placeholder="utm_source=ads&utm_medium=paid" />
                <div style={{ fontSize: "0.7rem", color: "var(--text-muted)", marginTop: 6 }}>Added to your website link so you can track results in analytics.</div>
              </Section>

              <Section id="required" title="Required Settings" ok open={!!open.required} onToggle={() => toggle("required")}>
                {requiredSettings}
              </Section>
            </div>
          </div>

          <div style={{ padding: "0.8rem 1rem", borderTop: "1px solid var(--border)" }}>
            {warning ? <div role="alert" style={{ fontSize: "0.72rem", color: "var(--yellow-400)", marginBottom: "0.5rem" }}>{warning}</div> : null}
            <button
              type="button"
              id="ads-instant-publish"
              disabled={launchDisabled || launching}
              onClick={onLaunch}
              style={{ width: "100%", padding: "0.95rem", borderRadius: 10, border: "none", cursor: launchDisabled || launching ? "not-allowed" : "pointer", fontSize: "1rem", fontWeight: 700, color: "#1a1100", background: launchDisabled || launching ? "#7a6a3a" : "#FFB000", opacity: launchDisabled ? 0.7 : 1 }}
            >
              {launching ? "Launching…" : launchLabel}
            </button>
            <button type="button" id="ads-instant-wizard" className="btn-ghost" onClick={onWizard} style={{ width: "100%", marginTop: 6, fontSize: "0.76rem" }}>Edit in wizard</button>
          </div>
        </div>
      </div>
    </div>
  );
  return portal && typeof document !== "undefined" ? createPortal(node, document.body) : node;
}
