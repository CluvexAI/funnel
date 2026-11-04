"use client";

import { Suspense, useEffect, use, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { FunnelLanding } from "@/components/funnel/landing";
import { ThankYouView } from "@/components/funnel/thank-you-view";
import { magnetStateForSlug, slugify, SLUG_BY_ID } from "@/components/funnel/presets";
import { getMagnetSlug, saveFunnel, setMagnetSlug, useFunnel } from "@/components/funnel/storage";
import { createPipeline, usePipelines } from "@/components/pipeline/store";
import type { Pipeline } from "@/components/pipeline/types";
import {
  DEFAULT_PAGE_STATE,
  PAGE_TEMPLATES,
  type BandKey,
  type CardKey,
  type PageState,
  type Tint,
} from "@/components/funnel/state";

// ─── Types ────────────────────────────────────────────────────────────────────

type TabKey =
  | "content" | "media" | "layout" | "benefits" | "social-proof"
  | "boosters" | "testimonials" | "about-you" | "form-fields" | "quiz"
  | "thank-you" | "tracking" | "design";

// ─── Initial State ─────────────────────────────────────────────────────────────

const INITIAL_STATE: PageState = {
  ...DEFAULT_PAGE_STATE,
  headline: "Get My Free Business Growth Guide",
  subheadline: "10 proven strategies top consultants use to double client revenue — yours free",
  announcementBar: "🔥 LIMITED-TIME LOCAL OFFER — Spots filling fast!",
  buttonText: "Yes! Send Me The Free Guide →",
  benefits: [
    { id: "b1", text: "10 Clients → ₹3L/year proven framework", enabled: true },
    { id: "b2", text: "Step-by-step outreach scripts that convert", enabled: true },
    { id: "b3", text: "Automation templates to save 10+ hrs/week", enabled: true },
    { id: "b4", text: "Pricing psychology to charge premium rates", enabled: false },
  ],
  urgencyBadge: "Limited-time local offer",
  headStartCount: 763,
  starRating: 5,
};

// ─── Tab config ───────────────────────────────────────────────────────────────

const TABS: { key: TabKey; label: string; emoji: string; sub?: string }[] = [
  { key: "content", label: "Content", emoji: "✏️", sub: "Headline, copy & button" },
  { key: "media", label: "Media", emoji: "🖼️", sub: "Preview image or video" },
  { key: "layout", label: "Layout", emoji: "⬛", sub: "Page style" },
  { key: "benefits", label: "Benefits", emoji: "✅", sub: "What's inside" },
  { key: "social-proof", label: "Social proof", emoji: "⭐", sub: "Urgency & ratings" },
  { key: "boosters", label: "Boosters", emoji: "🚀", sub: "Sticky button, FAQ & exit" },
  { key: "testimonials", label: "Testimonials", emoji: "💬", sub: "Quotes that build trust" },
  { key: "about-you", label: "About you", emoji: "👤", sub: "Creator credibility" },
  { key: "form-fields", label: "Form fields", emoji: "📋", sub: "What you collect" },
  { key: "quiz", label: "Quiz", emoji: "🎮", sub: "Interactive funnel quiz" },
  { key: "thank-you", label: "Thank-you page", emoji: "✓", sub: "Confirmation & delivery" },
  { key: "tracking", label: "Tracking", emoji: "📡", sub: "Pixels & analytics" },
  { key: "design", label: "Design", emoji: "🎨", sub: "Colors & template" },
];

// ─── Accent swatches (Section 5.3-DS) ─────────────────────────────────────────

const ACCENT_SWATCHES = [
  { key: "theme", color: "", label: "Theme (site accent)" },
  { key: "purple", color: "#8B5CF6", label: "Purple" },
  { key: "pink", color: "#EC4899", label: "Pink (default)" },
  { key: "red", color: "#EF4444", label: "Red" },
  { key: "orange", color: "#F97316", label: "Orange" },
  { key: "yellow", color: "#EAB308", label: "Yellow" },
  { key: "green", color: "#22C55E", label: "Green" },
  { key: "teal", color: "#14B8A6", label: "Teal" },
  { key: "blue", color: "#3B82F6", label: "Blue" },
  { key: "violet", color: "#A855F7", label: "Violet" },
  { key: "neutral", color: "#111114", label: "Neutral" },
];

/** Backgrounds the user can override per section (Design tab). */
const SECTION_ROWS: Array<{ key: BandKey | CardKey; kind: "band" | "card"; label: string }> = [
  { key: "hero", kind: "band", label: "Hero band" },
  { key: "testimonials", kind: "band", label: "Testimonials band" },
  { key: "faq", kind: "band", label: "FAQ band" },
  { key: "announcement", kind: "card", label: "Announcement bar" },
  { key: "formCard", kind: "card", label: "Form card" },
  { key: "testimonialCard", kind: "card", label: "Testimonial cards" },
  { key: "faqRow", kind: "card", label: "FAQ rows" },
  { key: "eventCard", kind: "card", label: "Event / date card" },
];

// ─── Layout options ───────────────────────────────────────────────────────────

const LAYOUTS = [
  { key: "split-hero", name: "Split hero", desc: "Visual + form side by side", icon: "◫" },
  { key: "spotlight", name: "Spotlight", desc: "Centered, scrolls top to bottom", icon: "◎" },
  { key: "bold", name: "Bold", desc: "Big color band, high impact", icon: "▰" },
  { key: "showcase", name: "Showcase", desc: "Big video/image up top — great for VSLs", icon: "▶" },
  { key: "minimal", name: "Minimal", desc: "Clean, form-first, fast opt-in", icon: "▭" },
  { key: "cinematic", name: "Cinematic", desc: "Full-screen cover photo with glass form", icon: "⛶" },
  { key: "magazine", name: "Magazine", desc: "Editorial two-column, premium feel", icon: "▥" },
  { key: "gradient", name: "Gradient", desc: "Vivid color wash, card lifts over edge", icon: "◐" },
];

// ─── Toggle Switch ─────────────────────────────────────────────────────────────

function Toggle({ on, onChange, id }: { on: boolean; onChange: (v: boolean) => void; id: string }) {
  return (
    <button
      id={id}
      role="switch"
      aria-checked={on}
      className={`toggle-track${on ? " on" : ""}`}
      onClick={() => onChange(!on)}
    >
      <span className="toggle-knob" />
    </button>
  );
}

// ─── Field Row ─────────────────────────────────────────────────────────────────

function FieldRow({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) {
  return (
    <div style={{ marginBottom: "1rem" }}>
      <label style={{ display: "block", fontSize: "0.8rem", fontWeight: 600, color: "var(--text-label)", marginBottom: "0.375rem" }}>
        {label}
      </label>
      {children}
      {hint && <p style={{ fontSize: "0.7rem", color: "var(--text-muted)", marginTop: "0.25rem" }}>{hint}</p>}
    </div>
  );
}

// ─── Textarea ─────────────────────────────────────────────────────────────────

function Textarea({ value, onChange, placeholder, rows = 3, id }: {
  value: string; onChange: (v: string) => void; placeholder?: string; rows?: number; id?: string;
}) {
  return (
    <textarea
      id={id}
      className="input"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      rows={rows}
      style={{ resize: "vertical" }}
    />
  );
}

// ─── Tab Panels ───────────────────────────────────────────────────────────────

function ContentTab({ state, setState }: { state: PageState; setState: (s: PageState) => void }) {
  const set = (key: keyof PageState) => (val: string) => setState({ ...state, [key]: val });
  return (
    <div>
      <FieldRow label="Headline *" hint="Required before publishing">
        <Textarea id="headline-input" value={state.headline} onChange={set("headline")} placeholder="Your compelling headline…" rows={2} />
      </FieldRow>
      <FieldRow label="Sub-headline">
        <Textarea id="subheadline-input" value={state.subheadline} onChange={set("subheadline")} placeholder="Supporting copy…" rows={2} />
      </FieldRow>
      <FieldRow label="Eyebrow" hint="Small uppercase label above the headline (shown on the Magazine layout). Blank = hidden.">
        <input className="input" id="eyebrow-input" value={state.eyebrow} onChange={(e) => set("eyebrow")(e.target.value)} placeholder="Free guide" />
      </FieldRow>
      <FieldRow label="Announcement bar" hint="Blank = hidden. Renders as scrolling marquee in accent color.">
        <input className="input" id="announcement-input" value={state.announcementBar} onChange={(e) => set("announcementBar")(e.target.value)} placeholder="BOOK YOUR SEAT — spots filling fast!" />
      </FieldRow>
      <FieldRow label="CTA button text">
        <input className="input" id="button-text-input" value={state.buttonText} onChange={(e) => set("buttonText")(e.target.value)} placeholder="Yes! Send me the guide →" />
      </FieldRow>
    </div>
  );
}

const MAX_UPLOAD_BYTES: Record<"image" | "video", number> = {
  image: 10 * 1024 * 1024,
  video: 200 * 1024 * 1024,
};

function MediaTab({ state, setState }: {
  state: PageState;
  setState: (s: PageState | ((prev: PageState) => PageState)) => void;
}) {
  const [upload, setUpload] = useState<{ kind: "image" | "video"; progress: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const videoInputRef = useRef<HTMLInputElement>(null);

  const uploadFile = (kind: "image" | "video", file: File) => {
    if (file.size > MAX_UPLOAD_BYTES[kind]) {
      setError(`File too large — maximum ${kind === "image" ? "10MB for images" : "200MB for videos"}.`);
      return;
    }
    setError(null);
    setUpload({ kind, progress: 0 });

    const form = new FormData();
    form.append("file", file);
    form.append("kind", kind);

    const xhr = new XMLHttpRequest();
    xhr.open("POST", "/api/upload");
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) setUpload({ kind, progress: Math.round((e.loaded / e.total) * 100) });
    };
    xhr.onload = () => {
      setUpload(null);
      let body: { url?: string; error?: string } = {};
      try {
        body = JSON.parse(xhr.responseText || "{}");
      } catch {
        body = {};
      }
      const url = body.url;
      if (xhr.status >= 200 && xhr.status < 300 && url) {
        setState((prev) => ({ ...prev, mediaMode: kind, mediaUrl: url }));
      } else {
        setError(body.error || "Upload failed. Please try again.");
      }
    };
    xhr.onerror = () => {
      setUpload(null);
      setError("Upload failed — could not reach the server.");
    };
    xhr.send(form);
  };

  const pickFile = (kind: "image" | "video", e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (file) uploadFile(kind, file);
  };

  const uploadButton = (kind: "image" | "video", label: string) => (
    <button
      className="btn-secondary"
      style={{ marginTop: "0.5rem", fontSize: "0.8rem" }}
      id={kind === "image" ? "upload-image-btn" : "upload-video-btn"}
      disabled={upload?.kind === kind}
      onClick={() => (kind === "image" ? imageInputRef : videoInputRef).current?.click()}
    >
      {upload?.kind === kind ? `Uploading… ${upload.progress}%` : label}
    </button>
  );

  return (
    <div>
      <FieldRow label="Media mode">
        <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
          {(["none", "image", "video"] as const).map((mode) => (
            <button
              key={mode}
              id={`media-mode-${mode}`}
              onClick={() => setState({ ...state, mediaMode: mode })}
              className={state.mediaMode === mode ? "btn-primary" : "btn-secondary"}
              style={{ fontSize: "0.8rem", padding: "0.45rem 0.875rem", textTransform: "capitalize" }}
            >
              {mode === "none" ? "No media" : mode === "image" ? "📷 Image" : "🎥 Sales video"}
            </button>
          ))}
        </div>
      </FieldRow>

      {state.mediaMode === "image" && (
        <FieldRow label="Image URL or upload" hint="≤10MB — JPG, PNG, WebP, GIF or AVIF. Recommended: 1080×1350px. Uploads are stored on this server.">
          <input className="input" id="image-url-input" value={state.mediaUrl} onChange={(e) => setState({ ...state, mediaUrl: e.target.value })} placeholder="https://… or upload a file below" />
          <input
            ref={imageInputRef}
            id="image-file-input"
            type="file"
            accept="image/jpeg,image/png,image/webp,image/gif,image/avif"
            style={{ display: "none" }}
            onChange={(e) => pickFile("image", e)}
          />
          {uploadButton("image", "⬆ Upload Image")}
        </FieldRow>
      )}

      {state.mediaMode === "video" && (
        <FieldRow label="Video URL or upload" hint="Paste a YouTube/Vimeo link, or upload a self-hosted MP4/WebM/MOV (≤200MB) stored on this server.">
          <input className="input" id="video-url-input" value={state.mediaUrl} onChange={(e) => setState({ ...state, mediaUrl: e.target.value })} placeholder="https://youtube.com/watch?v=… or upload a file below" />
          <input
            ref={videoInputRef}
            id="video-file-input"
            type="file"
            accept="video/mp4,video/webm,video/quicktime,video/x-m4v,video/ogg"
            style={{ display: "none" }}
            onChange={(e) => pickFile("video", e)}
          />
          {uploadButton("video", "⬆ Upload Video")}
        </FieldRow>
      )}

      {upload && (
        <div style={{ marginTop: "0.5rem" }}>
          <div style={{ height: "6px", background: "var(--bg-elevated)", borderRadius: "var(--radius-pill)", overflow: "hidden" }}>
            <div
              style={{
                height: "100%",
                width: `${upload.progress}%`,
                background: "var(--accent)",
                transition: "width 0.2s",
              }}
            />
          </div>
          <p style={{ fontSize: "0.7rem", color: "var(--text-muted)", marginTop: "0.25rem" }}>
            Uploading {upload.kind}… {upload.progress}%
          </p>
        </div>
      )}

      {error && (
        <p style={{ fontSize: "0.7rem", color: "#F87171", marginTop: "0.5rem" }}>{error}</p>
      )}
    </div>
  );
}

function LayoutTab({ state, setState }: { state: PageState; setState: (s: PageState) => void }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "0.5rem" }}>
      {LAYOUTS.map((l) => {
        const selected = state.layoutKey === l.key;
        return (
          <button
            key={l.key}
            id={`layout-${l.key}`}
            onClick={() => setState({ ...state, layoutKey: l.key })}
            style={{
              display: "flex",
              alignItems: "center",
              gap: "0.75rem",
              border: selected ? "2px solid var(--accent)" : "1px solid var(--border)",
              borderRadius: "var(--radius-md)",
              padding: "0.7rem 0.8rem",
              background: selected ? "var(--accent-glow)" : "var(--bg-elevated)",
              cursor: "pointer",
              textAlign: "left",
              transition: "border-color 0.18s, background 0.18s",
            }}
          >
            <span
              aria-hidden="true"
              style={{
                width: "30px",
                height: "30px",
                borderRadius: "var(--radius-sm)",
                border: `1px solid ${selected ? "var(--border-accent)" : "var(--border)"}`,
                background: selected ? "var(--accent-glow)" : "var(--bg-panel)",
                color: selected ? "var(--accent-light)" : "var(--text-muted)",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                fontSize: "0.9rem",
                flexShrink: 0,
              }}
            >
              {l.icon}
            </span>
            <span style={{ minWidth: 0 }}>
              <span
                style={{
                  display: "block",
                  fontSize: "0.8rem",
                  fontWeight: 600,
                  color: selected ? "var(--accent-light)" : "var(--text-primary)",
                }}
              >
                {l.name}
              </span>
              <span style={{ display: "block", fontSize: "0.7rem", color: "var(--text-muted)", marginTop: "0.15rem" }}>
                {l.desc}
              </span>
            </span>
          </button>
        );
      })}
    </div>
  );
}

function BenefitsTab({ state, setState }: { state: PageState; setState: (s: PageState) => void }) {
  const updateBenefit = (id: string, key: "text" | "enabled", val: string | boolean) => {
    setState({ ...state, benefits: state.benefits.map((b) => b.id === id ? { ...b, [key]: val } : b) });
  };
  const addBenefit = () => {
    setState({ ...state, benefits: [...state.benefits, { id: `b${Date.now()}`, text: "", enabled: true }] });
  };
  const removeBenefit = (id: string) => {
    setState({ ...state, benefits: state.benefits.filter((b) => b.id !== id) });
  };

  const updateInside = (id: string, key: "text" | "enabled", val: string | boolean) => {
    setState({ ...state, whatsInside: state.whatsInside.map((w) => w.id === id ? { ...w, [key]: val } : w) });
  };
  const addInside = () => {
    setState({ ...state, whatsInside: [...state.whatsInside, { id: `w${Date.now()}`, text: "", enabled: true }] });
  };
  const removeInside = (id: string) => {
    setState({ ...state, whatsInside: state.whatsInside.filter((w) => w.id !== id) });
  };

  return (
    <div>
      <p style={{ fontSize: "0.78rem", color: "var(--text-muted)", marginBottom: "1rem" }}>
        Punchy bullet points that sell your offer. Each renders with a ✓ checkmark in the accent color.
      </p>
      {state.benefits.map((b, i) => (
        <div key={b.id} style={{ display: "flex", alignItems: "center", gap: "0.5rem", marginBottom: "0.5rem" }}>
          <Toggle id={`benefit-toggle-${b.id}`} on={b.enabled} onChange={(v) => updateBenefit(b.id, "enabled", v)} />
          <input
            className="input"
            id={`benefit-text-${b.id}`}
            value={b.text}
            onChange={(e) => updateBenefit(b.id, "text", e.target.value)}
            placeholder={`Benefit ${i + 1}…`}
            style={{ flex: 1 }}
          />
          <button
            onClick={() => removeBenefit(b.id)}
            style={{ background: "none", border: "none", color: "#EF4444", cursor: "pointer", fontSize: "1rem" }}
            aria-label="Remove benefit"
            id={`remove-benefit-${b.id}`}
          >
            ×
          </button>
        </div>
      ))}
      {state.benefits.length < 10 && (
        <button className="btn-ghost" style={{ marginTop: "0.375rem" }} onClick={addBenefit} id="add-benefit-btn">
          + Add benefit
        </button>
      )}

      <div className="divider" />
      <div style={{ fontSize: "0.75rem", fontWeight: 700, color: "var(--text-label)", marginBottom: "0.25rem" }}>
        What&apos;s inside
      </div>
      <p style={{ fontSize: "0.7rem", color: "var(--text-muted)", marginBottom: "0.75rem" }}>
        Shown in a &ldquo;What&apos;s inside&rdquo; list below the form on the Split hero layout. Blank = hidden.
      </p>
      {state.whatsInside.map((w, i) => (
        <div key={w.id} style={{ display: "flex", alignItems: "center", gap: "0.5rem", marginBottom: "0.5rem" }}>
          <Toggle id={`inside-toggle-${w.id}`} on={w.enabled} onChange={(v) => updateInside(w.id, "enabled", v)} />
          <input
            className="input"
            id={`inside-text-${w.id}`}
            value={w.text}
            onChange={(e) => updateInside(w.id, "text", e.target.value)}
            placeholder={`What's inside ${i + 1}…`}
            style={{ flex: 1 }}
          />
          <button
            onClick={() => removeInside(w.id)}
            style={{ background: "none", border: "none", color: "#EF4444", cursor: "pointer", fontSize: "1rem" }}
            aria-label="Remove what's inside item"
            id={`remove-inside-${w.id}`}
          >
            ×
          </button>
        </div>
      ))}
      {state.whatsInside.length < 10 && (
        <button className="btn-ghost" style={{ marginTop: "0.375rem" }} onClick={addInside} id="add-inside-btn">
          + Add item
        </button>
      )}
    </div>
  );
}

function SocialProofTab({ state, setState }: { state: PageState; setState: (s: PageState) => void }) {
  return (
    <div>
      <FieldRow label="Urgency badge text">
        <input className="input" id="urgency-badge-input" value={state.urgencyBadge} onChange={(e) => setState({ ...state, urgencyBadge: e.target.value })} placeholder="e.g. Limited-time local offer" />
      </FieldRow>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "1rem" }}>
        <div>
          <div style={{ fontSize: "0.8rem", fontWeight: 600, color: "var(--text-label)" }}>Show signup counter</div>
          <div style={{ fontSize: "0.7rem", color: "var(--text-muted)" }}>Displays &ldquo;N already grabbed this&rdquo;</div>
        </div>
        <Toggle id="signup-counter-toggle" on={state.showSignupCounter} onChange={(v) => setState({ ...state, showSignupCounter: v })} />
      </div>
      {state.showSignupCounter && (
        <FieldRow
          label="Head-start count"
          hint="⚠ This adds to your real signup count. Use truthfully."
        >
          <input
            className="input"
            id="head-start-count-input"
            type="number"
            min="0"
            value={state.headStartCount}
            onChange={(e) => setState({ ...state, headStartCount: parseInt(e.target.value) || 0 })}
          />
        </FieldRow>
      )}
      <FieldRow label="Star rating (1–5)">
        <div style={{ display: "flex", gap: "0.375rem" }}>
          {[1, 2, 3, 4, 5].map((n) => (
            <button
              key={n}
              id={`star-${n}`}
              onClick={() => setState({ ...state, starRating: state.starRating === n ? null : n })}
              style={{
                background: "none",
                border: "none",
                fontSize: "1.375rem",
                cursor: "pointer",
                color: state.starRating !== null && n <= state.starRating ? state.designAccentColor || "var(--accent)" : "var(--border)",
              }}
              aria-label={`${n} stars`}
            >
              ★
            </button>
          ))}
          {state.starRating && (
            <button
              onClick={() => setState({ ...state, starRating: null })}
              className="btn-ghost"
              style={{ fontSize: "0.72rem", marginLeft: "0.25rem" }}
              id="clear-rating-btn"
            >
              Clear
            </button>
          )}
        </div>
      </FieldRow>
    </div>
  );
}

function BoostersTab({ state, setState }: { state: PageState; setState: (s: PageState) => void }) {
  const boosters = [
    { id: "event-date-time", label: "Event date & time", desc: "Show a 'Save the date' card with calendar chip inside the opt-in form", on: state.boosterEventEnabled, setOn: (v: boolean) => setState({ ...state, boosterEventEnabled: v }) },
    { id: "countdown-timer", label: "Countdown timer", desc: "Live countdown to the event date (requires event date)", on: state.boosterCountdownEnabled, setOn: (v: boolean) => setState({ ...state, boosterCountdownEnabled: v }), disabled: !state.boosterEventEnabled },
    { id: "sticky-mobile-btn", label: "Sticky mobile button", desc: "Floating CTA pinned to bottom on mobile", on: state.boosterStickyCta, setOn: (v: boolean) => setState({ ...state, boosterStickyCta: v }) },
    { id: "faq-section", label: "FAQ section", desc: "Expandable Q&A section below the fold", on: state.boosterFaq, setOn: (v: boolean) => setState({ ...state, boosterFaq: v }) },
    { id: "exit-intent", label: "Exit-intent popup", desc: "Fires once per session when the visitor leaves the page", on: state.boosterExitIntent, setOn: (v: boolean) => setState({ ...state, boosterExitIntent: v }) },
    { id: "live-signup-toasts", label: "Live signup toasts", desc: "Toast '{name} just signed up' from real form submissions on this device", on: state.boosterLiveToasts, setOn: (v: boolean) => setState({ ...state, boosterLiveToasts: v }) },
  ];

  const updateFaq = (id: string, key: "question" | "answer", value: string) => {
    setState({ ...state, faqItems: state.faqItems.map((f) => (f.id === id ? { ...f, [key]: value } : f)) });
  };
  const addFaq = () => {
    setState({ ...state, faqItems: [...state.faqItems, { id: `faq${Date.now()}`, question: "", answer: "" }] });
  };
  const removeFaq = (id: string) => {
    setState({ ...state, faqItems: state.faqItems.filter((f) => f.id !== id) });
  };

  return (
    <div>
      <p style={{ fontSize: "0.78rem", color: "var(--text-muted)", marginBottom: "1rem" }}>
        Boosters are saved with your funnel and render on the live landing page.
      </p>
      {boosters.map((b) => (
        <div
          key={b.id}
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            padding: "0.875rem",
            borderRadius: "var(--radius-md)",
            background: b.disabled ? "transparent" : b.on ? "var(--accent-glow)" : "var(--bg-elevated)",
            border: `1px solid ${b.on && !b.disabled ? "var(--border-accent)" : "var(--border)"}`,
            marginBottom: "0.5rem",
            opacity: b.disabled ? 0.45 : 1,
            transition: "all 0.18s",
          }}
        >
          <div>
            <div style={{ fontSize: "0.8375rem", fontWeight: 600, color: b.on && !b.disabled ? "var(--accent-light)" : "var(--text-primary)" }}>
              {b.label}
            </div>
            <div style={{ fontSize: "0.7rem", color: "var(--text-muted)", marginTop: "0.125rem" }}>{b.desc}</div>
            {b.id === "countdown-timer" && !state.boosterEventEnabled && (
              <div style={{ fontSize: "0.68rem", color: "#FACC15", marginTop: "0.25rem" }}>Enable Event date &amp; time first</div>
            )}
            {b.id === "countdown-timer" && state.boosterEventEnabled && !state.eventDateTime && (
              <div style={{ fontSize: "0.68rem", color: "#FACC15", marginTop: "0.25rem" }}>Set the event date below to start the countdown</div>
            )}
          </div>
          <Toggle id={`booster-${b.id}`} on={b.on && !b.disabled} onChange={(v) => !b.disabled && b.setOn(v)} />
        </div>
      ))}

      {state.boosterEventEnabled && (
        <FieldRow label="Event date & time" hint="Shown on the event card; the countdown ticks to this moment (your local time).">
          <input
            className="input"
            id="event-datetime-input"
            type="datetime-local"
            value={state.eventDateTime}
            onChange={(e) => setState({ ...state, eventDateTime: e.target.value })}
          />
        </FieldRow>
      )}

      {state.boosterFaq && (
        <div>
          <FieldRow label="FAQ items" hint="Rendered as expandable Q&A rows below the main content.">
            <button className="btn-ghost" id="add-faq-btn" onClick={addFaq} style={{ fontSize: "0.78rem" }}>
              + Add question
            </button>
          </FieldRow>
          {state.faqItems.map((f) => (
            <div
              key={f.id}
              style={{
                border: "1px solid var(--border)",
                borderRadius: "var(--radius-md)",
                padding: "0.75rem",
                marginBottom: "0.5rem",
                background: "var(--bg-elevated)",
              }}
            >
              <div style={{ display: "flex", gap: "0.5rem", alignItems: "center", marginBottom: "0.5rem" }}>
                <input
                  className="input"
                  value={f.question}
                  onChange={(e) => updateFaq(f.id, "question", e.target.value)}
                  placeholder="Question…"
                  id={`faq-q-${f.id}`}
                  style={{ flex: 1 }}
                />
                <button
                  onClick={() => removeFaq(f.id)}
                  style={{ background: "none", border: "none", color: "#EF4444", cursor: "pointer", fontSize: "1rem" }}
                  aria-label="Remove FAQ"
                  id={`remove-faq-${f.id}`}
                >
                  ×
                </button>
              </div>
              <textarea
                className="input"
                value={f.answer}
                onChange={(e) => updateFaq(f.id, "answer", e.target.value)}
                placeholder="Answer…"
                rows={2}
                id={`faq-a-${f.id}`}
                style={{ resize: "vertical" }}
              />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function TestimonialsTab({ state, setState }: { state: PageState; setState: (s: PageState) => void }) {
  const addTestimonial = () => {
    setState({ ...state, testimonials: [...state.testimonials, { id: `t${Date.now()}`, quote: "", authorName: "", authorRole: "", rating: 5 }] });
  };
  const remove = (id: string) => setState({ ...state, testimonials: state.testimonials.filter((t) => t.id !== id) });

  return (
    <div>
      <p style={{ fontSize: "0.78rem", color: "var(--text-muted)", marginBottom: "1rem" }}>
        Never auto-seed fake testimonials. Add only real ones from actual customers.
      </p>
      {state.testimonials.map((t) => (
        <div key={t.id} className="card" style={{ marginBottom: "0.75rem", position: "relative" }}>
          <button onClick={() => remove(t.id)} style={{ position: "absolute", top: "0.75rem", right: "0.75rem", background: "none", border: "none", color: "#EF4444", cursor: "pointer", fontSize: "0.875rem" }} id={`remove-t-${t.id}`}>
            ✕ Remove
          </button>
          <FieldRow label="Quote">
            <Textarea value={t.quote} onChange={(v) => setState({ ...state, testimonials: state.testimonials.map((x) => x.id === t.id ? { ...x, quote: v } : x) })} placeholder="What they said…" rows={2} />
          </FieldRow>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.5rem" }}>
            <FieldRow label="Name *">
              <input className="input" value={t.authorName} onChange={(e) => setState({ ...state, testimonials: state.testimonials.map((x) => x.id === t.id ? { ...x, authorName: e.target.value } : x) })} placeholder="Jane Doe" />
            </FieldRow>
            <FieldRow label="Role">
              <input className="input" value={t.authorRole} onChange={(e) => setState({ ...state, testimonials: state.testimonials.map((x) => x.id === t.id ? { ...x, authorRole: e.target.value } : x) })} placeholder="CEO, Acme" />
            </FieldRow>
          </div>
        </div>
      ))}
      <button className="btn-ghost" onClick={addTestimonial} id="add-testimonial-btn">
        + Add a testimonial
      </button>
    </div>
  );
}

function AboutYouTab({ state, setState }: { state: PageState; setState: (s: PageState) => void }) {
  return (
    <div>
      <p style={{ fontSize: "0.78rem", color: "var(--text-muted)", marginBottom: "1rem" }}>
        Rendered alongside your logo and brand name from org settings. Do not pre-fill with unverifiable claims.
      </p>
      <FieldRow label="About you blurb">
        <Textarea
          id="about-you-input"
          value={state.aboutYouBlurb}
          onChange={(v) => setState({ ...state, aboutYouBlurb: v })}
          placeholder="Tell visitors who you are…"
          rows={4}
        />
      </FieldRow>
    </div>
  );
}

function FormFieldsTab({ state, setState }: { state: PageState; setState: (s: PageState) => void }) {
  const pipelines = usePipelines();
  const [newPipelineName, setNewPipelineName] = useState("");
  const [showCreate, setShowCreate] = useState(false);
  const hasPipeline = !!state.pipelineId;
  const otherPipelines = pipelines.filter((p) => p.id !== state.pipelineId);

  const connectPipeline = (p: Pipeline) => {
    setState({ ...state, pipelineId: p.id, pipelineName: p.name });
    setShowCreate(false);
  };

  const createAndConnect = () => {
    const name = newPipelineName.trim();
    if (!name) return;
    const created = createPipeline(name);
    setNewPipelineName("");
    setShowCreate(false);
    setState({ ...state, pipelineId: created.id, pipelineName: created.name });
  };

  const sectionHeader = (
    <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", marginBottom: "0.6rem" }}>
      <span
        style={{
          fontSize: "0.7rem",
          fontWeight: 800,
          letterSpacing: "0.12em",
          textTransform: "uppercase",
          color: "var(--text-label)",
        }}
      >
        📁 Pipeline
      </span>
      <span
        style={{
          fontSize: "0.6rem",
          fontWeight: 800,
          padding: "0.12rem 0.5rem",
          borderRadius: "var(--radius-pill)",
          background: hasPipeline ? "rgba(34,197,94,0.15)" : "rgba(244,63,94,0.15)",
          color: hasPipeline ? "#4ADE80" : "#FB7185",
        }}
      >
        {hasPipeline ? "Connected" : "Required"}
      </span>
    </div>
  );

  const createInputRow = (
    <div style={{ display: "flex", gap: "0.5rem" }}>
      <input
        className="input"
        placeholder="Pipeline name…"
        style={{ flex: 1 }}
        id="new-pipeline-name"
        value={newPipelineName}
        onChange={(e) => setNewPipelineName(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") createAndConnect();
        }}
      />
      <button
        id="create-pipeline-btn"
        onClick={createAndConnect}
        style={{
          background: "#6366F1",
          color: "#fff",
          border: "none",
          borderRadius: "var(--radius-md)",
          padding: "0.5rem 1.1rem",
          fontSize: "0.8rem",
          fontWeight: 700,
          cursor: "pointer",
          whiteSpace: "nowrap",
        }}
      >
        {hasPipeline ? "Create" : "Add"}
      </button>
    </div>
  );

  const existingList = otherPipelines.length > 0 ? (
    <div style={{ marginBottom: "0.75rem" }}>
      <div style={{ fontSize: "0.7rem", color: "var(--text-label)", marginBottom: "0.4rem" }}>
        Connect an existing pipeline
      </div>
      <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
        {otherPipelines.map((p) => (
          <button
            key={p.id}
            id={`connect-pipeline-${p.id}`}
            className="btn-secondary"
            style={{ fontSize: "0.78rem", padding: "0.4rem 0.75rem" }}
            onClick={() => connectPipeline(p)}
          >
            {p.name}
          </button>
        ))}
      </div>
    </div>
  ) : null;

  if (!hasPipeline) {
    return (
      <div>
        <div
          style={{
            background: "color-mix(in srgb, var(--bg-panel) 65%, transparent)",
            border: "1px solid var(--border)",
            borderRadius: "var(--radius-md)",
            padding: "1.1rem",
          }}
        >
          {sectionHeader}
          <p style={{ fontSize: "0.75rem", color: "var(--text-muted)", marginBottom: "0.85rem", lineHeight: 1.5 }}>
            Create a pipeline for this page&rsquo;s leads to flow into. You must create one before publishing.
          </p>
          {createInputRow}
        </div>
        {existingList && <div style={{ marginTop: "0.85rem" }}>{existingList}</div>}
      </div>
    );
  }

  return (
    <div>
      {sectionHeader}
      <div
        id="connected-pipeline-chip"
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "0.5rem",
          background: "#6366F1",
          color: "#fff",
          borderRadius: "var(--radius-md)",
          padding: "0.65rem 0.9rem",
          marginBottom: "0.75rem",
          fontSize: "0.85rem",
          fontWeight: 700,
        }}
      >
        <span>{state.pipelineName}</span>
        <span aria-hidden="true" style={{ fontSize: "0.9rem" }}>✓</span>
      </div>
      {existingList}
      {showCreate ? (
        <div style={{ marginBottom: "0.75rem" }}>{createInputRow}</div>
      ) : (
        <button
          type="button"
          id="new-pipeline-btn"
          onClick={() => setShowCreate(true)}
          style={{
            width: "100%",
            background: "transparent",
            border: "1px dashed var(--border)",
            borderRadius: "var(--radius-md)",
            padding: "0.6rem",
            fontSize: "0.8rem",
            fontWeight: 600,
            color: "var(--text-secondary)",
            cursor: "pointer",
            marginBottom: "0.75rem",
          }}
        >
          + New pipeline
        </button>
      )}
      <div className="divider" />
      <p style={{ fontSize: "0.8rem", fontWeight: 600, color: "var(--text-label)", marginBottom: "0.75rem" }}>Form fields</p>

      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "0.6rem",
          background: "color-mix(in srgb, var(--bg-panel) 65%, transparent)",
          border: "1px solid var(--border)",
          borderRadius: "var(--radius-md)",
          padding: "0.7rem 0.85rem",
          marginBottom: "0.5rem",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "0.6rem", minWidth: 0 }}>
          <span
            aria-hidden="true"
            style={{
              width: 30,
              height: 30,
              borderRadius: 8,
              display: "grid",
              placeItems: "center",
              fontSize: "0.85rem",
              background: "rgba(139,92,246,0.15)",
              flex: "0 0 auto",
            }}
          >
            ✏️
          </span>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: "0.8125rem", fontWeight: 600, color: "var(--text-primary)" }}>Name</div>
          </div>
        </div>
        <span
          style={{
            fontSize: "0.6rem",
            fontWeight: 800,
            padding: "0.18rem 0.55rem",
            borderRadius: "var(--radius-pill)",
            background: "rgba(34,197,94,0.15)",
            color: "#4ADE80",
            whiteSpace: "nowrap",
          }}
        >
          Always asked
        </span>
      </div>
      {(
        [
          ["Email address", "Optional", "formShowEmail", "📧"],
          ["Phone number", "Optional", "formShowPhone", "📱"],
          ["Ask for phone number twice", "Both must match before submit", "formAskPhoneTwice", "🔁"],
          ["Prevent duplicate leads", "48-hour window per phone number", "formPreventDuplicates", "🛡️"],
        ] as const
      ).map(([label, note, key, icon]) => (
        <div
          key={label}
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "0.6rem",
            background: "color-mix(in srgb, var(--bg-panel) 65%, transparent)",
            border: "1px solid var(--border)",
            borderRadius: "var(--radius-md)",
            padding: "0.7rem 0.85rem",
            marginBottom: "0.5rem",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "0.6rem", minWidth: 0 }}>
            <span
              aria-hidden="true"
              style={{
                width: 30,
                height: 30,
                borderRadius: 8,
                display: "grid",
                placeItems: "center",
                fontSize: "0.85rem",
                background: "rgba(139,92,246,0.15)",
                flex: "0 0 auto",
              }}
            >
              {icon}
            </span>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: "0.8125rem", fontWeight: 600, color: "var(--text-primary)" }}>{label}</div>
              <div style={{ fontSize: "0.7rem", color: "var(--text-muted)" }}>{note}</div>
            </div>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", flex: "0 0 auto" }}>
            <span
              style={{
                fontSize: "0.6rem",
                fontWeight: 800,
                padding: "0.18rem 0.55rem",
                borderRadius: "var(--radius-pill)",
                background: "var(--bg-elevated)",
                color: "var(--text-muted)",
                whiteSpace: "nowrap",
              }}
            >
              Optional field
            </span>
            <Toggle
              id={`form-field-${key}`}
              on={state[key]}
              onChange={(v) => setState({ ...state, [key]: v } as PageState)}
            />
          </div>
        </div>
      ))}

      <div style={{ marginTop: "1rem" }}>
        <div
          style={{
            fontSize: "0.7rem",
            fontWeight: 800,
            letterSpacing: "0.12em",
            textTransform: "uppercase",
            color: "var(--text-label)",
            marginBottom: "0.35rem",
          }}
        >
          Extra questions
        </div>
        <p style={{ fontSize: "0.72rem", color: "var(--text-muted)", marginBottom: "0.6rem" }}>
          Add your own questions to learn more about each lead.
        </p>
        <button
          id="add-extra-question-btn"
          onClick={(e) => e.preventDefault()}
          style={{
            width: "100%",
            background: "transparent",
            border: "1px dashed var(--accent)",
            color: "var(--accent)",
            borderRadius: "var(--radius-md)",
            padding: "0.6rem",
            fontSize: "0.8rem",
            fontWeight: 700,
            cursor: "pointer",
          }}
        >
          + Add a field
        </button>
      </div>

      <div className="divider" />
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "0.6rem",
          background: "color-mix(in srgb, var(--bg-panel) 65%, transparent)",
          border: "1px solid var(--border)",
          borderRadius: "var(--radius-md)",
          padding: "0.7rem 0.85rem",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "0.6rem", minWidth: 0 }}>
          <span
            aria-hidden="true"
            style={{
              width: 30,
              height: 30,
              borderRadius: 8,
              display: "grid",
              placeItems: "center",
              fontSize: "0.85rem",
              background: "rgba(139,92,246,0.15)",
              flex: "0 0 auto",
            }}
          >
            📋
          </span>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: "0.8125rem", fontWeight: 600, color: "var(--text-primary)" }}>
              Ask one question at a time
            </div>
            <div style={{ fontSize: "0.7rem", color: "var(--text-muted)", lineHeight: 1.5 }}>
              Turns the form into a friendly step-by-step flow with a progress bar and next/back buttons. Great for
              lifting completion rates.
            </div>
          </div>
        </div>
        <Toggle
          id="form-field-formOneQuestionAtATime"
          on={state.formOneQuestionAtATime}
          onChange={(v) => setState({ ...state, formOneQuestionAtATime: v })}
        />
      </div>

      <div className="divider" />
      <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", marginBottom: "0.35rem" }}>
        <span
          style={{
            fontSize: "0.7rem",
            fontWeight: 800,
            letterSpacing: "0.12em",
            textTransform: "uppercase",
            color: "var(--text-label)",
          }}
        >
          🔒 Contact consent
        </span>
        <span
          style={{
            fontSize: "0.6rem",
            fontWeight: 800,
            padding: "0.12rem 0.5rem",
            borderRadius: "var(--radius-pill)",
            background: state.formConsentEnabled ? "rgba(34,197,94,0.15)" : "rgba(244,63,94,0.15)",
            color: state.formConsentEnabled ? "#4ADE80" : "#FB7185",
          }}
        >
          {state.formConsentEnabled ? "Shown on form" : "Off"}
        </span>
      </div>
      <p style={{ fontSize: "0.72rem", color: "var(--text-muted)", marginBottom: "0.6rem", lineHeight: 1.5 }}>
        Consent is never assumed. Without a ticked box the AI agent will not call, text or email this lead — they stay in the
        pipeline for manual work only.
      </p>
      {state.pipelineId ? (
        <div
          id="agent-consent-banner"
          style={{
            display: "flex",
            alignItems: "center",
            gap: "0.7rem",
            flexWrap: "wrap",
            border: `1px solid ${state.formConsentEnabled ? "rgba(34,197,94,0.4)" : "rgba(244,63,94,0.45)"}`,
            background: state.formConsentEnabled ? "rgba(34,197,94,0.08)" : "rgba(244,63,94,0.1)",
            borderRadius: "var(--radius-md)",
            padding: "0.6rem 0.75rem",
            marginBottom: "0.7rem",
          }}
        >
          <span aria-hidden="true" style={{ fontSize: "0.95rem" }}>
            {state.formConsentEnabled ? "🤖" : "⚠️"}
          </span>
          <div style={{ flex: 1, minWidth: 180 }}>
            <div style={{ fontSize: "0.78rem", fontWeight: 700, color: "var(--text-primary)" }}>
              {state.formConsentEnabled
                ? `AI agent consent capture is live for ${state.pipelineName ?? "the linked pipeline"}`
                : "AI agent needs consent capture"}
            </div>
            <div style={{ fontSize: "0.7rem", color: "var(--text-muted)", lineHeight: 1.5 }}>
              {state.formConsentEnabled
                ? "New leads from this page record consent automatically with the exact text and timestamp below."
                : "Turn the consent checkbox on here, or the agent will only touch leads that already carry evidenced consent."}
            </div>
          </div>
          <Link
            id="agent-consent-banner-link"
            href={`/pipeline/${state.pipelineId}?panel=agent`}
            className="btn-secondary"
            style={{ fontSize: "0.7rem", padding: "0.3rem 0.7rem", textDecoration: "none", whiteSpace: "nowrap" }}
          >
            Open AI agent →
          </Link>
        </div>
      ) : null}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "0.6rem",
          background: "color-mix(in srgb, var(--bg-panel) 65%, transparent)",
          border: "1px solid var(--border)",
          borderRadius: "var(--radius-md)",
          padding: "0.7rem 0.85rem",
          marginBottom: "0.5rem",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "0.6rem", minWidth: 0 }}>
          <span
            aria-hidden="true"
            style={{ width: 30, height: 30, borderRadius: 8, display: "grid", placeItems: "center", fontSize: "0.85rem", background: "rgba(34,197,94,0.15)", flex: "0 0 auto" }}
          >
            ☑️
          </span>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: "0.8125rem", fontWeight: 600, color: "var(--text-primary)" }}>
              Show consent checkbox on the form
            </div>
            <div style={{ fontSize: "0.7rem", color: "var(--text-muted)", lineHeight: 1.5 }}>
              Unticked by default — the visitor must actively agree.
            </div>
          </div>
        </div>
        <Toggle
          id="consent-toggle"
          on={state.formConsentEnabled}
          onChange={(v) => setState({ ...state, formConsentEnabled: v })}
        />
      </div>
      {state.formConsentEnabled ? (
        <>
          <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", marginBottom: "0.5rem" }}>
            {(
              [
                ["Phone calls", "formConsentCall", "consent-call"],
                ["SMS / WhatsApp", "formConsentSms", "consent-sms"],
                ["Email", "formConsentEmail", "consent-email"],
              ] as const
            ).map(([label, key, id]) => (
              <button
                key={id}
                type="button"
                id={id}
                onClick={() => setState({ ...state, [key]: !state[key] } as PageState)}
                style={{
                  fontSize: "0.72rem",
                  fontWeight: 700,
                  padding: "0.35rem 0.7rem",
                  borderRadius: "var(--radius-pill)",
                  border: `1px solid ${state[key] ? "rgba(34,197,94,0.5)" : "var(--border)"}`,
                  background: state[key] ? "rgba(34,197,94,0.12)" : "transparent",
                  color: state[key] ? "#4ADE80" : "var(--text-muted)",
                  cursor: "pointer",
                }}
              >
                {state[key] ? "✓ " : ""}
                {label}
              </button>
            ))}
          </div>
          <FieldRow label="Consent text" hint="Shown next to the checkbox. Keep it accurate — this is the legal record.">
            <Textarea
              id="consent-text-input"
              value={state.formConsentText}
              onChange={(v) => setState({ ...state, formConsentText: v })}
              rows={3}
              placeholder="I agree to be contacted…"
            />
          </FieldRow>
          <div
            style={{
              display: "flex",
              alignItems: "flex-start",
              gap: "0.5rem",
              border: "1px dashed var(--border)",
              borderRadius: "var(--radius-md)",
              padding: "0.6rem 0.75rem",
              background: "var(--bg-elevated)",
              fontSize: "0.74rem",
              color: "var(--text-secondary)",
              lineHeight: 1.5,
            }}
          >
            <input type="checkbox" disabled aria-hidden="true" style={{ marginTop: 3, opacity: 0.6 }} />
            <span>
              {state.formConsentText || "—"}
              {!state.formConsentSms && !state.formConsentCall && !state.formConsentEmail ? (
                <strong style={{ color: "#FB7185" }}> (No channels selected — the agent will never contact this lead.)</strong>
              ) : null}
            </span>
          </div>
        </>
      ) : null}
    </div>
  );
}

function QuizTab({ state, setState }: { state: PageState; setState: (s: PageState) => void }) {
  const modes = [
    { key: "form_only", label: "Form only", desc: "Standard lead form (default)" },
    { key: "quiz_only", label: "Quiz only", desc: "Tap-through emoji-card quiz, name+email at end" },
    { key: "quiz_and_form", label: "Quiz + Form", desc: "Quiz first, then full form" },
  ] as const;

  return (
    <div>
      <p style={{ fontSize: "0.78rem", color: "var(--text-muted)", marginBottom: "1rem" }}>
        A mode switch on the same lead-capture pipeline — all answers land in the same lead record.
      </p>
      <div style={{ display: "flex", flexDirection: "column", gap: "0.5rem" }}>
        {modes.map((m) => (
          <button
            key={m.key}
            id={`quiz-mode-${m.key}`}
            onClick={() => setState({ ...state, quizMode: m.key })}
            style={{
              border: `2px solid ${state.quizMode === m.key ? "var(--accent)" : "var(--border)"}`,
              borderRadius: "var(--radius-md)",
              padding: "0.75rem 1rem",
              background: state.quizMode === m.key ? "var(--accent-glow)" : "var(--bg-elevated)",
              cursor: "pointer",
              textAlign: "left",
              transition: "all 0.18s",
            }}
          >
            <div style={{ fontSize: "0.85rem", fontWeight: 600, color: state.quizMode === m.key ? "var(--accent-light)" : "var(--text-primary)" }}>
              {m.label}
            </div>
            <div style={{ fontSize: "0.7rem", color: "var(--text-muted)", marginTop: "0.125rem" }}>{m.desc}</div>
          </button>
        ))}
      </div>
      {state.quizMode !== "form_only" && (
        <button className="btn-secondary" style={{ marginTop: "1rem", fontSize: "0.8rem", width: "100%" }} id="add-quiz-question-btn">
          + Add quiz question
        </button>
      )}
    </div>
  );
}

function ThankYouTab({ state, setState, slug }: { state: PageState; setState: (s: PageState) => void; slug: string }) {
  const [chime, setChime] = useState(false);
  const [greetByName, setGreetByName] = useState(true);
  const confetti = state.thankYouConfetti;
  const setConfetti = (on: boolean) => setState({ ...state, thankYouConfetti: on });
  const deliveryMode = state.thankYouDeliveryMode;
  const setDeliveryMode = (m: "upload_file" | "external_link") =>
    setState({ ...state, thankYouDeliveryMode: m });
  const origin = typeof window !== "undefined" ? window.location.origin : "";

  return (
    <div>
      <div
        style={{
          background: "rgba(59, 130, 246, 0.08)",
          border: "1px solid rgba(59, 130, 246, 0.25)",
          borderRadius: "var(--radius-md)",
          padding: "0.75rem",
          marginBottom: "1rem",
          fontSize: "0.75rem",
          lineHeight: 1.65,
          color: "#93C5FD",
        }}
      >
        After someone submits your form they land on a separate thank-you page at{" "}
        <span style={{ color: "var(--accent)", fontWeight: 700 }}>
          {origin}/f/{slug}/thank-you
        </span>{" "}
        where their download appears. Customize it below — the preview updates live.
      </div>
      <FieldRow label="Headline">
        <input
          className="input"
          id="ty-headline"
          value={state.thankYouHeadline}
          onChange={(e) => setState({ ...state, thankYouHeadline: e.target.value })}
        />
      </FieldRow>
      <FieldRow label="Message">
        <Textarea
          id="ty-message"
          value={state.thankYouMessage}
          onChange={(v) => setState({ ...state, thankYouMessage: v })}
          placeholder="What happens next…"
          rows={2}
        />
      </FieldRow>
      <FieldRow label="Download button text">
        <input
          className="input"
          id="ty-btn-text"
          value={state.thankYouButtonText}
          onChange={(e) => setState({ ...state, thankYouButtonText: e.target.value })}
        />
      </FieldRow>
      {[
        { icon: "🎊", label: "Confetti celebration", desc: "", on: confetti, setOn: setConfetti, id: "ty-confetti" },
        { icon: "🔊", label: "Play a chime", desc: "", on: chime, setOn: setChime, id: "ty-chime" },
        { icon: "👤", label: "Greet by first name", desc: 'Prepends "Hey {first_name}," to your headline.', on: greetByName, setOn: setGreetByName, id: "ty-greet" },
      ].map((f) => (
        <div
          key={f.id}
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "0.75rem",
            border: "1px solid var(--border)",
            borderRadius: "10px",
            padding: "0.65rem 0.85rem",
            marginBottom: "0.5rem",
            background: "color-mix(in srgb, var(--bg-panel) 70%, transparent)",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "0.55rem", minWidth: 0 }}>
            <span aria-hidden="true" style={{ fontSize: "0.9rem" }}>{f.icon}</span>
            <div>
              <div style={{ fontSize: "0.8125rem", fontWeight: 500, color: "var(--text-primary)" }}>{f.label}</div>
              {f.desc ? (
                <div style={{ fontSize: "0.7rem", color: "var(--text-muted)" }}>{f.desc}</div>
              ) : null}
            </div>
          </div>
          <Toggle id={f.id} on={f.on} onChange={f.setOn} />
        </div>
      ))}
      <div className="divider" />
      <FieldRow label="Delivery mode">
        <div style={{ display: "flex", gap: "0.5rem" }}>
          <button id="delivery-upload" onClick={() => setDeliveryMode("upload_file")} className={deliveryMode === "upload_file" ? "btn-primary" : "btn-secondary"} style={{ fontSize: "0.8rem" }}>📎 Upload file</button>
          <button id="delivery-link" onClick={() => setDeliveryMode("external_link")} className={deliveryMode === "external_link" ? "btn-primary" : "btn-secondary"} style={{ fontSize: "0.8rem" }}>🔗 External link</button>
        </div>
      </FieldRow>
      {deliveryMode === "external_link" && (
        <FieldRow label="Link URL" hint="e.g. WhatsApp group join link. Opens from the thank-you page button.">
          <input
            className="input"
            id="delivery-url-input"
            value={state.thankYouLinkUrl}
            onChange={(e) => setState({ ...state, thankYouLinkUrl: e.target.value.trim() })}
            placeholder="https://chat.whatsapp.com/…"
          />
        </FieldRow>
      )}
    </div>
  );
}

function TrackingTab() {
  return (
    <div>
      <div
        style={{
          background: "rgba(59,130,246,0.08)",
          border: "1px solid rgba(59,130,246,0.25)",
          borderRadius: "var(--radius-md)",
          padding: "0.75rem",
          marginBottom: "1rem",
          fontSize: "0.75rem",
          color: "#93C5FD",
        }}
      >
        📡 Only runs on your live published page — not in this editor preview.
      </div>
      <FieldRow label="Base pixel (fires on page view)">
        <Textarea value="" onChange={() => {}} placeholder="<script>fbq('init', 'YOUR_PIXEL_ID');</script>" rows={4} id="base-pixel-input" />
      </FieldRow>
      <button className="btn-secondary" style={{ fontSize: "0.8rem", marginTop: "0.25rem", width: "100%" }} id="add-event-pixel-btn">
        + Add event pixel (fires on thank-you page only)
      </button>
    </div>
  );
}

function DesignTab({ state, setState }: { state: PageState; setState: (s: PageState) => void }) {
  const categories = ["solid", "gradient", "radial", "textured"] as const;
  const [activeCategory, setActiveCat] = useState<typeof categories[number] | "all">("all");

  const filtered = activeCategory === "all"
    ? PAGE_TEMPLATES
    : PAGE_TEMPLATES.filter((t) => t.category === activeCategory);

  const setSectionTint = (key: BandKey | CardKey, kind: "band" | "card", tint: Tint | null) => {
    if (kind === "band") {
      setState({
        ...state,
        designBandBg: { ...state.designBandBg, [key]: tint } as Record<BandKey, Tint | null>,
      });
    } else {
      setState({
        ...state,
        designCardBg: { ...state.designCardBg, [key]: tint } as Record<CardKey, Tint | null>,
      });
    }
  };

  return (
    <div>
      {/* Accent color picker */}
      <FieldRow label="Accent color">
        <div style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem" }}>
          {ACCENT_SWATCHES.map((s) => (
            <button
              key={s.key}
              id={`accent-${s.key}`}
              title={s.label}
              aria-label={`Accent color: ${s.label}`}
              onClick={() => setState({ ...state, designAccentColor: s.color })}
              style={{
                width: "1.75rem",
                height: "1.75rem",
                borderRadius: "50%",
                background: s.color || "var(--accent)",
                border: `3px solid ${state.designAccentColor === s.color ? "#fff" : "transparent"}`,
                cursor: "pointer",
                outline: state.designAccentColor === s.color ? `2px solid ${s.color || "var(--accent)"}` : "none",
                outlineOffset: "2px",
                transition: "transform 0.18s, outline 0.18s",
                transform: state.designAccentColor === s.color ? "scale(1.15)" : "scale(1)",
              }}
            />
          ))}
        </div>
      </FieldRow>

      {/* Aurora toggle */}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "1rem" }}>
        <div>
          <div style={{ fontSize: "0.8125rem", fontWeight: 600, color: "var(--text-label)" }}>Aurora background</div>
          <div style={{ fontSize: "0.7rem", color: "var(--text-muted)" }}>
            Softly shifting accent glow overlay. Auto-disables for reduced-motion visitors.
          </div>
        </div>
        <Toggle id="aurora-toggle" on={state.designAuroraBackground} onChange={(v) => setState({ ...state, designAuroraBackground: v })} />
      </div>

      <div className="divider" />

      {/* Template catalog */}
      <div style={{ marginBottom: "0.75rem" }}>
        <div className="cat-tabs" role="tablist" aria-label="Template categories">
          {(["all", ...categories] as const).map((cat) => (
            <button
              key={cat}
              className={`cat-tab${activeCategory === cat ? " active" : ""}`}
              role="tab"
              id={`template-cat-${cat}`}
              onClick={() => setActiveCat(cat)}
            >
              {cat === "all" ? "All" : cat.charAt(0).toUpperCase() + cat.slice(1)}
            </button>
          ))}
        </div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: "0.5rem", maxHeight: "320px", overflowY: "auto" }}>
        {filtered.map((tmpl) => (
          <button
            key={tmpl.key}
            id={`template-select-${tmpl.key}`}
            onClick={() => setState({ ...state, designTemplateKey: tmpl.key })}
            style={{
              border: `2px solid ${state.designTemplateKey === tmpl.key ? "var(--accent)" : "transparent"}`,
              borderRadius: "8px",
              overflow: "hidden",
              cursor: "pointer",
              background: "none",
              padding: 0,
              transition: "border-color 0.18s",
            }}
            aria-label={`Select template: ${tmpl.name}`}
            aria-pressed={state.designTemplateKey === tmpl.key}
          >
            <div
              style={{
                height: "52px",
                background: tmpl.bg,
                position: "relative",
              }}
            >
              {/* Accent bar under thumbnail */}
              <div style={{ position: "absolute", bottom: 0, left: 0, right: 0, height: "3px", background: state.designAccentColor || "var(--accent)" }} />
            </div>
            <div style={{ background: "var(--bg-elevated)", padding: "0.3rem", fontSize: "0.62rem", color: "var(--text-muted)", borderTop: "1px solid var(--border)", textAlign: "center", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {tmpl.name}
            </div>
          </button>
        ))}
      </div>

      <div className="divider" />

      {/* Section backgrounds */}
      <div style={{ marginBottom: "0.75rem" }}>
        <div style={{ fontSize: "0.8125rem", fontWeight: 600, color: "var(--text-label)" }}>Section backgrounds</div>
        <div style={{ fontSize: "0.7rem", color: "var(--text-muted)", margin: "0.25rem 0 0.75rem" }}>
          Give any band or card its own background color. Each starts at the template&apos;s default —
          tweak it here, or reset it back.
        </div>
        {SECTION_ROWS.map((row) => {
          const isBand = row.kind === "band";
          const override = isBand
            ? state.designBandBg?.[row.key as BandKey] ?? null
            : state.designCardBg?.[row.key as CardKey] ?? null;
          // Controls edit the override; with no override they start from a neutral value.
          const effective = override ?? { color: "#FFFFFF", alpha: 0.5 };
          return (
            <div key={row.key} style={{ display: "flex", alignItems: "center", gap: "0.5rem", marginBottom: "0.55rem" }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: "0.775rem", fontWeight: 600, color: "var(--text-primary)" }}>{row.label}</div>
                <div style={{ fontSize: "0.65rem", color: "var(--text-muted)" }}>
                  {isBand ? "Full-width band" : "Card / bar"}
                  {override ? "" : " · theme default"}
                </div>
              </div>
              <input
                type="color"
                id={`section-color-${row.key}`}
                aria-label={`${row.label} color`}
                value={effective.color}
                onChange={(e) => setSectionTint(row.key, row.kind, { ...effective, color: e.target.value })}
                style={{
                  width: "2.15rem",
                  height: "1.75rem",
                  padding: 0,
                  border: "1px solid var(--border)",
                  borderRadius: "6px",
                  background: "none",
                  cursor: "pointer",
                }}
              />
              <input
                type="range"
                min={0}
                max={100}
                id={`section-alpha-${row.key}`}
                aria-label={`${row.label} opacity`}
                value={Math.round(effective.alpha * 100)}
                onChange={(e) => setSectionTint(row.key, row.kind, { ...effective, alpha: Number(e.target.value) / 100 })}
                style={{ width: "72px", accentColor: "var(--accent)", cursor: "pointer" }}
              />
              <button
                type="button"
                id={`section-reset-${row.key}`}
                onClick={() => setSectionTint(row.key, row.kind, null)}
                disabled={!override}
                style={{
                  fontSize: "0.65rem",
                  padding: "0.3rem 0.55rem",
                  borderRadius: "6px",
                  border: "1px solid var(--border)",
                  background: "var(--bg-elevated)",
                  color: override ? "var(--text-secondary)" : "var(--text-muted)",
                  cursor: override ? "pointer" : "not-allowed",
                  opacity: override ? 1 : 0.6,
                }}
              >
                Reset
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ─── Main Editor ──────────────────────────────────────────────────────────────

export default function LeadMagnetEditorPage(props: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<div style={{ minHeight: "60vh" }} />}>
      <EditorPageContent {...props} />
    </Suspense>
  );
}

function EditorPageContent({ params }: { params: Promise<{ id: string }> }) {
  const routeParams = useParams();
  const resolvedParams = use(params);
  const id = typeof routeParams?.id === "string" ? routeParams.id : resolvedParams?.id ?? "lm1";
  const presetSlug = SLUG_BY_ID[id];
  const presetDefaults = useMemo(
    () => (presetSlug ? magnetStateForSlug(presetSlug) : INITIAL_STATE),
    [presetSlug],
  );
  const savedById = useFunnel(id);
  const savedBySlug = useFunnel(presetSlug ?? "");
  const saved = savedById ?? savedBySlug;

  const [activeTab, setActiveTab] = useState<TabKey>("content");

  // Deep link from the AI agent readiness check (R2): /lead-magnets/{id}/editor?tab=form-fields
  useEffect(() => {
    const wanted = new URLSearchParams(window.location.search).get("tab") as TabKey | null;
    /* eslint-disable react-hooks/set-state-in-effect -- reading the query string is an external system */
    if (wanted && TABS.some((t) => t.key === wanted)) setActiveTab(wanted);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, []);

  const [edits, setEdits] = useState<Record<string, PageState>>({});
  const [mobilePreview, setMobilePreview] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [isPublished, setIsPublished] = useState(id === "lm1" || id === "lm2");
  const [showPublishSuccessModal, setShowPublishSuccessModal] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  const state = edits[id] ?? saved ?? presetDefaults;
  const setState = (next: PageState | ((prev: PageState) => PageState)) => {
    setEdits((prev) => {
      const base = prev[id] ?? state;
      return { ...prev, [id]: typeof next === "function" ? next(base) : next };
    });
  };

  const storedSlug = getMagnetSlug(id);
  const slug = presetSlug ?? storedSlug ?? (slugify(state.headline) || "custom-funnel");

  useEffect(() => {
    if (!presetSlug && !storedSlug) setMagnetSlug(id, slug);
  }, [presetSlug, storedSlug, id, slug]);

  useEffect(() => {
    if (edits[id]) saveFunnel([id, slug], edits[id]);
  }, [edits, id, slug]);

  const handlePublish = () => {
    if (!state.pipelineId) {
      setState((prev) => ({ ...prev, pipelineId: "pipe-1", pipelineName: "Lead Magnet Leads" }));
    }
    setIsPublished(true);
    setShowPublishSuccessModal(true);
  };

  const handlePreview = () => {
    window.open(`/f/${slug}?preview=true`, "_blank");
  };

  const renderTabContent = () => {
    switch (activeTab) {
      case "content": return <ContentTab state={state} setState={setState} />;
      case "media": return <MediaTab state={state} setState={setState} />;
      case "layout": return <LayoutTab state={state} setState={setState} />;
      case "benefits": return <BenefitsTab state={state} setState={setState} />;
      case "social-proof": return <SocialProofTab state={state} setState={setState} />;
      case "boosters": return <BoostersTab state={state} setState={setState} />;
      case "testimonials": return <TestimonialsTab state={state} setState={setState} />;
      case "about-you": return <AboutYouTab state={state} setState={setState} />;
      case "form-fields": return <FormFieldsTab state={state} setState={setState} />;
      case "quiz": return <QuizTab state={state} setState={setState} />;
      case "thank-you": return <ThankYouTab state={state} setState={setState} slug={slug} />;
      case "tracking": return <TrackingTab />;
      case "design": return <DesignTab state={state} setState={setState} />;
      default: return null;
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "calc(100vh - 56px)", margin: "-2rem", overflow: "hidden" }}>
      {/* Editor Topbar */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          padding: "0.75rem 1.5rem",
          borderBottom: "1px solid var(--border)",
          background: "var(--bg-panel)",
          flexShrink: 0,
          gap: "1rem",
          flexWrap: "wrap",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "0.75rem", flexWrap: "wrap" }}>
          <Link href="/lead-magnets" style={{ fontSize: "0.8rem", color: "var(--text-muted)", textDecoration: "none" }}>
            ← Back
          </Link>
          <span style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>/</span>
          <span style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>
            Lead Magnets / <strong style={{ color: "var(--text-primary)" }}>{state.headline || "New customer offer"}</strong>
          </span>
          <span className={`badge ${isPublished ? "badge-success" : "badge-warning"}`}>
            {isPublished ? "Published" : "Draft"}
          </span>

          {/* Live Funnel Link in Topbar */}
          <div
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "0.35rem",
              padding: "0.25rem 0.6rem",
              background: isPublished ? "rgba(34, 197, 94, 0.1)" : "var(--bg-elevated)",
              border: `1px solid ${isPublished ? "rgba(34, 197, 94, 0.3)" : "var(--border)"}`,
              borderRadius: "var(--radius-pill)",
              fontSize: "0.72rem",
            }}
          >
            <span style={{ opacity: 0.7 }}>🔗</span>
            <a
              href={`/f/${slug}`}
              target="_blank"
              rel="noopener noreferrer"
              style={{
                color: isPublished ? "#4ADE80" : "var(--text-secondary)",
                textDecoration: "none",
                fontWeight: 600,
              }}
              title="Open public funnel"
              id="topbar-funnel-link"
            >
              /f/{slug}
            </a>
            <button
              onClick={() => {
                const origin = typeof window !== "undefined" ? window.location.origin : "http://localhost:3000";
                navigator.clipboard.writeText(`${origin}/f/${slug}`);
                setCopiedLink(true);
                setTimeout(() => setCopiedLink(false), 2000);
              }}
              className="btn-ghost"
              style={{ padding: "0.1rem 0.35rem", fontSize: "0.65rem", color: copiedLink ? "#4ADE80" : "var(--text-muted)" }}
              id="topbar-copy-link-btn"
              title="Copy public funnel URL"
            >
              {copiedLink ? "✓ Copied" : "📋"}
            </button>
            <a
              href={`/f/${slug}`}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-ghost"
              style={{ padding: "0.1rem 0.3rem", fontSize: "0.7rem", color: isPublished ? "#4ADE80" : "var(--text-muted)" }}
              title="Open in new window"
            >
              ↗
            </a>
          </div>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: "0.625rem" }}>
          {/* Desktop/Mobile toggle */}
          <div style={{ display: "flex", border: "1px solid var(--border)", borderRadius: "var(--radius-md)", overflow: "hidden" }}>
            <button
              onClick={() => setMobilePreview(false)}
              style={{ padding: "0.375rem 0.625rem", background: !mobilePreview ? "var(--accent-glow)" : "transparent", color: !mobilePreview ? "var(--accent-light)" : "var(--text-muted)", border: "none", cursor: "pointer", fontSize: "0.75rem" }}
              id="desktop-preview-btn"
              title="Desktop preview"
            >
              🖥
            </button>
            <button
              onClick={() => setMobilePreview(true)}
              style={{ padding: "0.375rem 0.625rem", background: mobilePreview ? "var(--accent-glow)" : "transparent", color: mobilePreview ? "var(--accent-light)" : "var(--text-muted)", border: "none", cursor: "pointer", fontSize: "0.75rem" }}
              id="mobile-preview-btn"
              title="Mobile preview"
            >
              📱
            </button>
          </div>

          <button
            className="btn-secondary"
            style={{ fontSize: "0.8rem", cursor: "pointer" }}
            id="page-builder-btn"
            title="Open the visual drag-and-drop page builder"
            onClick={() => window.open(`/lead-magnets/${id}/builder`, "_blank")}
          >
            🧱 Page Builder
          </button>
          <button className="btn-secondary" style={{ fontSize: "0.8rem" }} id="preview-page-btn" onClick={handlePreview}>
            Preview ↗
          </button>
          <button
            className="btn-primary"
            style={{ fontSize: "0.8rem", cursor: "pointer" }}
            onClick={handlePublish}
            id="publish-btn"
            title="Publish this lead magnet and activate public link"
          >
            {isPublished ? "✓ Published (Update)" : "Publish"}
          </button>
        </div>
      </div>

      {/* Editor Body */}
      <div style={{ display: "flex", flex: 1, overflow: "hidden" }}>
        {/* Tab rail (left) */}
        <div
          style={{
            width: "172px",
            background: "var(--bg-panel)",
            borderRight: "1px solid var(--border)",
            overflowY: "auto",
            display: "flex",
            flexDirection: "column",
            flexShrink: 0,
          }}
        >
          <div style={{ flex: 1, padding: "0.5rem" }}>
            {TABS.map((tab) => (
              <button
                key={tab.key}
                id={`editor-tab-${tab.key}`}
                role="tab"
                aria-selected={activeTab === tab.key}
                onClick={() => setActiveTab(tab.key)}
                style={{
                  width: "100%",
                  display: "flex",
                  alignItems: "center",
                  gap: "0.5rem",
                  padding: "0.5rem 0.625rem",
                  borderRadius: "var(--radius-md)",
                  background: activeTab === tab.key ? "var(--accent-glow)" : "transparent",
                  color: activeTab === tab.key ? "var(--accent-light)" : "var(--text-secondary)",
                  border: activeTab === tab.key ? "1px solid var(--border-accent)" : "1px solid transparent",
                  fontSize: "0.775rem",
                  fontWeight: activeTab === tab.key ? 600 : 400,
                  cursor: "pointer",
                  textAlign: "left",
                  marginBottom: "2px",
                  transition: "all 0.18s",
                }}
              >
                <span style={{ fontSize: "0.875rem" }}>{tab.emoji}</span>
                {tab.label}
              </button>
            ))}
          </div>

          {/* Delete magnet — danger zone, bottom of rail */}
          <div style={{ padding: "0.5rem", borderTop: "1px solid var(--border)" }}>
            <button
              onClick={() => setShowDeleteConfirm(true)}
              style={{
                width: "100%",
                display: "flex",
                alignItems: "center",
                gap: "0.5rem",
                padding: "0.5rem 0.625rem",
                borderRadius: "var(--radius-md)",
                background: "rgba(239,68,68,0.08)",
                color: "#F87171",
                border: "1px solid rgba(239,68,68,0.2)",
                fontSize: "0.775rem",
                fontWeight: 500,
                cursor: "pointer",
                textAlign: "left",
              }}
              id="delete-magnet-btn"
            >
              <span>🗑️</span>
              Delete magnet
            </button>
          </div>
        </div>

        {/* Tab content panel */}
        <div
          style={{
            width: "320px",
            background: "var(--bg-base)",
            borderRight: "1px solid var(--border)",
            overflowY: "auto",
            padding: "1.25rem",
            flexShrink: 0,
          }}
        >
          <div style={{ marginBottom: "1rem" }}>
            <h2 style={{ fontSize: "0.9375rem", fontWeight: 700, color: "var(--text-primary)", margin: 0 }}>
              {TABS.find((t) => t.key === activeTab)?.emoji}{" "}
              {TABS.find((t) => t.key === activeTab)?.label}
            </h2>
            {TABS.find((t) => t.key === activeTab)?.sub ? (
              <div style={{ fontSize: "0.7rem", color: "var(--text-muted)", marginTop: "0.2rem" }}>
                {TABS.find((t) => t.key === activeTab)?.sub}
              </div>
            ) : null}
          </div>
          {renderTabContent()}
        </div>

        {/* Live preview */}
        <div
          style={{
            flex: 1,
            background: "var(--bg-base)",
            display: "flex",
            alignItems: "flex-start",
            justifyContent: "center",
            padding: "1.5rem",
            overflowY: "auto",
          }}
        >
          <div
            style={{
              width: mobilePreview ? "375px" : "100%",
              maxWidth: mobilePreview ? "375px" : "720px",
              transition: "width 0.3s",
            }}
          >
            {activeTab === "thank-you" ? (
              <ThankYouView state={state} mode="preview" />
            ) : (
              <FunnelLanding state={state} mode="preview" />
            )}
          </div>
        </div>
      </div>

      {/* Delete confirm modal */}
      {showDeleteConfirm && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0,0,0,0.7)",
            backdropFilter: "blur(4px)",
            zIndex: 200,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <div className="card" style={{ width: "100%", maxWidth: "400px", padding: "2rem", textAlign: "center" }}>
            <div style={{ fontSize: "2rem", marginBottom: "0.75rem" }}>🗑️</div>
            <h2 style={{ fontSize: "1.1rem", fontWeight: 700, marginBottom: "0.5rem" }}>Delete this magnet?</h2>
            <p style={{ fontSize: "0.8rem", color: "var(--text-muted)", marginBottom: "1.5rem" }}>
              This action cannot be undone. Lead data for this page will be preserved.
            </p>
            <div style={{ display: "flex", gap: "0.75rem" }}>
              <button className="btn-secondary" style={{ flex: 1 }} onClick={() => setShowDeleteConfirm(false)} id="cancel-delete-btn">
                Cancel
              </button>
              <button className="btn-danger" style={{ flex: 1 }} id="confirm-delete-btn">
                Yes, delete
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Publish Success Modal */}
      {showPublishSuccessModal && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0, 0, 0, 0.78)",
            backdropFilter: "blur(6px)",
            zIndex: 1000,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: "1rem",
          }}
          onClick={() => setShowPublishSuccessModal(false)}
          role="dialog"
          aria-modal="true"
        >
          <div
            className="card animate-fade-up"
            style={{
              width: "100%",
              maxWidth: "520px",
              padding: "2rem",
              background: "var(--bg-card)",
              border: "1px solid var(--border-accent)",
              boxShadow: "0 25px 60px rgba(0, 0, 0, 0.6), 0 0 35px var(--accent-glow)",
              textAlign: "center",
              position: "relative",
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <button
              onClick={() => setShowPublishSuccessModal(false)}
              className="btn-ghost"
              style={{ position: "absolute", top: "1rem", right: "1rem", padding: "0.35rem", borderRadius: "50%" }}
              aria-label="Close modal"
            >
              ✕
            </button>

            <div
              style={{
                width: "3.75rem",
                height: "3.75rem",
                borderRadius: "50%",
                background: "rgba(34, 197, 94, 0.15)",
                border: "1px solid rgba(34, 197, 94, 0.4)",
                color: "#22C55E",
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                fontSize: "1.75rem",
                marginBottom: "1rem",
              }}
            >
              ✓
            </div>

            <h2 style={{ fontSize: "1.3rem", fontWeight: 700, color: "var(--text-primary)", marginBottom: "0.5rem" }}>
              Your Lead Magnet is Live!
            </h2>
            <p style={{ fontSize: "0.85rem", color: "var(--text-muted)", marginBottom: "1.5rem", lineHeight: 1.5 }}>
              Your opt-in page is now published and accessible online. Share this link on ads, WhatsApp, and social media to capture leads directly into your CRM.
            </p>

            {/* Funnel Link Box */}
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: "0.5rem",
                padding: "0.625rem 0.875rem",
                background: "var(--bg-elevated)",
                border: "1px solid var(--border)",
                borderRadius: "var(--radius-md)",
                marginBottom: "1.5rem",
              }}
            >
              <span style={{ fontSize: "1rem" }}>🔗</span>
              <input
                readOnly
                value={`${typeof window !== "undefined" ? window.location.origin : "http://localhost:3000"}/f/${slug}`}
                style={{
                  background: "transparent",
                  border: "none",
                  color: "#4ADE80",
                  fontWeight: 600,
                  fontSize: "0.85rem",
                  flex: 1,
                  outline: "none",
                }}
                id="modal-funnel-url-input"
              />
              <button
                className="btn-primary"
                style={{ fontSize: "0.75rem", padding: "0.35rem 0.75rem" }}
                onClick={() => {
                  const origin = typeof window !== "undefined" ? window.location.origin : "http://localhost:3000";
                  navigator.clipboard.writeText(`${origin}/f/${slug}`);
                  setCopiedLink(true);
                  setTimeout(() => setCopiedLink(false), 2000);
                }}
                id="modal-copy-link-btn"
              >
                {copiedLink ? "✓ Copied!" : "Copy Link"}
              </button>
            </div>

            <div style={{ display: "flex", gap: "0.75rem" }}>
              <button className="btn-secondary" style={{ flex: 1 }} onClick={() => setShowPublishSuccessModal(false)}>
                Back to Editor
              </button>
              <a
                href={`/f/${slug}`}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-primary"
                style={{ flex: 1, textDecoration: "none", display: "inline-flex", alignItems: "center", justifyContent: "center", gap: "0.375rem" }}
                id="modal-visit-live-funnel-btn"
              >
                Open Live Funnel ↗
              </a>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
