"use client";

/**
 * Widget registry (plan §7.2 / §5.3): each widget declares its props schema
 * (drives the inspector Content tab), defaults and a render function shared by
 * the editor canvas and the published page.
 */
import { createElement, useEffect, useRef, useState, type ReactNode } from "react";
import { submitLead } from "@/components/pipeline/store";
import { recordLead } from "@/components/funnel/storage";
import { CheckoutWindow, formatPrice, useProduct } from "@/components/digital-products/checkout";
import { embedProviderOf, embedUrl, IMAGE_ACCEPT, isInstagramPostUrl, isVideoFileUrl, placeholderImage, uploadMedia } from "./media";
import type { ElementTypeName, NodeStyle, Props } from "./model";
import { useVideoWatch } from "./video-watch";
import { clock, offerOf } from "./video-offer";
import { sanitizeHtml, sanitizeSvg } from "./sanitize";
import { platformByKey, socialIconStyle, type SocialVariant } from "./social-presets";
import { timerBoxStyle, type TimerVariant } from "./timer-presets";
import { progressBarStyle, type ProgressVariant } from "./progress-presets";

// ─── Schema types ─────────────────────────────────────────────────────────────

export type PropType = "text" | "textarea" | "number" | "select" | "toggle" | "list" | "color" | "digitalProduct";

export interface PropField {
  key: string;
  label: string;
  type: PropType;
  options?: Array<{ value: string; label: string }>;
  placeholder?: string;
  help?: string;
}

export interface RenderCtx {
  mode: "editor" | "preview" | "live";
  selected: boolean;
  /** The element being drawn. */
  nodeId?: string;
  navigate(pageId: string): void;
  onEditText(propKey: string, value: string): void;
  /** Lets widgets update their own props (e.g. self-hosted image uploads). */
  onPatchProps?(patch: Props): void;
  pipelineId: string | null;
  /** Published pages only: true for the first headline of the page (it becomes the H1). */
  claimH1?(): boolean;
}

export interface WidgetDef {
  type: ElementTypeName;
  name: string;
  category: "text" | "media" | "buttons" | "forms" | "conversion" | "layout" | "blog" | "custom" | "store";
  icon: string;
  /** Shows the "New" badge on the Quick Add tile (plan §5.3). */
  isNew?: boolean;
  defaultProps: Props;
  fields: PropField[];
  defaultStyles?: NodeStyle;
  render: (props: Props, ctx: RenderCtx) => ReactNode;
}

// ─── Inline text editing helper ───────────────────────────────────────────────

function EditableText({
  tag,
  value,
  propKey,
  ctx,
  style,
}: {
  tag: "h1" | "h2" | "p" | "span";
  value: string;
  propKey: string;
  ctx: RenderCtx;
  style?: React.CSSProperties;
}) {
  const editing = ctx.mode === "editor" && ctx.selected;

  return createElement(
    tag,
    {
      suppressContentEditableWarning: true,
      contentEditable: editing,
      spellCheck: false,
      style: { outline: editing ? "1px dashed var(--accent)" : undefined, cursor: editing ? "text" : undefined, ...style },
      onBlur: (e: React.FocusEvent<HTMLElement>) => {
        if (!editing) return;
        const next = e.currentTarget.textContent ?? "";
        if (next !== value) ctx.onEditText(propKey, next);
      },
      onKeyDown: (e: React.KeyboardEvent<HTMLElement>) => {
        // Keep editor shortcuts (Space/Delete/Ctrl+D…) out of inline text editing
        // so every typing key applies to the text (plan §12).
        e.stopPropagation();
        if (e.key === "Enter" && !e.shiftKey) {
          e.preventDefault();
          (e.currentTarget as HTMLElement).blur();
        }
      },
    },
    value,
  );
}

// ─── Form widget (plan §5.8 — posts to pipeline CRM with consent) ─────────────

function FormWidget({ props, ctx }: { props: Props; ctx: RenderCtx }) {
  const [values, setValues] = useState({ name: "", email: "", phone: "" });
  const [consent, setConsent] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (done) {
    return (
      <div style={{ padding: "24px", textAlign: "center", border: "1px solid var(--accent)", borderRadius: "var(--radius)" }}>
        <div style={{ fontSize: "1.15rem", fontWeight: 800, marginBottom: 6 }}>✓</div>
        <div style={{ fontWeight: 700 }}>{props.successMessage || "You're all set!"}</div>
      </div>
    );
  }

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (ctx.mode === "editor") return;
    if (!values.name.trim()) {
      setError("Please enter your name.");
      return;
    }
    if (props.consentEnabled && !consent) {
      setError("Please agree to be contacted to continue.");
      return;
    }
    setError(null);
    // Preview mode runs the full flow in a sandbox: validation + success path,
    // but no lead is created (plan §8 "safe forms").
    if (ctx.mode === "preview") {
      setDone(true);
      return;
    }
    recordLead(values.name);
    // A funnel step: remember that this visitor converted, so the campaign link can send them elsewhere next time.
    if (props.funnelId) document.cookie = `fnl_done_${String(props.funnelId)}=1; path=/; max-age=31536000; samesite=lax`;
    if (ctx.pipelineId) {
      submitLead({
        pipelineId: ctx.pipelineId,
        name: values.name,
        email: props.showEmail ? values.email : "",
        phone: props.showPhone ? values.phone : "",
        formSnapshot: [
          { question: "Name", fieldType: "text", answer: values.name, order: 0 },
          { question: "Email", fieldType: "email", answer: props.showEmail ? values.email : "", order: 1 },
          { question: "Phone", fieldType: "phone", answer: props.showPhone ? values.phone : "", order: 2 },
        ],
        sourceMeta: {
          pageTitle: typeof document !== "undefined" ? document.title || undefined : undefined,
          url: typeof window !== "undefined" ? window.location.href : undefined,
          funnelId: props.funnelId ? String(props.funnelId) : undefined,
        },
        consent: props.consentEnabled
          ? {
              channels: ["sms", "call", "email"],
              text: props.consentText ? String(props.consentText) : undefined,
              consented: true,
            }
          : undefined,
        dedupeWindowHours: 48,
      });
    }
    setDone(true);
    const after = props.afterSubmit || "message";
    if (after === "page" && props.pageId) ctx.navigate(String(props.pageId));
    else if (after === "url" && props.url && typeof window !== "undefined") window.location.href = String(props.url);
  };

  const inputStyle: NodeStyle = {
    width: "100%",
    padding: "12px 14px",
    borderRadius: "var(--radius)",
    border: "1px solid var(--muted)",
    background: "var(--surface, rgba(255,255,255,0.06))",
    color: "var(--text)",
    fontSize: "0.95rem",
    boxSizing: "border-box",
    marginBottom: "10px",
  };

  return (
    <form
      noValidate
      onSubmit={submit}
      style={{
        width: "100%",
        padding: "24px",
        borderRadius: "var(--radius)",
        border: "1px solid var(--border-color, rgba(255,255,255,0.12))",
        background: "var(--surface, rgba(255,255,255,0.05))",
        boxSizing: "border-box",
      }}
    >
      {!ctx.pipelineId && ctx.mode === "editor" && (
        <div style={{ fontSize: "0.75rem", fontWeight: 700, color: "#F59E0B", marginBottom: 12 }}>
          ⚠ Pipeline required — link a pipeline before publishing (lead capture is disabled).
        </div>
      )}
      {props.title ? <div style={{ fontSize: "1.15rem", fontWeight: 800, marginBottom: 14 }}>{props.title}</div> : null}
      <input
        style={inputStyle}
        placeholder="Your name"
        aria-label="Name"
        value={values.name}
        onChange={(e) => setValues((v) => ({ ...v, name: e.target.value }))}
      />
      {props.showEmail !== false && (
        <input
          style={inputStyle}
          type="email"
          placeholder="you@example.com"
          aria-label="Email"
          value={values.email}
          onChange={(e) => setValues((v) => ({ ...v, email: e.target.value }))}
        />
      )}
      {props.showPhone && (
        <input
          style={inputStyle}
          type="tel"
          placeholder="10-digit mobile number"
          aria-label="Phone"
          value={values.phone}
          onChange={(e) => setValues((v) => ({ ...v, phone: e.target.value }))}
        />
      )}
      {props.consentEnabled && (
        <label style={{ display: "flex", gap: 8, fontSize: "0.72rem", color: "var(--muted)", margin: "6px 0 12px", alignItems: "flex-start" }}>
          <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} style={{ marginTop: 2 }} />
          <span>{props.consentText || "I agree to be contacted about this enquiry."}</span>
        </label>
      )}
      {error && <div style={{ fontSize: "0.78rem", color: "var(--destructive, #F87171)", marginBottom: 10 }}>{error}</div>}
      <button
        type="submit"
        style={{
          width: "100%",
          padding: "13px 18px",
          borderRadius: "var(--radius)",
          border: "none",
          background: "var(--btn-bg)",
          color: "var(--btn-text)",
          fontSize: "1rem",
          fontWeight: 800,
          cursor: ctx.mode === "editor" ? "default" : "pointer",
        }}
      >
        {props.buttonText || "Get Instant Free Access"}
      </button>
    </form>
  );
}

// ─── FAQ widget ───────────────────────────────────────────────────────────────

function FaqWidget({ items }: { items: Array<{ q: string; a: string }> }) {
  return (
    <div style={{ width: "100%", display: "flex", flexDirection: "column", gap: 8 }}>
      {items.map((item, i) => (
        <details
          key={i}
          style={{
            border: "1px solid var(--border-color, rgba(255,255,255,0.12))",
            borderRadius: "var(--radius)",
            background: "var(--surface, rgba(255,255,255,0.05))",
            padding: "12px 16px",
          }}
        >
          <summary style={{ cursor: "pointer", fontWeight: 700 }}>{item.q || "Question"}</summary>
          <p style={{ margin: "8px 0 0", color: "var(--muted)" }}>{item.a}</p>
        </details>
      ))}
    </div>
  );
}

// ─── Video widget (self-hosted or embed) with a center Start button ──────────

function withAutoplay(src: string): string {
  return `${src}${src.includes("?") ? "&" : "?"}autoplay=1`;
}

function VideoWidget({ props, nodeId, editing }: { props: Props; nodeId: string; editing: boolean }) {
  const url = String(props.url ?? "");
  const showStart = props.showPlayButton !== false;
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [embedSrc, setEmbedSrc] = useState<string | null>(null);
  const frameRef = useRef<HTMLIFrameElement | null>(null);
  const watchedSrc = embedSrc ?? embedUrl(url);
  const offer = offerOf(props);
  const { tracked: watching, recorded, offerReached, clicked } = useVideoWatch(videoRef, frameRef, nodeId, isVideoFileUrl(url) ? url : watchedSrc, isVideoFileUrl(url) ? null : embedProviderOf(watchedSrc), offer && !editing ? offer.at : null);
  // A followed player (watched, or waited on for its button) is bound to one frame and needs YouTube's player script switched on.
  const followed = watching || (!!offer && !editing);

  // Start-button design options (color, size, opacity, shadow).
  const size = Math.min(180, Math.max(24, Number(props.playButtonSize) || 58));
  const buttonColor = String(props.playButtonColor ?? "").trim();
  const iconColor = String(props.playButtonIconColor ?? "").trim() || "#FFFFFF";
  const opacity = Math.min(1, Math.max(0, (Number(props.playButtonOpacity) || 100) / 100));
  const shadow = props.playButtonShadow !== false;

  const startButtonStyle: React.CSSProperties = {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    margin: "auto",
    width: size,
    height: size,
    borderRadius: "50%",
    border: "none",
    background: buttonColor || "linear-gradient(135deg, var(--accent), color-mix(in srgb, var(--accent) 55%, #000))",
    color: iconColor,
    fontSize: Math.round(size * 0.34),
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    paddingLeft: Math.round(size * 0.06),
    opacity,
    cursor: "pointer",
    boxShadow: shadow ? "0 12px 28px color-mix(in srgb, var(--accent) 45%, transparent)" : "none",
    transition: "transform 0.18s",
  };

  if (!url) {
    return (
      <div
        style={{
          width: "100%",
          aspectRatio: "16 / 9",
          borderRadius: "var(--radius)",
          border: "1px dashed var(--muted)",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          color: "var(--muted)",
        }}
      >
        Video — upload or set a URL in Content
      </div>
    );
  }

  // Self-hosted uploads and direct file URLs play in a real <video> element
  // (served with range support, so seeking works); everything else embeds.
  const isFile = isVideoFileUrl(url);
  const awaitingStart = isFile ? !playing : !embedSrc;
  const frameSrc = isFile ? "" : watchedSrc;
  const provider = isFile ? null : embedProviderOf(frameSrc);

  return (
    <div style={{ position: "relative", width: "100%" }}>
      {isFile ? (
        <video
          ref={videoRef}
          src={url}
          controls
          playsInline
          preload="metadata"
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onEnded={() => setPlaying(false)}
          style={{ width: "100%", borderRadius: "var(--radius)", display: "block", background: "#000" }}
        />
      ) : (
        <iframe
          // A tracked player is bound to one frame, so a new address gets a new one.
          key={followed ? frameSrc : "video"}
          ref={frameRef}
          // YouTube only answers its player script when asked to in the address.
          src={followed && provider === "youtube" ? `${frameSrc}${frameSrc.includes("?") ? "&" : "?"}enablejsapi=1` : frameSrc}
          title="Video"
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; picture-in-picture"
          allowFullScreen
          style={{ width: "100%", aspectRatio: "16 / 9", border: "none", borderRadius: "var(--radius)", display: "block" }}
        />
      )}
      {showStart && awaitingStart && (
        <button
          type="button"
          aria-label="Start video"
          title="Start video"
          onClick={() => {
            if (isFile) {
              const attempt = videoRef.current?.play();
              if (attempt && typeof attempt.then === "function") attempt.catch(() => undefined);
            } else {
              setEmbedSrc(withAutoplay(embedUrl(url)));
            }
          }}
          style={startButtonStyle}
        >
          ▶
        </button>
      )}
      {recorded && (isFile || provider) && <p style={{ margin: "6px 0 0", fontSize: "0.72rem", color: "var(--muted)" }}>Your viewing of this video may be recorded, and linked to your details if you send a form here or opened a link sent to you.</p>}
      {offer && (offerReached || editing) && (
        <div style={{ marginTop: 14, textAlign: "center" }}>
          <a
            href={editing ? undefined : offer.url}
            onClick={clicked}
            style={{ display: "inline-block", padding: "14px 28px", borderRadius: "var(--radius)", background: "var(--button-bg, var(--accent))", color: "var(--button-text, #fff)", fontWeight: 800, textDecoration: "none" }}
          >
            {offer.text}
          </a>
          {editing ? <p style={{ margin: "6px 0 0", fontSize: "0.72rem", color: "var(--muted)" }}>Visitors see this button at {clock(offer.at)} of the video.</p> : null}
        </div>
      )}
    </div>
  );
}

// ─── Blog posts · category nav · social share · subscribe · image slider ─────

function BlogPostsWidget({ props }: { props: Props }) {
  const items = (Array.isArray(props.items) ? props.items : []).map((raw) => {
    const parts = String(raw).split("|");
    return { title: (parts[0] ?? "").trim(), excerpt: (parts[1] ?? "").trim(), date: (parts[2] ?? "").trim() };
  });

  return (
    <div style={{ width: "100%" }}>
      {String(props.title ?? "").trim() ? (
        <div style={{ fontSize: "1.25rem", fontWeight: 800, marginBottom: 12, color: "var(--text)" }}>{String(props.title)}</div>
      ) : null}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 220px), 1fr))", gap: 12 }}>
        {items.map((post, i) => (
          <article
            key={i}
            style={{
              padding: 16,
              borderRadius: "var(--radius)",
              border: "1px solid var(--border-color, rgba(255,255,255,0.12))",
              background: "var(--surface, rgba(255,255,255,0.05))",
              display: "flex",
              flexDirection: "column",
              gap: 8,
            }}
          >
            {post.date && <div style={{ fontSize: "0.68rem", color: "var(--muted)", letterSpacing: "0.04em" }}>{post.date}</div>}
            <div style={{ fontWeight: 800, fontSize: "1rem", color: "var(--text)" }}>{post.title || "Post title"}</div>
            {post.excerpt && <div style={{ fontSize: "0.82rem", color: "var(--muted)", lineHeight: 1.6 }}>{post.excerpt}</div>}
            <div style={{ marginTop: "auto", fontSize: "0.78rem", fontWeight: 700, color: "var(--accent)" }}>
              {String(props.buttonText ?? "Read more")} →
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}

function CategoryNavWidget({ props }: { props: Props }) {
  const items = (Array.isArray(props.items) ? props.items : []).map((s) => String(s).trim()).filter(Boolean);
  return (
    <nav aria-label="Categories" style={{ width: "100%", display: "flex", flexWrap: "wrap", gap: 8 }}>
      {items.map((label, i) => (
        <a
          key={`${label}-${i}`}
          href="#"
          onClick={(e) => e.preventDefault()}
          style={{
            padding: "7px 14px",
            borderRadius: 999,
            border: "1px solid var(--border-color, rgba(255,255,255,0.16))",
            background: i === 0 ? "var(--accent)" : "rgba(255,255,255,0.06)",
            color: i === 0 ? "var(--btn-text)" : "var(--text)",
            fontSize: "0.8rem",
            fontWeight: 700,
            textDecoration: "none",
          }}
        >
          {label}
        </a>
      ))}
    </nav>
  );
}

const SHARE_NETWORKS: Record<string, { glyph: string; label: string; url: (page: string) => string }> = {
  facebook: { glyph: "f", label: "Facebook", url: (u) => `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(u)}` },
  x: { glyph: "𝕏", label: "X", url: (u) => `https://twitter.com/intent/tweet?url=${encodeURIComponent(u)}` },
  linkedin: { glyph: "in", label: "LinkedIn", url: (u) => `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(u)}` },
  whatsapp: { glyph: "wa", label: "WhatsApp", url: (u) => `https://wa.me/?text=${encodeURIComponent(u)}` },
  email: { glyph: "✉", label: "Email", url: (u) => `mailto:?subject=${encodeURIComponent("Take a look at this")}&body=${encodeURIComponent(u)}` },
};

function ShareWidget({ props, ctx }: { props: Props; ctx: RenderCtx }) {
  const [copied, setCopied] = useState(false);
  const networks = (Array.isArray(props.networks) ? props.networks : []).map((n) => String(n).trim().toLowerCase());
  const currentPage = () => (typeof window !== "undefined" ? window.location.href : "");

  return (
    <div style={{ width: "100%", display: "flex", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
      {String(props.label ?? "").trim() ? (
        <span style={{ fontSize: "0.82rem", fontWeight: 700, color: "var(--muted)" }}>{String(props.label)}</span>
      ) : null}
      {networks.map((key) => {
        const network = SHARE_NETWORKS[key];
        if (!network) return null;
        return (
          <a
            key={key}
            href={network.url(currentPage())}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`Share on ${network.label}`}
            title={`Share on ${network.label}`}
            onClick={(e) => {
              if (ctx.mode === "editor") e.preventDefault();
            }}
            style={{
              width: 38,
              height: 38,
              borderRadius: "50%",
              border: "1px solid var(--border-color, rgba(255,255,255,0.16))",
              background: "var(--surface, rgba(255,255,255,0.06))",
              color: "var(--text)",
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: "0.85rem",
              fontWeight: 800,
              textDecoration: "none",
            }}
          >
            {network.glyph}
          </a>
        );
      })}
      {networks.includes("copy") && (
        <button
          type="button"
          aria-label="Copy link"
          title="Copy link"
          onClick={() => {
            if (typeof navigator !== "undefined" && navigator.clipboard) {
              void navigator.clipboard.writeText(currentPage()).then(() => setCopied(true));
            }
          }}
          style={{
            width: 38,
            height: 38,
            borderRadius: "50%",
            border: "1px solid var(--border-color, rgba(255,255,255,0.16))",
            background: copied ? "var(--accent)" : "rgba(255,255,255,0.06)",
            color: copied ? "var(--btn-text)" : "var(--text)",
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            fontSize: "0.85rem",
            cursor: "pointer",
          }}
        >
          {copied ? "✓" : "⧉"}
        </button>
      )}
    </div>
  );
}

function SubscribeWidget({ props, ctx }: { props: Props; ctx: RenderCtx }) {
  const [email, setEmail] = useState("");
  const [consent, setConsent] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (done) {
    return (
      <div style={{ width: "100%", padding: 18, textAlign: "center", border: "1px solid var(--accent)", borderRadius: "var(--radius)" }}>
        <div style={{ fontSize: "1.15rem", fontWeight: 800, marginBottom: 4 }}>✓</div>
        <div style={{ fontWeight: 700, color: "var(--text)" }}>{String(props.successMessage ?? "You're subscribed!")}</div>
      </div>
    );
  }

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (ctx.mode === "editor") return;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setError("Please enter a valid email address.");
      return;
    }
    if (props.showConsent !== false && !consent) {
      setError("Please agree to receive emails to continue.");
      return;
    }
    setError(null);
    // Preview mode is sandboxed — no lead is created (plan §8).
    if (ctx.mode === "preview") {
      setDone(true);
      return;
    }
    recordLead(email);
    if (ctx.pipelineId) {
      submitLead({
        pipelineId: ctx.pipelineId,
        name: email,
        email,
        phone: "",
        formSnapshot: [{ question: "Email", fieldType: "email", answer: email, order: 0 }],
        sourceMeta: {
          pageTitle: typeof document !== "undefined" ? document.title || undefined : undefined,
          url: typeof window !== "undefined" ? window.location.href : undefined,
        },
        consent: props.showConsent !== false ? { channels: ["email"], text: props.consentText ? String(props.consentText) : undefined, consented: true } : undefined,
        dedupeWindowHours: 48,
      });
    }
    setDone(true);
  };

  return (
    <form
      noValidate
      onSubmit={submit}
      style={{
        width: "100%",
        padding: 18,
        borderRadius: "var(--radius)",
        border: "1px solid var(--border-color, rgba(255,255,255,0.12))",
        background: "var(--surface, rgba(255,255,255,0.05))",
        boxSizing: "border-box",
      }}
    >
      {String(props.title ?? "").trim() ? (
        <div style={{ fontSize: "1.05rem", fontWeight: 800, marginBottom: 10, color: "var(--text)" }}>{String(props.title)}</div>
      ) : null}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <input
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder={String(props.placeholder ?? "Your email address")}
          aria-label="Email address"
          style={{
            flex: "1 1 200px",
            padding: "11px 14px",
            borderRadius: "var(--radius)",
            border: "1px solid var(--muted)",
            background: "var(--surface, rgba(255,255,255,0.06))",
            color: "var(--text)",
            fontSize: "0.92rem",
            boxSizing: "border-box",
          }}
        />
        <button
          type="submit"
          style={{
            padding: "11px 20px",
            borderRadius: "var(--radius)",
            border: "none",
            background: "var(--btn-bg)",
            color: "var(--btn-text)",
            fontWeight: 800,
            cursor: ctx.mode === "editor" ? "default" : "pointer",
          }}
        >
          {String(props.buttonText ?? "Subscribe")}
        </button>
      </div>
      {props.showConsent !== false && (
        <label style={{ display: "flex", gap: 8, fontSize: "0.68rem", color: "var(--muted)", marginTop: 10, alignItems: "flex-start" }}>
          <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} style={{ marginTop: 2 }} />
          <span>{String(props.consentText ?? "I agree to receive emails and can unsubscribe at any time.")}</span>
        </label>
      )}
      {error && <div style={{ fontSize: "0.75rem", color: "var(--destructive, #F87171)", marginTop: 8 }}>{error}</div>}
    </form>
  );
}

function ImageSliderWidget({ props }: { props: Props }) {
  const slides = (Array.isArray(props.items) ? props.items : []).map((raw) => {
    const parts = String(raw).split("|");
    return { url: (parts[0] ?? "").trim(), caption: (parts.slice(1).join("|") ?? "").trim() };
  });
  const [index, setIndex] = useState(0);
  const autoplay = props.autoplay !== false;
  const interval = Math.max(1000, Number(props.interval) || 4000);
  const count = slides.length;

  useEffect(() => {
    if (!autoplay || count <= 1) return;
    const timer = window.setInterval(() => setIndex((i) => (i + 1) % count), interval);
    return () => window.clearInterval(timer);
  }, [autoplay, interval, count]);

  if (!count) {
    return (
      <div
        style={{
          width: "100%",
          aspectRatio: "16 / 9",
          borderRadius: "var(--radius)",
          border: "1px dashed var(--muted)",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          color: "var(--muted)",
        }}
      >
        Image Slider — add slides (URL | caption) in Content
      </div>
    );
  }

  const safeIndex = index % count;
  const slide = slides[safeIndex];

  return (
    <div style={{ width: "100%", position: "relative", borderRadius: "var(--radius)", overflow: "hidden", background: "rgba(0,0,0,0.35)" }}>
      <div style={{ width: "100%", aspectRatio: "16 / 9", position: "relative" }}>
        {slide.url ? (
          <img src={slide.url} alt={slide.caption || `Slide ${safeIndex + 1}`} style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
        ) : (
          <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", color: "var(--muted)" }}>
            Slide {safeIndex + 1} — set an image URL
          </div>
        )}
        {slide.caption && (
          <div
            style={{
              position: "absolute",
              left: 0,
              right: 0,
              bottom: 0,
              padding: "10px 14px",
              background: "linear-gradient(180deg, transparent, rgba(0,0,0,0.65))",
              color: "#fff",
              fontSize: "0.85rem",
              fontWeight: 700,
            }}
          >
            {slide.caption}
          </div>
        )}
      </div>

      {count > 1 && (
        <>
          <button
            type="button"
            aria-label="Previous slide"
            onClick={() => setIndex((i) => (i - 1 + count) % count)}
            style={{ position: "absolute", left: 8, top: "50%", transform: "translateY(-50%)", width: 32, height: 32, borderRadius: "50%", border: "none", background: "rgba(0,0,0,0.5)", color: "#fff", cursor: "pointer", fontSize: 14 }}
          >
            ‹
          </button>
          <button
            type="button"
            aria-label="Next slide"
            onClick={() => setIndex((i) => (i + 1) % count)}
            style={{ position: "absolute", right: 8, top: "50%", transform: "translateY(-50%)", width: 32, height: 32, borderRadius: "50%", border: "none", background: "rgba(0,0,0,0.5)", color: "#fff", cursor: "pointer", fontSize: 14 }}
          >
            ›
          </button>
          {props.showDots !== false && (
            <div style={{ position: "absolute", left: 0, right: 0, bottom: 8, display: "flex", justifyContent: "center", gap: 6 }}>
              {slides.map((_, i) => (
                <button
                  key={i}
                  type="button"
                  aria-label={`Go to slide ${i + 1}`}
                  onClick={() => setIndex(i)}
                  style={{
                    width: 8,
                    height: 8,
                    borderRadius: "50%",
                    border: "none",
                    padding: 0,
                    cursor: "pointer",
                    background: i === safeIndex ? "var(--accent)" : "rgba(255,255,255,0.55)",
                  }}
                />
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}

// ─── Photo gallery · logo showcase · testimonials ────────────────────────────

function PhotoGalleryWidget({ props }: { props: Props }) {
  const items = (Array.isArray(props.items) ? props.items : []).map((raw) => {
    const parts = String(raw).split("|");
    return { url: (parts[0] ?? "").trim(), caption: (parts.slice(1).join("|") ?? "").trim() };
  });
  const [open, setOpen] = useState<number | null>(null);
  const columns = Math.min(4, Math.max(2, Number(props.columns) || 3));
  const showCaptions = props.showCaptions !== false;

  return (
    <div style={{ width: "100%" }}>
      <div
        style={{
          display: "grid",
          gridTemplateColumns: `repeat(auto-fill, minmax(min(100%, ${Math.floor(100 / columns)}%), 1fr))`,
          gap: 10,
        }}
      >
        {items.map((photo, i) => (
          <button
            key={i}
            type="button"
            aria-label={`Open photo ${i + 1}${photo.caption ? `: ${photo.caption}` : ""}`}
            onClick={() => setOpen(i)}
            style={{ padding: 0, border: "none", background: "none", cursor: "pointer", position: "relative", borderRadius: "var(--radius)", overflow: "hidden" }}
          >
            {photo.url ? (
              <img src={photo.url} alt={photo.caption || `Photo ${i + 1}`} style={{ width: "100%", aspectRatio: "1 / 1", objectFit: "cover", display: "block" }} />
            ) : (
              <div style={{ width: "100%", aspectRatio: "1 / 1", display: "flex", alignItems: "center", justifyContent: "center", border: "1px dashed var(--muted)", color: "var(--muted)", fontSize: "0.75rem" }}>
                Photo {i + 1}
              </div>
            )}
            {showCaptions && photo.caption && (
              <div
                style={{
                  position: "absolute",
                  left: 0,
                  right: 0,
                  bottom: 0,
                  padding: "6px 10px",
                  background: "linear-gradient(180deg, transparent, rgba(0,0,0,0.7))",
                  color: "#fff",
                  fontSize: "0.72rem",
                  fontWeight: 700,
                  textAlign: "left",
                }}
              >
                {photo.caption}
              </div>
            )}
          </button>
        ))}
      </div>

      {open !== null && (
        <div
          role="dialog"
          aria-label="Photo preview"
          onClick={() => setOpen(null)}
          style={{ position: "fixed", inset: 0, zIndex: 100, background: "rgba(0,0,0,0.85)", display: "flex", alignItems: "center", justifyContent: "center", padding: 24, cursor: "zoom-out" }}
        >
          <div style={{ maxWidth: "min(90vw, 900px)", textAlign: "center" }}>
            {items[open]?.url ? (
              <img src={items[open].url} alt={items[open].caption || `Photo ${open + 1}`} style={{ maxWidth: "100%", maxHeight: "75vh", borderRadius: 10 }} />
            ) : null}
            {items[open]?.caption && <div style={{ color: "#fff", marginTop: 10, fontWeight: 700 }}>{items[open].caption}</div>}
          </div>
        </div>
      )}
    </div>
  );
}

function LogoShowcaseWidget({ props }: { props: Props }) {
  const logos = (Array.isArray(props.items) ? props.items : []).map((raw) => {
    const parts = String(raw).split("|");
    return { url: (parts[0] ?? "").trim(), name: (parts.slice(1).join("|") ?? "").trim() };
  });
  const grayscale = props.grayscale !== false;

  return (
    <div style={{ width: "100%" }}>
      {String(props.title ?? "").trim() ? (
        <div style={{ fontSize: "0.85rem", fontWeight: 800, letterSpacing: "0.08em", textTransform: "uppercase", color: "var(--muted)", textAlign: "center", marginBottom: 14 }}>
          {String(props.title)}
        </div>
      ) : null}
      <div style={{ display: "flex", flexWrap: "wrap", gap: 18, alignItems: "center", justifyContent: "center" }}>
        {logos.map((logo, i) => (
          <div key={i} title={logo.name || undefined} style={{ height: 48, minWidth: 96, display: "flex", alignItems: "center", justifyContent: "center", padding: "6px 12px", borderRadius: "var(--radius)", border: "1px solid var(--border-color, rgba(255,255,255,0.12))", background: "var(--surface, rgba(255,255,255,0.05))" }}>
            {logo.url ? (
              <img src={logo.url} alt={logo.name || `Logo ${i + 1}`} style={{ maxHeight: 34, maxWidth: 120, objectFit: "contain", display: "block", filter: grayscale ? "grayscale(1)" : "none", opacity: grayscale ? 0.85 : 1 }} />
            ) : (
              <span style={{ fontSize: "0.75rem", color: "var(--muted)", fontWeight: 700 }}>{logo.name || `Logo ${i + 1}`}</span>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

function TestimonialsWidget({ props }: { props: Props }) {
  const items = (Array.isArray(props.items) ? props.items : []).map((raw) => {
    const parts = String(raw).split("|");
    return {
      quote: (parts[0] ?? "").trim(),
      name: (parts[1] ?? "").trim(),
      role: (parts[2] ?? "").trim(),
      rating: Math.min(5, Math.max(1, Number(parts[3]) || 5)),
    };
  });
  const showStars = props.showStars !== false;

  return (
    <div style={{ width: "100%", display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 220px), 1fr))", gap: 12 }}>
      {items.map((item, i) => (
        <figure
          key={i}
          style={{
            margin: 0,
            padding: 18,
            borderRadius: "var(--radius)",
            border: "1px solid var(--border-color, rgba(255,255,255,0.12))",
            background: "var(--surface, rgba(255,255,255,0.05))",
            display: "flex",
            flexDirection: "column",
            gap: 8,
          }}
        >
          {showStars && (
            <div aria-label={`${item.rating} out of 5 stars`} style={{ color: "var(--accent)", letterSpacing: 2, fontSize: "0.85rem" }}>
              {"★".repeat(item.rating)}
            </div>
          )}
          <blockquote style={{ margin: 0, fontStyle: "italic", fontWeight: 600, lineHeight: 1.6, color: "var(--text)", fontSize: "0.9rem" }}>
            &ldquo;{item.quote || "Customer quote"}&rdquo;
          </blockquote>
          <figcaption style={{ marginTop: "auto", fontSize: "0.75rem", color: "var(--muted)" }}>
            — {item.name || "Name"}
            {item.role ? `, ${item.role}` : ""}
          </figcaption>
        </figure>
      ))}
    </div>
  );
}

// ─── Code · survey · quiz (Custom group) ─────────────────────────────────────

function CodeWidget({ props }: { props: Props }) {
  const html = String(props.html ?? "");
  if (!html.trim()) {
    return (
      <div
        style={{
          width: "100%",
          minHeight: 72,
          borderRadius: "var(--radius)",
          border: "1px dashed var(--muted)",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          color: "var(--muted)",
        }}
      >
        Code — add HTML in Content
      </div>
    );
  }
  return <div style={{ width: "100%" }} dangerouslySetInnerHTML={{ __html: sanitizeHtml(html) }} />;
}

function QuestionnaireWidget({ props, ctx, scored }: { props: Props; ctx: RenderCtx; scored: boolean }) {
  const questions = (Array.isArray(props.items) ? props.items : []).map((raw) => {
    const parts = String(raw).split("|");
    return {
      q: (parts[0] ?? "").trim(),
      options: (parts[1] ?? "")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
        .map((option) => {
          const colon = option.lastIndexOf(":");
          const maybeScore = colon > 0 ? Number(option.slice(colon + 1).trim()) : NaN;
          return Number.isFinite(maybeScore)
            ? { label: option.slice(0, colon).trim(), score: maybeScore }
            : { label: option, score: 0 };
        }),
    };
  });

  const [step, setStep] = useState(0);
  const [answers, setAnswers] = useState<number[]>([]);
  const [stage, setStage] = useState<"questions" | "email" | "done">("questions");
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const collectEmail = props.collectEmail === true;
  const count = questions.length;

  const totalScore = questions.reduce((sum, q) => sum + Math.max(0, ...q.options.map((o) => o.score)), 0);
  const userScore = questions.reduce((sum, q, i) => sum + (q.options[answers[i]]?.score ?? 0), 0);

  const finish = (leadEmail: string) => {
    // Preview mode is sandboxed — no lead is created (plan §8).
    if (ctx.mode === "live" && ctx.pipelineId && leadEmail) {
      submitLead({
        pipelineId: ctx.pipelineId,
        name: leadEmail,
        email: leadEmail,
        phone: "",
        formSnapshot: [
          ...questions.map((q, i) => ({
            question: q.q,
            fieldType: "choice",
            answer: q.options[answers[i]]?.label ?? "",
            order: i,
          })),
          ...(scored ? [{ question: "Score", fieldType: "number", answer: `${userScore} / ${totalScore}`, order: questions.length }] : []),
        ],
        sourceMeta: {
          pageTitle: typeof document !== "undefined" ? document.title || undefined : undefined,
          url: typeof window !== "undefined" ? window.location.href : undefined,
        },
        consent: { channels: ["email"], consented: true },
        dedupeWindowHours: 48,
      });
    }
    setStage("done");
  };

  const selectOption = (index: number) => {
    const next = answers.slice();
    next[step] = index;
    setAnswers(next);
    if (step + 1 < count) setStep(step + 1);
    else if (collectEmail) setStage("email");
    else finish("");
  };

  const cardStyle: React.CSSProperties = {
    width: "100%",
    padding: 20,
    borderRadius: "var(--radius)",
    border: "1px solid var(--border-color, rgba(255,255,255,0.12))",
    background: "var(--surface, rgba(255,255,255,0.05))",
    boxSizing: "border-box",
  };

  if (!count) {
    return <div style={{ ...cardStyle, color: "var(--muted)", textAlign: "center" }}>{scored ? "Quiz" : "Survey"} — add questions in Content</div>;
  }

  if (stage === "done") {
    return (
      <div style={{ ...cardStyle, textAlign: "center" }}>
        <div style={{ fontSize: "1.15rem", fontWeight: 800, marginBottom: 6, color: "var(--text)" }}>✓</div>
        {scored && (
          <div style={{ fontWeight: 800, fontSize: "1.05rem", color: "var(--accent)", marginBottom: 6 }}>
            Your score: {userScore} / {totalScore}
          </div>
        )}
        <div style={{ fontWeight: 700, color: "var(--text)" }}>{String(props.successMessage ?? "Thanks for your answers!")}</div>
      </div>
    );
  }

  if (stage === "email") {
    return (
      <form
        noValidate
        style={cardStyle}
        onSubmit={(e) => {
          e.preventDefault();
          if (ctx.mode === "editor") return;
          if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
            setError("Please enter a valid email address.");
            return;
          }
          setError(null);
          finish(ctx.mode === "preview" ? "" : email);
        }}
      >
        <div style={{ fontWeight: 800, color: "var(--text)", marginBottom: 10 }}>Where should we send your results?</div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="Your email address"
            aria-label="Email address"
            style={{
              flex: "1 1 200px",
              padding: "11px 14px",
              borderRadius: "var(--radius)",
              border: "1px solid var(--muted)",
              background: "var(--surface, rgba(255,255,255,0.06))",
              color: "var(--text)",
              fontSize: "0.92rem",
              boxSizing: "border-box",
            }}
          />
          <button
            type="submit"
            style={{ padding: "11px 20px", borderRadius: "var(--radius)", border: "none", background: "var(--btn-bg)", color: "var(--btn-text)", fontWeight: 800, cursor: ctx.mode === "editor" ? "default" : "pointer" }}
          >
            Submit
          </button>
        </div>
        {error && <div style={{ fontSize: "0.75rem", color: "var(--destructive, #F87171)", marginTop: 8 }}>{error}</div>}
      </form>
    );
  }

  const question = questions[step];
  return (
    <div style={cardStyle}>
      {String(props.title ?? "").trim() ? (
        <div style={{ fontSize: "1.05rem", fontWeight: 800, color: "var(--text)", marginBottom: 10 }}>{String(props.title)}</div>
      ) : null}
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.72rem", color: "var(--muted)", marginBottom: 6 }}>
        <span>
          Question {step + 1} of {count}
        </span>
        {scored && (
          <span>
            {userScore} pts
          </span>
        )}
      </div>
      <div style={{ height: 5, borderRadius: 999, background: "rgba(255,255,255,0.12)", overflow: "hidden", marginBottom: 12 }}>
        <div style={{ width: `${((step + 1) / count) * 100}%`, height: "100%", background: "var(--accent)", transition: "width 160ms ease" }} />
      </div>
      <div style={{ fontWeight: 800, fontSize: "1rem", color: "var(--text)", marginBottom: 10 }}>{question.q || "Question"}</div>
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        {question.options.map((option, i) => {
          const active = answers[step] === i;
          return (
            <button
              key={`${option.label}-${i}`}
              type="button"
              onClick={() => selectOption(i)}
              style={{
                padding: "10px 14px",
                borderRadius: "var(--radius)",
                border: `1px solid ${active ? "var(--accent)" : "rgba(255,255,255,0.14)"}`,
                background: active ? "var(--accent-glow)" : "rgba(255,255,255,0.05)",
                color: "var(--text)",
                textAlign: "left",
                fontSize: "0.88rem",
                fontWeight: 600,
                cursor: ctx.mode === "editor" ? "default" : "pointer",
              }}
            >
              {option.label}
              {scored && <span style={{ float: "right", color: "var(--muted)", fontSize: "0.75rem" }}>+{option.score}</span>}
            </button>
          );
        })}
      </div>
      {step > 0 && (
        <button
          type="button"
          onClick={() => setStep(step - 1)}
          style={{ marginTop: 10, border: "none", background: "none", color: "var(--muted)", fontSize: "0.75rem", cursor: "pointer" }}
        >
          ← Back
        </button>
      )}
    </div>
  );
}

// ─── Calendar · services · rentals · map · SVG · reviews ─────────────────────

const CARD_SURFACE: React.CSSProperties = {
  padding: 16,
  borderRadius: "var(--radius)",
  border: "1px solid var(--border-color, rgba(255,255,255,0.12))",
  background: "var(--surface, rgba(255,255,255,0.05))",
  display: "flex",
  flexDirection: "column",
  gap: 6,
};

function CalendarWidget({ props }: { props: Props }) {
  const events = (Array.isArray(props.items) ? props.items : []).map((raw) => {
    const parts = String(raw).split("|");
    return { date: (parts[0] ?? "").trim(), title: (parts[1] ?? "").trim(), time: (parts[2] ?? "").trim() };
  });

  return (
    <div style={{ width: "100%" }}>
      {String(props.title ?? "").trim() ? (
        <div style={{ fontSize: "1.15rem", fontWeight: 800, color: "var(--text)", marginBottom: 12 }}>{String(props.title)}</div>
      ) : null}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 200px), 1fr))", gap: 10 }}>
        {events.map((event, i) => (
          <div key={i} style={{ ...CARD_SURFACE, alignItems: "center", textAlign: "center" }}>
            <div
              style={{
                padding: "8px 14px",
                borderRadius: 12,
                background: "linear-gradient(135deg, var(--accent), color-mix(in srgb, var(--accent) 55%, #2a1230))",
                color: "#fff",
                fontWeight: 800,
                fontSize: "0.85rem",
                letterSpacing: "0.04em",
                textTransform: "uppercase",
              }}
            >
              {event.date || "Date"}
            </div>
            <div style={{ fontWeight: 800, color: "var(--text)", fontSize: "0.95rem" }}>{event.title || "Event"}</div>
            {event.time && <div style={{ fontSize: "0.78rem", color: "var(--muted)" }}>🕐 {event.time}</div>}
          </div>
        ))}
      </div>
    </div>
  );
}

function ServicesWidget({ props }: { props: Props }) {
  const services = (Array.isArray(props.items) ? props.items : []).map((raw) => {
    const parts = String(raw).split("|");
    return { title: (parts[0] ?? "").trim(), description: (parts[1] ?? "").trim(), price: (parts[2] ?? "").trim() };
  });

  return (
    <div style={{ width: "100%" }}>
      {String(props.title ?? "").trim() ? (
        <div style={{ fontSize: "1.15rem", fontWeight: 800, color: "var(--text)", marginBottom: 12 }}>{String(props.title)}</div>
      ) : null}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 220px), 1fr))", gap: 12 }}>
        {services.map((service, i) => (
          <div key={i} style={CARD_SURFACE}>
            <div style={{ fontWeight: 800, color: "var(--text)", fontSize: "1rem" }}>{service.title || "Service"}</div>
            {service.description && <div style={{ fontSize: "0.84rem", color: "var(--muted)", lineHeight: 1.6 }}>{service.description}</div>}
            {service.price && (
              <div style={{ marginTop: "auto", paddingTop: 8, fontSize: "1rem", fontWeight: 800, color: "var(--accent)" }}>{service.price}</div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

function RentalsWidget({ props }: { props: Props }) {
  const rentals = (Array.isArray(props.items) ? props.items : []).map((raw) => {
    const parts = String(raw).split("|");
    return {
      image: (parts[0] ?? "").trim(),
      name: (parts[1] ?? "").trim(),
      price: (parts[2] ?? "").trim(),
      description: (parts.slice(3).join("|") ?? "").trim(),
    };
  });

  return (
    <div style={{ width: "100%" }}>
      {String(props.title ?? "").trim() ? (
        <div style={{ fontSize: "1.15rem", fontWeight: 800, color: "var(--text)", marginBottom: 12 }}>{String(props.title)}</div>
      ) : null}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 220px), 1fr))", gap: 12 }}>
        {rentals.map((rental, i) => (
          <div key={i} style={{ ...CARD_SURFACE, padding: 0, overflow: "hidden" }}>
            {rental.image ? (
              <img src={rental.image} alt={rental.name || `Rental ${i + 1}`} style={{ width: "100%", aspectRatio: "16 / 10", objectFit: "cover", display: "block" }} />
            ) : (
              <div style={{ width: "100%", aspectRatio: "16 / 10", display: "flex", alignItems: "center", justifyContent: "center", color: "var(--muted)", border: "1px dashed var(--muted)" }}>
                🔑
              </div>
            )}
            <div style={{ padding: 14, display: "flex", flexDirection: "column", gap: 6 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                <span style={{ fontWeight: 800, color: "var(--text)" }}>{rental.name || "Rental"}</span>
                {rental.price && (
                  <span style={{ fontSize: "0.78rem", fontWeight: 800, color: "var(--btn-text)", background: "var(--btn-bg)", padding: "3px 9px", borderRadius: 999 }}>
                    {rental.price}
                  </span>
                )}
              </div>
              {rental.description && <div style={{ fontSize: "0.82rem", color: "var(--muted)", lineHeight: 1.6 }}>{rental.description}</div>}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function MapWidget({ props }: { props: Props }) {
  const address = String(props.address ?? "").trim();
  const custom = String(props.embedUrl ?? "").trim();
  const height = Math.min(720, Math.max(160, Number(props.height) || 320));
  const src = custom && custom.startsWith("https://") ? custom : address ? `https://www.google.com/maps?q=${encodeURIComponent(address)}&output=embed` : "";

  if (!src) {
    return (
      <div style={{ width: "100%", height, borderRadius: "var(--radius)", border: "1px dashed var(--muted)", display: "flex", alignItems: "center", justifyContent: "center", color: "var(--muted)" }}>
        Map — set an address in Content
      </div>
    );
  }
  return (
    <iframe
      src={src}
      title="Map"
      loading="lazy"
      referrerPolicy="no-referrer-when-downgrade"
      style={{ width: "100%", height, border: "none", borderRadius: "var(--radius)", display: "block" }}
    />
  );
}

function SvgWidget({ props }: { props: Props }) {
  const markup = sanitizeSvg(String(props.svg ?? ""));
  const height = Number(props.height) || 0;
  if (!markup.trim()) {
    return (
      <div style={{ width: "100%", minHeight: 72, borderRadius: "var(--radius)", border: "1px dashed var(--muted)", display: "flex", alignItems: "center", justifyContent: "center", color: "var(--muted)" }}>
        SVG — paste inline SVG markup in Content
      </div>
    );
  }
  return (
    <div
      style={{ width: "100%", display: "flex", justifyContent: "center", minHeight: height || undefined, alignItems: "center" }}
      dangerouslySetInnerHTML={{ __html: markup }}
    />
  );
}

function ReviewsWidget({ props }: { props: Props }) {
  const reviews = (Array.isArray(props.items) ? props.items : []).map((raw) => {
    const parts = String(raw).split("|");
    return {
      quote: (parts[0] ?? "").trim(),
      name: (parts[1] ?? "").trim(),
      source: (parts[2] ?? "").trim(),
      rating: Math.min(5, Math.max(1, Number(parts[3]) || 5)),
    };
  });

  return (
    <div style={{ width: "100%" }}>
      {String(props.title ?? "").trim() ? (
        <div style={{ fontSize: "1.15rem", fontWeight: 800, color: "var(--text)", marginBottom: 12 }}>{String(props.title)}</div>
      ) : null}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 230px), 1fr))", gap: 12 }}>
        {reviews.map((review, i) => (
          <div key={i} style={CARD_SURFACE}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
              <div aria-label={`${review.rating} out of 5 stars`} style={{ color: "var(--accent)", letterSpacing: 2, fontSize: "0.85rem" }}>
                {"★".repeat(review.rating)}
                <span style={{ opacity: 0.35 }}>{"★".repeat(5 - review.rating)}</span>
              </div>
              {review.source && (
                <span style={{ fontSize: "0.62rem", fontWeight: 800, letterSpacing: "0.05em", textTransform: "uppercase", color: "var(--muted)", border: "1px solid var(--border-color, rgba(255,255,255,0.16))", borderRadius: 999, padding: "2px 8px" }}>
                  {review.source}
                </span>
              )}
            </div>
            <div style={{ fontSize: "0.88rem", color: "var(--text)", lineHeight: 1.6 }}>&ldquo;{review.quote || "Review"}&rdquo;</div>
            <div style={{ fontSize: "0.75rem", color: "var(--muted)" }}>— {review.name || "Customer"}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

// ─── Number counter · QR code · pricing table · timers ───────────────────────

function NumberCounterWidget({ props }: { props: Props }) {
  const target = Number(props.value) || 0;
  const duration = Math.max(200, Number(props.duration) || 1500);
  const [display, setDisplay] = useState(0);

  useEffect(() => {
    const start = Date.now();
    const timer = window.setInterval(() => {
      const t = Math.min(1, (Date.now() - start) / duration);
      setDisplay(target * t);
      if (t >= 1) window.clearInterval(timer);
    }, 20);
    return () => window.clearInterval(timer);
  }, [target, duration]);

  return (
    <div style={{ width: "100%", textAlign: "center" }}>
      <div style={{ fontSize: "clamp(2rem, 6vw, 3.25rem)", fontWeight: 900, letterSpacing: "-0.02em", color: "var(--accent)", lineHeight: 1.1 }}>
        {String(props.prefix ?? "")}
        {Math.round(display).toLocaleString()}
        {String(props.suffix ?? "")}
      </div>
      {String(props.label ?? "").trim() ? (
        <div style={{ fontSize: "0.95rem", fontWeight: 600, color: "var(--muted)", marginTop: 4 }}>{String(props.label)}</div>
      ) : null}
    </div>
  );
}

function QrCodeWidget({ props }: { props: Props }) {
  const content = String(props.content ?? "").trim();
  const size = Math.min(512, Math.max(64, Number(props.size) || 180));
  const fg = String(props.fgColor ?? "").replace("#", "") || "000000";
  const bg = String(props.bgColor ?? "").replace("#", "") || "ffffff";

  if (!content) {
    return (
      <div style={{ width: "100%", minHeight: 96, borderRadius: "var(--radius)", border: "1px dashed var(--muted)", display: "flex", alignItems: "center", justifyContent: "center", color: "var(--muted)" }}>
        QR Code — set the content in Content
      </div>
    );
  }
  return (
    <div style={{ width: "100%", display: "flex", flexDirection: "column", alignItems: "center", gap: 8 }}>
      <img
        src={`https://api.qrserver.com/v1/create-qr-code/?size=${size}x${size}&data=${encodeURIComponent(content)}&color=${fg}&bgcolor=${bg}`}
        alt={`QR code for ${content}`}
        width={size}
        height={size}
        style={{ borderRadius: 8, background: `#${bg}` }}
      />
      {String(props.caption ?? "").trim() ? (
        <div style={{ fontSize: "0.8rem", color: "var(--muted)", fontWeight: 600 }}>{String(props.caption)}</div>
      ) : null}
    </div>
  );
}

function PricingTableWidget({ props }: { props: Props }) {
  const plans = (Array.isArray(props.items) ? props.items : []).map((raw) => {
    const parts = String(raw).split("|");
    return {
      name: (parts[0] ?? "").trim(),
      price: (parts[1] ?? "").trim(),
      features: (parts[2] ?? "").split(",").map((s) => s.trim()).filter(Boolean),
      popular: /popular|highlight|true|yes/i.test(parts[3] ?? ""),
    };
  });

  return (
    <div style={{ width: "100%" }}>
      {String(props.title ?? "").trim() ? (
        <div style={{ fontSize: "1.15rem", fontWeight: 800, color: "var(--text)", textAlign: "center", marginBottom: 14 }}>{String(props.title)}</div>
      ) : null}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 220px), 1fr))", gap: 12, alignItems: "stretch" }}>
        {plans.map((plan, i) => (
          <div
            key={i}
            style={{
              ...CARD_SURFACE,
              border: plan.popular ? "2px solid var(--accent)" : CARD_SURFACE.border,
              position: "relative",
            }}
          >
            {plan.popular && (
              <div
                style={{
                  position: "absolute",
                  top: -10,
                  left: "50%",
                  transform: "translateX(-50%)",
                  background: "var(--accent)",
                  color: "var(--btn-text)",
                  fontSize: "0.62rem",
                  fontWeight: 800,
                  letterSpacing: "0.05em",
                  textTransform: "uppercase",
                  padding: "3px 10px",
                  borderRadius: 999,
                }}
              >
                Most popular
              </div>
            )}
            <div style={{ fontWeight: 800, color: "var(--text)", fontSize: "1rem" }}>{plan.name || "Plan"}</div>
            <div style={{ fontSize: "1.55rem", fontWeight: 900, color: "var(--accent)" }}>{plan.price || "—"}</div>
            <ul style={{ margin: "6px 0 12px", padding: 0, listStyle: "none", display: "flex", flexDirection: "column", gap: 6 }}>
              {plan.features.map((feature, j) => (
                <li key={j} style={{ display: "flex", gap: 8, fontSize: "0.84rem", color: "var(--muted)" }}>
                  <span style={{ color: "var(--accent)", fontWeight: 900 }}>✓</span>
                  {feature}
                </li>
              ))}
            </ul>
            <button
              type="button"
              style={{
                marginTop: "auto",
                padding: "10px 16px",
                borderRadius: "var(--radius)",
                border: plan.popular ? "none" : "1px solid rgba(255,255,255,0.2)",
                background: plan.popular ? "var(--btn-bg)" : "transparent",
                color: plan.popular ? "var(--btn-text)" : "var(--text)",
                fontWeight: 800,
                cursor: "pointer",
              }}
            >
              {String(props.buttonText ?? "Choose plan")}
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

function TimerWidget({ props, kind }: { props: Props; kind: "countdown" | "minute" | "day" }) {
  const [now, setNow] = useState(() => Date.now());
  // Session-scoped deadlines (minute/day timers start when the page loads).
  const [sessionDeadline] = useState(() => {
    const amount = kind === "minute" ? Number(props.minutes) || 5 : (Number(props.days) || 1) * 24 * 60;
    return Date.now() + amount * 60000;
  });

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  let target: number | null = sessionDeadline;
  if (kind === "countdown") {
    const raw = String(props.targetDate ?? "").trim();
    const parsed = raw ? new Date(raw).getTime() : NaN;
    target = Number.isFinite(parsed) ? parsed : null;
  }

  const title = String(props.title ?? "").trim();
  const expiredMessage = String(props.expiredMessage ?? "This offer has expired");
  const rawStyle = String(props.variant ?? "boxes");
  const style: TimerVariant =
    rawStyle === "solid" || rawStyle === "outline" || rawStyle === "minimal" ? rawStyle : "boxes";

  const remaining = target === null ? 0 : target - now;
  const totalSeconds = Math.max(0, Math.floor(remaining / 1000));
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const pad = (n: number) => String(n).padStart(2, "0");

  const units: Array<[string, string]> =
    kind === "minute"
      ? [["Minutes", pad(Math.floor(totalSeconds / 60))], ["Seconds", pad(seconds)]]
      : [
          ["Days", pad(days)],
          ["Hours", pad(hours)],
          ["Minutes", pad(minutes)],
          ["Seconds", pad(seconds)],
        ];

  const boxes = (
    <div style={{ display: "flex", justifyContent: "center", gap: 8, flexWrap: "wrap" }}>
      {(target === null ? units.map(([label]) => [label, "—"] as [string, string]) : units).map(([label, value]) => (
        <div
          key={label}
          style={{ minWidth: 62, padding: style === "minimal" ? "4px 10px" : "10px 12px", ...timerBoxStyle(style) }}
        >
          <div style={{ fontSize: "1.55rem", fontWeight: 900, color: "inherit", fontVariantNumeric: "tabular-nums", lineHeight: 1.1 }}>
            {value}
          </div>
          <div style={{ fontSize: "0.62rem", fontWeight: 700, letterSpacing: "0.08em", textTransform: "uppercase", color: "inherit", opacity: 0.75 }}>
            {label}
          </div>
        </div>
      ))}
    </div>
  );

  if (target === null) {
    return (
      <div style={{ width: "100%", textAlign: "center" }}>
        {title && <div style={{ fontSize: "1.05rem", fontWeight: 800, color: "var(--text)", marginBottom: 10 }}>{title}</div>}
        {boxes}
        <div style={{ fontSize: "0.75rem", color: "var(--muted)", marginTop: 10 }}>⏱ Countdown — set a real target date in Content</div>
      </div>
    );
  }

  if (remaining <= 0) {
    return (
      <div style={{ width: "100%", padding: 18, textAlign: "center", borderRadius: "var(--radius)", border: "1px solid var(--accent)", color: "var(--text)", fontWeight: 800 }}>
        {expiredMessage}
      </div>
    );
  }

  return (
    <div style={{ width: "100%", textAlign: "center" }}>
      {title && <div style={{ fontSize: "1.05rem", fontWeight: 800, color: "var(--text)", marginBottom: 10 }}>{title}</div>}
      {boxes}
    </div>
  );
}

// ─── Navigation menu · progress bar · image feature (Blocks) ─────────────────

function NavMenuWidget({ props, ctx }: { props: Props; ctx: RenderCtx }) {
  const items = (Array.isArray(props.items) ? props.items : []).map((raw) => {
    const parts = String(raw).split("|");
    return { label: (parts[0] ?? "").trim(), href: (parts.slice(1).join("|") ?? "#").trim() || "#" };
  });
  const align = String(props.align ?? "center");
  const justifyContent = align === "left" ? "flex-start" : align === "right" ? "flex-end" : "center";

  return (
    <nav
      aria-label="Site navigation"
      style={{
        width: "100%",
        display: "flex",
        flexWrap: "wrap",
        alignItems: "center",
        justifyContent,
        gap: 8,
        padding: "10px 14px",
        borderRadius: "var(--radius)",
        border: "1px solid var(--border-color, rgba(255,255,255,0.12))",
        background: "var(--surface, rgba(255,255,255,0.05))",
        boxSizing: "border-box",
      }}
    >
      {items.map((item, i) => (
        <a
          key={`${item.label}-${i}`}
          href={item.href}
          onClick={(e) => {
            if (ctx.mode === "editor") e.preventDefault();
          }}
          style={{
            padding: "6px 12px",
            borderRadius: 999,
            color: "var(--text)",
            fontSize: "0.85rem",
            fontWeight: 700,
            textDecoration: "none",
            whiteSpace: "nowrap",
          }}
        >
          {item.label || "Link"}
        </a>
      ))}
    </nav>
  );
}

function ProgressBarWidget({ props }: { props: Props }) {
  const value = Math.min(100, Math.max(0, Number(props.value) || 0));
  const height = Math.min(60, Math.max(4, Number(props.height) || 12));
  const rawStyle = String(props.variant ?? "pill");
  const variant: ProgressVariant =
    rawStyle === "square" || rawStyle === "gradient" || rawStyle === "outline" || rawStyle === "striped" || rawStyle === "underline"
      ? rawStyle
      : "pill";
  const chrome = progressBarStyle(variant);

  return (
    <div style={{ width: "100%" }}>
      {(String(props.label ?? "").trim() || props.showPercent !== false) && (
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8, marginBottom: 6 }}>
          <span style={{ fontSize: "0.88rem", fontWeight: 700, color: "var(--text)" }}>{String(props.label ?? "")}</span>
          {props.showPercent !== false && <span style={{ fontSize: "0.85rem", fontWeight: 800, color: "var(--accent)" }}>{Math.round(value)}%</span>}
        </div>
      )}
      <div style={{ width: "100%", height, overflow: "hidden", ...chrome.track }}>
        <div style={{ width: `${value}%`, height: "100%", transition: "width 240ms ease", ...chrome.fill }} />
      </div>
    </div>
  );
}

function ImageFeatureWidget({ props, ctx }: { props: Props; ctx: RenderCtx }) {
  const url = String(props.url ?? "").trim();
  const position = String(props.imagePosition ?? "left");
  const reverse = position === "right";

  const image = (
    <div style={{ width: "100%", maxWidth: position === "top" ? "100%" : 320 }}>
      <ImagePicker ctx={ctx}>
        {url ? (
          <img src={url} alt={String(props.alt ?? "")} style={{ width: "100%", borderRadius: "var(--radius)", display: "block", objectFit: "cover" }} />
        ) : (
          <div
            style={{
              width: "100%",
              aspectRatio: "4 / 3",
              borderRadius: "var(--radius)",
              border: "1px dashed var(--muted)",
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              justifyContent: "center",
              gap: 6,
              color: "var(--muted)",
              textAlign: "center",
              padding: 10,
              boxSizing: "border-box",
            }}
          >
            <span style={{ fontSize: "1.4rem" }}>🖼</span>
            <span style={{ fontSize: "0.72rem" }}>Set or upload an image in Content</span>
          </div>
        )}
      </ImagePicker>
    </div>
  );

  const text = (
    <div style={{ flex: "1 1 240px", minWidth: 0 }}>
      {String(props.title ?? "").trim() ? (
        <div style={{ fontSize: "1.25rem", fontWeight: 800, color: "var(--text)", marginBottom: 8 }}>{String(props.title)}</div>
      ) : null}
      {String(props.description ?? "").trim() ? (
        <div style={{ fontSize: "0.92rem", color: "var(--muted)", lineHeight: 1.7 }}>{String(props.description)}</div>
      ) : null}
    </div>
  );

  return (
    <div
      style={{
        width: "100%",
        display: "flex",
        flexDirection: position === "top" ? "column" : "row",
        alignItems: "center",
        gap: 18,
      }}
    >
      {reverse ? (
        <>
          {text}
          {image}
        </>
      ) : (
        <>
          {image}
          {text}
        </>
      )}
    </div>
  );
}

// ─── Social icons · Instagram feed ───────────────────────────────────────────

const SOCIAL_PROFILE_ICONS: Record<string, { glyph: string; label: string }> = {
  facebook: { glyph: "f", label: "Facebook" },
  instagram: { glyph: "◎", label: "Instagram" },
  x: { glyph: "𝕏", label: "X" },
  linkedin: { glyph: "in", label: "LinkedIn" },
  youtube: { glyph: "▶", label: "YouTube" },
  whatsapp: { glyph: "wa", label: "WhatsApp" },
  telegram: { glyph: "✈", label: "Telegram" },
  email: { glyph: "✉", label: "Email" },
};

function SocialIconsWidget({ props, ctx }: { props: Props; ctx: RenderCtx }) {
  const items = (Array.isArray(props.items) ? props.items : []).map((raw) => {
    const parts = String(raw).split("|");
    return { platform: (parts[0] ?? "").trim().toLowerCase(), href: (parts.slice(1).join("|") ?? "#").trim() || "#" };
  });
  const size = Math.min(96, Math.max(28, Number(props.size) || 40));
  const align = String(props.align ?? "center");
  const variant = String(props.variant ?? "circle") as SocialVariant;

  return (
    <div
      style={{
        width: "100%",
        display: "flex",
        flexWrap: "wrap",
        gap: 10,
        alignItems: "center",
        justifyContent: align === "left" ? "flex-start" : align === "right" ? "flex-end" : "center",
      }}
    >
      {items.map((item, i) => {
        const preset = platformByKey(item.platform);
        const icon = preset ?? SOCIAL_PROFILE_ICONS[item.platform];
        return (
          <a
            key={`${item.platform}-${i}`}
            href={item.href}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={icon ? icon.label : item.platform || "Social link"}
            title={icon ? icon.label : item.platform}
            onClick={(e) => {
              if (ctx.mode === "editor") e.preventDefault();
            }}
            style={{
              width: size,
              height: size,
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: Math.round(size * 0.32),
              fontWeight: 800,
              textDecoration: "none",
              ...socialIconStyle(variant, item.platform),
            }}
          >
            {icon ? icon.glyph : "?"}
          </a>
        );
      })}
    </div>
  );
}

function InstagramFeedWidget({ props, ctx }: { props: Props; ctx: RenderCtx }) {
  const username = String(props.username ?? "").replace(/^@/, "").trim();
  const brandName = String(props.brandName ?? "").trim();
  const columns = Math.min(4, Math.max(2, Number(props.columns) || 3));
  const posts = (Array.isArray(props.items) ? props.items : []).map((raw) => {
    const parts = String(raw).split("|");
    return {
      source: (parts[0] ?? "").trim(),
      link: (parts[1] ?? "").trim(),
      caption: (parts.slice(2).join("|") ?? "").trim(),
    };
  });
  const stats: Array<[string, string]> = [
    [String(props.postsCount ?? "").trim(), "Posts"],
    [String(props.followersCount ?? "").trim(), "Followers"],
    [String(props.followingCount ?? "").trim(), "Following"],
  ];
  const showStats = props.showStats !== false && stats.some(([count]) => count);

  return (
    <div style={{ width: "100%" }}>
      {props.showHeader !== false && (
        <div style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 12, marginBottom: 12 }}>
          <div
            style={{
              width: 40,
              height: 40,
              borderRadius: "50%",
              background: "linear-gradient(135deg, var(--accent), color-mix(in srgb, var(--accent) 55%, #2a1230))",
              color: "#fff",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontWeight: 800,
            }}
          >
            {(brandName || username || "◎")[0].toUpperCase()}
          </div>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontWeight: 800, color: "var(--text)" }}>{brandName || "Your brand"}</div>
            <div style={{ fontSize: "0.78rem", color: "var(--muted)" }}>@{username || "yourbrand"}</div>
          </div>
          {showStats && (
            <div style={{ display: "flex", gap: 14 }}>
              {stats.map(([count, label]) => (
                <div key={label} style={{ textAlign: "center" }}>
                  <div style={{ fontWeight: 900, color: "var(--text)", fontSize: "0.95rem" }}>{count}</div>
                  <div style={{ fontSize: "0.66rem", color: "var(--muted)" }}>{label}</div>
                </div>
              ))}
            </div>
          )}
          <a
            href={username ? `https://www.instagram.com/${username}/` : "https://www.instagram.com/"}
            target="_blank"
            rel="noopener noreferrer"
            onClick={(e) => {
              if (ctx.mode === "editor") e.preventDefault();
            }}
            style={{
              marginLeft: "auto",
              padding: "7px 14px",
              borderRadius: 999,
              background: "var(--btn-bg)",
              color: "var(--btn-text)",
              fontSize: "0.78rem",
              fontWeight: 800,
              textDecoration: "none",
            }}
          >
            {String(props.followText ?? "Follow")}
          </a>
        </div>
      )}
      <div style={{ display: "grid", gridTemplateColumns: `repeat(auto-fill, minmax(min(100%, ${Math.floor(100 / columns)}%), 1fr))`, gap: 8 }}>
        {posts.map((post, i) =>
          isInstagramPostUrl(post.source) ? (
            <iframe
              key={i}
              src={`${post.source.replace(/\/$/, "")}/embed`}
              title={`Instagram post ${i + 1}`}
              loading="lazy"
              style={{ width: "100%", height: 520, border: "none", borderRadius: "var(--radius)" }}
            />
          ) : (
            <a
              key={i}
              href={post.link || (username ? `https://www.instagram.com/${username}/` : "#")}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={post.caption || `Instagram post ${i + 1}`}
              onClick={(e) => {
                if (ctx.mode === "editor") e.preventDefault();
              }}
              style={{ position: "relative", borderRadius: "var(--radius)", overflow: "hidden", display: "block" }}
            >
              {post.source ? (
                <img src={post.source} alt={post.caption || `Instagram post ${i + 1}`} style={{ width: "100%", aspectRatio: "1 / 1", objectFit: "cover", display: "block" }} />
              ) : (
                <div style={{ width: "100%", aspectRatio: "1 / 1", display: "flex", alignItems: "center", justifyContent: "center", border: "1px dashed var(--muted)", color: "var(--muted)" }}>
                  ◎
                </div>
              )}
              {post.caption && (
                <div
                  style={{
                    position: "absolute",
                    left: 0,
                    right: 0,
                    bottom: 0,
                    padding: "6px 10px",
                    background: "linear-gradient(180deg, transparent, rgba(0,0,0,0.7))",
                    color: "#fff",
                    fontSize: "0.72rem",
                    fontWeight: 700,
                  }}
                >
                  {post.caption}
                </div>
              )}
            </a>
          ),
        )}
      </div>
    </div>
  );
}

// ─── Order confirmation · order form · cart · search · collections ───────────

function OrderConfirmationWidget({ props }: { props: Props }) {
  const items = (Array.isArray(props.items) ? props.items : []).map((raw) => {
    const parts = String(raw).split("|");
    return { name: (parts[0] ?? "").trim(), qty: (parts[1] ?? "").trim(), price: (parts[2] ?? "").trim() };
  });

  return (
    <div style={{ ...CARD_SURFACE, alignItems: "center", textAlign: "center", gap: 10 }}>
      <div
        style={{
          width: 52,
          height: 52,
          borderRadius: "50%",
          background: "rgba(34, 197, 94, 0.15)",
          border: "1px solid rgba(34, 197, 94, 0.45)",
          color: "#22C55E",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          fontSize: "1.5rem",
          fontWeight: 900,
        }}
      >
        ✓
      </div>
      <div style={{ fontSize: "1.25rem", fontWeight: 900, color: "var(--text)" }}>{String(props.title ?? "Order confirmed!")}</div>
      {String(props.orderNumber ?? "").trim() && (
        <div style={{ fontSize: "0.72rem", fontWeight: 800, letterSpacing: "0.08em", textTransform: "uppercase", color: "var(--accent)", border: "1px solid var(--accent)", borderRadius: 999, padding: "3px 12px" }}>
          Order {String(props.orderNumber)}
        </div>
      )}
      {items.length > 0 && (
        <div style={{ width: "100%", textAlign: "left" }}>
          {items.map((item, i) => (
            <div key={i} style={{ display: "flex", justifyContent: "space-between", gap: 10, padding: "6px 0", borderBottom: "1px solid rgba(255,255,255,0.08)", fontSize: "0.86rem", color: "var(--text)" }}>
              <span>{item.name}{item.qty ? ` × ${item.qty}` : ""}</span>
              <span style={{ fontWeight: 700 }}>{item.price}</span>
            </div>
          ))}
          {String(props.total ?? "").trim() && (
            <div style={{ display: "flex", justifyContent: "space-between", padding: "10px 0 2px", fontSize: "1rem", fontWeight: 900, color: "var(--text)" }}>
              <span>Total</span>
              <span style={{ color: "var(--accent)" }}>{String(props.total)}</span>
            </div>
          )}
        </div>
      )}
      {String(props.message ?? "").trim() && <div style={{ fontSize: "0.88rem", color: "var(--muted)", lineHeight: 1.6 }}>{String(props.message)}</div>}
    </div>
  );
}

function OrderFormWidget({ props, ctx }: { props: Props; ctx: RenderCtx }) {
  const [values, setValues] = useState({ name: "", email: "", phone: "", address: "", notes: "" });
  const [consent, setConsent] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const showPhone = props.showPhone !== false;
  const showAddress = props.showAddress !== false;
  const showNotes = props.showNotes !== false;

  if (done) {
    return (
      <div style={{ ...CARD_SURFACE, alignItems: "center", textAlign: "center" }}>
        <div style={{ fontSize: "1.15rem", fontWeight: 900, color: "#22C55E" }}>✓</div>
        <div style={{ fontWeight: 800, color: "var(--text)" }}>{String(props.successMessage ?? "Thanks! Your order has been received.")}</div>
      </div>
    );
  }

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (ctx.mode === "editor") return;
    if (!values.name.trim()) {
      setError("Please enter your name.");
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email)) {
      setError("Please enter a valid email address.");
      return;
    }
    if (props.consentEnabled !== false && !consent) {
      setError("Please agree to be contacted to continue.");
      return;
    }
    setError(null);
    // Preview mode is sandboxed — no lead is created (plan §8).
    if (ctx.mode === "preview") {
      setDone(true);
      return;
    }
    recordLead(values.name);
    if (ctx.pipelineId) {
      submitLead({
        pipelineId: ctx.pipelineId,
        name: values.name,
        email: values.email,
        phone: values.phone,
        formSnapshot: [
          { question: "Name", fieldType: "text", answer: values.name, order: 0 },
          { question: "Email", fieldType: "email", answer: values.email, order: 1 },
          { question: "Phone", fieldType: "phone", answer: values.phone, order: 2 },
          { question: "Delivery address", fieldType: "text", answer: values.address, order: 3 },
          { question: "Order notes", fieldType: "text", answer: values.notes, order: 4 },
        ],
        sourceMeta: {
          pageTitle: typeof document !== "undefined" ? document.title || undefined : undefined,
          url: typeof window !== "undefined" ? window.location.href : undefined,
        },
        consent: props.consentEnabled !== false ? { channels: ["sms", "call", "email"], text: props.consentText ? String(props.consentText) : undefined, consented: true } : undefined,
        dedupeWindowHours: 48,
      });
    }
    setDone(true);
  };

  const inputStyle: React.CSSProperties = {
    width: "100%",
    padding: "11px 14px",
    borderRadius: "var(--radius)",
    border: "1px solid var(--muted)",
    background: "var(--surface, rgba(255,255,255,0.06))",
    color: "var(--text)",
    fontSize: "0.92rem",
    boxSizing: "border-box",
    marginBottom: 10,
  };

  return (
    <form
      noValidate
      onSubmit={submit}
      style={{
        width: "100%",
        padding: 20,
        borderRadius: "var(--radius)",
        border: "1px solid var(--border-color, rgba(255,255,255,0.12))",
        background: "var(--surface, rgba(255,255,255,0.05))",
        boxSizing: "border-box",
      }}
    >
      {String(props.title ?? "").trim() && (
        <div style={{ fontSize: "1.15rem", fontWeight: 900, color: "var(--text)", marginBottom: 12 }}>{String(props.title)}</div>
      )}
      <input style={inputStyle} placeholder="Your name" aria-label="Name" value={values.name} onChange={(e) => setValues({ ...values, name: e.target.value })} />
      <input style={inputStyle} type="email" placeholder="you@example.com" aria-label="Email" value={values.email} onChange={(e) => setValues({ ...values, email: e.target.value })} />
      {showPhone && <input style={inputStyle} type="tel" placeholder="Phone number" aria-label="Phone" value={values.phone} onChange={(e) => setValues({ ...values, phone: e.target.value })} />}
      {showAddress && <input style={inputStyle} placeholder="Delivery address" aria-label="Address" value={values.address} onChange={(e) => setValues({ ...values, address: e.target.value })} />}
      {showNotes && (
        <textarea
          style={{ ...inputStyle, minHeight: 70, resize: "vertical" }}
          placeholder="Order notes (optional)"
          aria-label="Notes"
          value={values.notes}
          onChange={(e) => setValues({ ...values, notes: e.target.value })}
        />
      )}
      {props.consentEnabled !== false && (
        <label style={{ display: "flex", gap: 8, fontSize: "0.7rem", color: "var(--muted)", margin: "2px 0 12px", alignItems: "flex-start" }}>
          <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} style={{ marginTop: 2 }} />
          <span>{String(props.consentText ?? "I agree to be contacted about this order.")}</span>
        </label>
      )}
      {error && <div style={{ fontSize: "0.78rem", color: "var(--destructive, #F87171)", marginBottom: 10 }}>{error}</div>}
      <button
        type="submit"
        style={{
          width: "100%",
          padding: "12px 18px",
          borderRadius: "var(--radius)",
          border: "none",
          background: "var(--btn-bg)",
          color: "var(--btn-text)",
          fontWeight: 900,
          cursor: ctx.mode === "editor" ? "default" : "pointer",
        }}
      >
        {String(props.buttonText ?? "Place order")}
      </button>
    </form>
  );
}

function CartWidget({ props }: { props: Props }) {
  const items = (Array.isArray(props.items) ? props.items : []).map((raw) => {
    const parts = String(raw).split("|");
    return { name: (parts[0] ?? "").trim(), qty: (parts[1] ?? "").trim(), price: (parts[2] ?? "").trim() };
  });

  return (
    <div style={CARD_SURFACE}>
      {String(props.title ?? "").trim() && (
        <div style={{ fontSize: "1.15rem", fontWeight: 900, color: "var(--text)", marginBottom: 6 }}>{String(props.title)}</div>
      )}
      {items.map((item, i) => (
        <div key={i} style={{ display: "flex", justifyContent: "space-between", gap: 10, padding: "8px 0", borderBottom: "1px solid rgba(255,255,255,0.08)", fontSize: "0.9rem", color: "var(--text)" }}>
          <span>{item.name}{item.qty ? ` × ${item.qty}` : ""}</span>
          <span style={{ fontWeight: 700 }}>{item.price}</span>
        </div>
      ))}
      {String(props.total ?? "").trim() && (
        <div style={{ display: "flex", justifyContent: "space-between", padding: "12px 0 4px", fontSize: "1.05rem", fontWeight: 900, color: "var(--text)" }}>
          <span>Total</span>
          <span style={{ color: "var(--accent)" }}>{String(props.total)}</span>
        </div>
      )}
      {(() => {
        // "Payment link" = a link created in Settings → Payments (slug, /pay/slug or a full URL). Opens the secure pay page.
        const raw = String(props.payLink ?? "").trim();
        const payHref = !raw ? "" : /^https?:\/\//i.test(raw) ? raw : `/pay/${raw.replace(/^\/?pay\//, "").replace(/^\/+/, "")}`;
        const style: React.CSSProperties = {
          marginTop: 12, display: "block", textAlign: "center", textDecoration: "none", boxSizing: "border-box", width: "100%", padding: "12px 18px",
          borderRadius: "var(--radius)", border: "none", background: "var(--btn-bg)", color: "var(--btn-text)", fontWeight: 900, cursor: "pointer",
        };
        return payHref
          ? <a href={payHref} target="_blank" rel="noopener noreferrer" style={style}>{String(props.buttonText ?? "Checkout")}</a>
          : <button type="button" style={style}>{String(props.buttonText ?? "Checkout")}</button>;
      })()}
    </div>
  );
}

// ─── Digital Products (sold from this page) ───────────────────────────────────
// The page only stores the product id. Title, price and cover are read from the server, and the charge is always the server's price.

function DigitalProductWidget({ props, ctx }: { props: Props; ctx: RenderCtx }) {
  const productId = String(props.productId ?? "").trim();
  const state = useProduct(productId);
  const [open, setOpen] = useState(false);
  const label = String(props.buttonText ?? "Buy now");

  if (state.status === "idle") return <div style={{ ...CARD_SURFACE, textAlign: "center", color: "var(--text-muted)", fontSize: "0.85rem" }}>{ctx.mode === "editor" ? "Choose a digital product in the settings panel." : null}</div>;
  if (state.status === "loading") return <div style={{ ...CARD_SURFACE, color: "var(--text-muted)", fontSize: "0.85rem" }}>Loading…</div>;
  if (state.status !== "ready") return <div style={{ ...CARD_SURFACE, textAlign: "center", color: "var(--text-muted)", fontSize: "0.85rem" }}>{ctx.mode === "editor" ? "This product is a draft or no longer exists. Publish it under Digital Products." : "This product isn't available right now."}</div>;
  const { product } = state;
  const canBuy = state.buyable || ctx.mode !== "live";
  return (
    <div style={{ ...CARD_SURFACE, padding: 0, overflow: "hidden" }}>
      {props.showCover !== false && product.coverUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={product.coverUrl} alt={product.title} style={{ width: "100%", aspectRatio: "3 / 2", objectFit: "cover", display: "block" }} />
      ) : null}
      <div style={{ padding: 16, display: "grid", gap: 8 }}>
        {product.badge ? <span style={{ justifySelf: "start", fontSize: "0.7rem", fontWeight: 800, padding: "3px 9px", borderRadius: 999, background: "var(--accent)", color: "var(--btn-text)" }}>{product.badge}</span> : null}
        <div style={{ fontSize: "1.15rem", fontWeight: 900, color: "var(--text)" }}>{product.title}</div>
        {props.showDescription !== false && product.description ? <div style={{ fontSize: "0.88rem", color: "var(--text-muted)", whiteSpace: "pre-line" }}>{product.description}</div> : null}
        <div style={{ display: "flex", alignItems: "baseline", gap: 8 }}>
          <span style={{ fontSize: "1.3rem", fontWeight: 900, color: "var(--accent)" }}>{formatPrice(product.price, product.currency)}</span>
          {product.compareAtPrice ? <s style={{ color: "var(--text-muted)", fontSize: "0.9rem" }}>{formatPrice(product.compareAtPrice, product.currency)}</s> : null}
        </div>
        <button type="button" disabled={!canBuy} onClick={() => setOpen(true)} style={{ padding: "12px 18px", borderRadius: "var(--radius)", border: "none", background: "var(--btn-bg)", color: "var(--btn-text)", fontWeight: 900, cursor: canBuy ? "pointer" : "not-allowed", opacity: canBuy ? 1 : 0.6 }}>
          {canBuy ? label : "Not available yet"}
        </button>
      </div>
      {open ? <CheckoutWindow productId={productId} info={state} mode={ctx.mode} pipelineId={ctx.pipelineId} onClose={() => setOpen(false)} /> : null}
    </div>
  );
}

function BuyButtonWidget({ props, ctx }: { props: Props; ctx: RenderCtx }) {
  const productId = String(props.productId ?? "").trim();
  const state = useProduct(productId);
  const [open, setOpen] = useState(false);
  const ready = state.status === "ready";
  const canBuy = ready && (state.buyable || ctx.mode !== "live");
  const text = String(props.label ?? "Buy now");
  const price = ready && props.showPrice !== false ? ` · ${formatPrice(state.product.price, state.product.currency)}` : "";
  return (
    <>
      <button type="button" disabled={ctx.mode === "live" && !canBuy} onClick={() => { if (!productId) { return; } setOpen(true); }}
        style={{ width: "100%", boxSizing: "border-box", padding: "14px 22px", borderRadius: "var(--radius)", border: "none", background: "var(--btn-bg)", color: "var(--btn-text)", fontWeight: 900, fontSize: "1rem", cursor: "pointer", opacity: ctx.mode === "live" && !canBuy ? 0.6 : 1 }}>
        {text}{price}
      </button>
      {ctx.mode === "editor" && !productId ? <div style={{ fontSize: "0.72rem", color: "var(--text-muted)", marginTop: 4 }}>Choose a digital product in the settings panel.</div> : null}
      {open && ready ? <CheckoutWindow productId={productId} info={state} mode={ctx.mode} pipelineId={ctx.pipelineId} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

function SearchBarWidget({ props, ctx }: { props: Props; ctx: RenderCtx }) {
  const [query, setQuery] = useState("");

  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        if (ctx.mode !== "live") return;
        const template = String(props.searchUrl ?? "").trim();
        if (template) {
          window.location.href = template.replace("{q}", encodeURIComponent(query));
        }
      }}
      style={{ width: "100%", display: "flex", gap: 8, flexWrap: "wrap" }}
    >
      <input
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder={String(props.placeholder ?? "Search…")}
        aria-label="Search"
        style={{
          flex: "1 1 220px",
          padding: "11px 14px",
          borderRadius: "var(--radius)",
          border: "1px solid var(--muted)",
          background: "var(--surface, rgba(255,255,255,0.06))",
          color: "var(--text)",
          fontSize: "0.92rem",
          boxSizing: "border-box",
        }}
      />
      <button
        type="submit"
        style={{ padding: "11px 20px", borderRadius: "var(--radius)", border: "none", background: "var(--btn-bg)", color: "var(--btn-text)", fontWeight: 800, cursor: ctx.mode === "editor" ? "default" : "pointer" }}
      >
        {String(props.buttonText ?? "Search")}
      </button>
    </form>
  );
}

function CollectionListWidget({ props, ctx }: { props: Props; ctx: RenderCtx }) {
  const collections = (Array.isArray(props.items) ? props.items : []).map((raw) => {
    const parts = String(raw).split("|");
    return {
      image: (parts[0] ?? "").trim(),
      name: (parts[1] ?? "").trim(),
      link: (parts[2] ?? "").trim(),
      count: (parts[3] ?? "").trim(),
    };
  });
  const columns = Math.min(4, Math.max(2, Number(props.columns) || 3));

  return (
    <div style={{ width: "100%" }}>
      {String(props.title ?? "").trim() && (
        <div style={{ fontSize: "1.15rem", fontWeight: 900, color: "var(--text)", marginBottom: 12 }}>{String(props.title)}</div>
      )}
      <div style={{ display: "grid", gridTemplateColumns: `repeat(auto-fill, minmax(min(100%, ${Math.floor(100 / columns)}%), 1fr))`, gap: 10 }}>
        {collections.map((collection, i) => (
          <a
            key={i}
            href={collection.link || "#"}
            target={collection.link ? "_blank" : undefined}
            rel="noopener noreferrer"
            onClick={(e) => {
              if (ctx.mode === "editor") e.preventDefault();
            }}
            style={{ ...CARD_SURFACE, padding: 0, overflow: "hidden", textDecoration: "none" }}
          >
            {collection.image ? (
              <img src={collection.image} alt={collection.name || `Collection ${i + 1}`} style={{ width: "100%", aspectRatio: "4 / 3", objectFit: "cover", display: "block" }} />
            ) : (
              <div style={{ width: "100%", aspectRatio: "4 / 3", display: "flex", alignItems: "center", justifyContent: "center", border: "1px dashed var(--muted)", color: "var(--muted)" }}>
                🗂
              </div>
            )}
            <div style={{ padding: 12, display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
              <span style={{ fontWeight: 800, color: "var(--text)" }}>{collection.name || "Collection"}</span>
              {collection.count && (
                <span style={{ fontSize: "0.7rem", fontWeight: 800, color: "var(--muted)", border: "1px solid var(--border-color, rgba(255,255,255,0.16))", borderRadius: 999, padding: "2px 8px" }}>
                  {collection.count}
                </span>
              )}
            </div>
          </a>
        ))}
      </div>
    </div>
  );
}

// ─── Featured products · upsell · featured product ───────────────────────────

function FeaturedProductsWidget({ props, ctx }: { props: Props; ctx: RenderCtx }) {
  const rawItems = Array.isArray(props.items) ? props.items : [];
  const products = rawItems.map((raw) => {
    const parts = String(raw).split("|");
    return {
      image: (parts[0] ?? "").trim(),
      name: (parts[1] ?? "").trim(),
      price: (parts[2] ?? "").trim(),
      link: (parts[3] ?? "").trim(),
      badges: (parts[4] ?? "").split(",").map((s) => s.trim()).filter(Boolean),
      oldPrice: (parts[5] ?? "").trim(),
      discount: (parts[6] ?? "").trim(),
    };
  });
  const columns = Math.min(4, Math.max(2, Number(props.columns) || 3));
  const perPage = Math.max(1, Number(props.perPage) || 3);
  const [page, setPage] = useState(0);
  const pageCount = Math.max(1, Math.ceil(products.length / perPage));
  const current = Math.min(page, pageCount - 1);
  const visible = products.slice(current * perPage, current * perPage + perPage);

  /** Rewrite one product's fields back into the items list. */
  const updateItem = (index: number, patch: Partial<(typeof products)[number]>) => {
    const next = rawItems.map((raw, i) => {
      if (i !== index) return raw;
      const merged = { ...products[i], ...patch };
      return [merged.image, merged.name, merged.price, merged.link, merged.badges.join(", "), merged.oldPrice, merged.discount].join(" | ");
    });
    ctx.onPatchProps?.({ items: next });
  };

  /** Inline text editing scoped to one product field. */
  const editCtx = (index: number, key: "name" | "price" | "oldPrice" | "discount"): RenderCtx => ({
    ...ctx,
    onEditText: (_propKey, value) => updateItem(index, { [key]: value.trim() }),
  });

  const pageButton: React.CSSProperties = {
    padding: "8px 18px",
    borderRadius: 8,
    border: "1px solid var(--border)",
    background: "transparent",
    color: "var(--text)",
    fontWeight: 800,
    fontSize: "0.85rem",
    cursor: "pointer",
  };

  return (
    <div style={{ width: "100%" }}>
      {String(props.title ?? "").trim() && (
        <div style={{ fontSize: "1.15rem", fontWeight: 900, color: "var(--text)", marginBottom: 12 }}>{String(props.title)}</div>
      )}
      <div style={{ display: "grid", gridTemplateColumns: `repeat(auto-fill, minmax(min(100%, ${Math.floor(100 / columns)}%), 1fr))`, gap: 12 }}>
        {visible.map((product, i) => {
          const index = current * perPage + i;
          const cardStyle: React.CSSProperties = {
            ...CARD_SURFACE,
            padding: 0,
            overflow: "hidden",
            textDecoration: "none",
            position: "relative",
          };
          const cardBody = (
            <>
              <ImagePicker ctx={ctx} label="Upload" onUploaded={(url) => updateItem(index, { image: url })}>
                {product.image ? (
                  <img src={product.image} alt={product.name || `Product ${index + 1}`} style={{ width: "100%", aspectRatio: "3 / 2", objectFit: "cover", display: "block" }} />
                ) : (
                  <div style={{ width: "100%", aspectRatio: "3 / 2", display: "flex", alignItems: "center", justifyContent: "center", border: "1px dashed var(--muted)", color: "var(--muted)" }}>
                    📦
                  </div>
                )}
              </ImagePicker>
              <div style={{ padding: 14, display: "flex", flexDirection: "column", gap: 6 }}>
                {product.badges.length > 0 && (
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                    {product.badges.map((badge, b) => (
                      <span
                        key={`${badge}-${b}`}
                        style={{
                          fontSize: "0.62rem",
                          fontWeight: 800,
                          padding: "3px 9px",
                          borderRadius: 999,
                          border: "1px solid color-mix(in srgb, var(--accent) 55%, transparent)",
                          color: "var(--accent)",
                          whiteSpace: "nowrap",
                        }}
                      >
                        {badge}
                      </span>
                    ))}
                  </div>
                )}
                <EditableText
                  tag="span"
                  propKey="name"
                  value={product.name || "Product"}
                  ctx={editCtx(index, "name")}
                  style={{ fontWeight: 800, color: "var(--text)", textDecoration: "underline" }}
                />
                <div style={{ display: "flex", alignItems: "baseline", flexWrap: "wrap", gap: 8 }}>
                  <EditableText
                    tag="span"
                    propKey="price"
                    value={product.price}
                    ctx={editCtx(index, "price")}
                    style={{ fontWeight: 900, color: "var(--text)", fontSize: "1.05rem" }}
                  />
                  {product.oldPrice && (
                    <EditableText
                      tag="span"
                      propKey="oldPrice"
                      value={product.oldPrice}
                      ctx={editCtx(index, "oldPrice")}
                      style={{ color: "var(--muted)", textDecoration: "line-through", fontSize: "0.95rem" }}
                    />
                  )}
                  {product.discount && (
                    <EditableText
                      tag="span"
                      propKey="discount"
                      value={product.discount}
                      ctx={editCtx(index, "discount")}
                      style={{ color: "#22C55E", fontWeight: 800, fontSize: "0.95rem" }}
                    />
                  )}
                </div>
              </div>
            </>
          );

          // In the editor the card is a plain container: an <a> would swallow the
          // upload picker's (and inline text's) click default actions.
          return ctx.mode === "editor" ? (
            <div key={index} style={cardStyle}>
              {cardBody}
            </div>
          ) : (
            <a
              key={index}
              href={product.link || "#"}
              target={product.link ? "_blank" : undefined}
              rel="noopener noreferrer"
              style={cardStyle}
            >
              {cardBody}
            </a>
          );
        })}
      </div>

      {pageCount > 1 && (
        <div style={{ display: "flex", justifyContent: "center", alignItems: "center", gap: 12, marginTop: 16 }}>
          <button
            type="button"
            disabled={current === 0}
            onClick={() => setPage(Math.max(0, current - 1))}
            style={{ ...pageButton, opacity: current === 0 ? 0.5 : 1, cursor: current === 0 ? "not-allowed" : "pointer" }}
          >
            Previous
          </button>
          <span style={{ fontWeight: 800, color: "var(--text)", fontSize: "0.95rem" }}>
            Page {current + 1} / {pageCount}
          </span>
          <button
            type="button"
            disabled={current >= pageCount - 1}
            onClick={() => setPage(Math.min(pageCount - 1, current + 1))}
            style={{
              ...pageButton,
              border: "1px solid var(--accent)",
              color: "var(--accent)",
              opacity: current >= pageCount - 1 ? 0.5 : 1,
              cursor: current >= pageCount - 1 ? "not-allowed" : "pointer",
            }}
          >
            Next
          </button>
        </div>
      )}
    </div>
  );
}

function UpsellWidget({ props, ctx }: { props: Props; ctx: RenderCtx }) {
  const link = String(props.link ?? "").trim();
  const cta =
    link && ctx.mode !== "editor" ? (
      <a
        href={link}
        target="_blank"
        rel="noopener noreferrer"
        style={{
          display: "block",
          width: "100%",
          padding: "13px 18px",
          borderRadius: "var(--radius)",
          background: "var(--btn-bg)",
          color: "var(--btn-text)",
          fontWeight: 900,
          textAlign: "center",
          textDecoration: "none",
          boxSizing: "border-box",
        }}
      >
        {String(props.buttonText ?? "Yes, upgrade my order")}
      </a>
    ) : (
      <button
        type="button"
        style={{
          width: "100%",
          padding: "13px 18px",
          borderRadius: "var(--radius)",
          border: "none",
          background: "var(--btn-bg)",
          color: "var(--btn-text)",
          fontWeight: 900,
          cursor: ctx.mode === "editor" ? "default" : "pointer",
        }}
      >
        {String(props.buttonText ?? "Yes, upgrade my order")}
      </button>
    );

  return (
    <div
      style={{
        ...CARD_SURFACE,
        alignItems: "center",
        textAlign: "center",
        gap: 10,
        border: "2px solid var(--accent)",
        background: "linear-gradient(160deg, color-mix(in srgb, var(--accent) 18%, transparent), rgba(255,255,255,0.05))",
      }}
    >
      <div style={{ fontSize: "0.72rem", fontWeight: 900, letterSpacing: "0.12em", textTransform: "uppercase", color: "var(--accent)" }}>
        {String(props.title ?? "One-time offer")}
      </div>
      <div style={{ fontSize: "1.15rem", fontWeight: 900, color: "var(--text)" }}>{String(props.productName ?? "Upgrade")}</div>
      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "center", gap: 10 }}>
        {String(props.originalPrice ?? "").trim() && (
          <span style={{ fontSize: "1.05rem", color: "var(--muted)", textDecoration: "line-through" }}>{String(props.originalPrice)}</span>
        )}
        <span style={{ fontSize: "1.9rem", fontWeight: 900, color: "var(--accent)" }}>{String(props.price ?? "")}</span>
      </div>
      {String(props.description ?? "").trim() && (
        <div style={{ fontSize: "0.88rem", color: "var(--muted)", lineHeight: 1.6 }}>{String(props.description)}</div>
      )}
      <div style={{ width: "100%" }}>{cta}</div>
      {String(props.urgencyText ?? "").trim() && (
        <div style={{ fontSize: "0.75rem", fontWeight: 700, color: "var(--accent)" }}>⏰ {String(props.urgencyText)}</div>
      )}
    </div>
  );
}

function FeaturedProductWidget({ props, ctx }: { props: Props; ctx: RenderCtx }) {
  const link = String(props.link ?? "").trim();
  const image = String(props.image ?? "").trim();

  return (
    <div style={{ width: "100%", display: "flex", flexWrap: "wrap", alignItems: "center", gap: 18 }}>
      <div style={{ width: "100%", maxWidth: 320 }}>
        <ImagePicker ctx={ctx}>
          {image ? (
            <img src={image} alt={String(props.name ?? "Featured product")} style={{ width: "100%", borderRadius: "var(--radius)", display: "block", objectFit: "cover" }} />
          ) : (
            <div style={{ width: "100%", aspectRatio: "1 / 1", borderRadius: "var(--radius)", border: "1px dashed var(--muted)", display: "flex", alignItems: "center", justifyContent: "center", color: "var(--muted)", fontSize: "1.5rem" }}>
              📦
            </div>
          )}
        </ImagePicker>
      </div>
      <div style={{ flex: "1 1 240px", minWidth: 0, display: "flex", flexDirection: "column", gap: 8 }}>
        {String(props.badge ?? "").trim() && (
          <span style={{ alignSelf: "flex-start", background: "var(--accent)", color: "var(--btn-text)", fontSize: "0.62rem", fontWeight: 800, letterSpacing: "0.05em", textTransform: "uppercase", padding: "3px 10px", borderRadius: 999 }}>
            {String(props.badge)}
          </span>
        )}
        <EditableText
          tag="span"
          propKey="name"
          value={String(props.name ?? "Featured product")}
          ctx={ctx}
          style={{ fontSize: "1.35rem", fontWeight: 900, color: "var(--text)" }}
        />
        {String(props.price ?? "").trim() && (
          <EditableText
            tag="span"
            propKey="price"
            value={String(props.price)}
            ctx={ctx}
            style={{ fontSize: "1.5rem", fontWeight: 900, color: "var(--accent)" }}
          />
        )}
        {String(props.description ?? "").trim() && (
          <EditableText
            tag="p"
            propKey="description"
            value={String(props.description)}
            ctx={ctx}
            style={{ fontSize: "0.92rem", color: "var(--muted)", lineHeight: 1.7, margin: 0 }}
          />
        )}
        <a
          href={link && ctx.mode !== "editor" ? link : "#"}
          target={link ? "_blank" : undefined}
          rel="noopener noreferrer"
          onClick={(e) => {
            if (ctx.mode === "editor" || !link) e.preventDefault();
          }}
          style={{
            alignSelf: "flex-start",
            padding: "12px 22px",
            borderRadius: "var(--radius)",
            background: "var(--btn-bg)",
            color: "var(--btn-text)",
            fontWeight: 900,
            textDecoration: "none",
          }}
        >
          {String(props.buttonText ?? "Buy now")}
        </a>
      </div>
    </div>
  );
}

// ─── Rich text ───────────────────────────────────────────────────────────────

function RichTextWidget({ props }: { props: Props }) {
  const html = String(props.html ?? "");
  if (!html.trim()) {
    return (
      <div
        style={{
          width: "100%",
          minHeight: 72,
          borderRadius: "var(--radius)",
          border: "1px dashed var(--muted)",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          color: "var(--muted)",
        }}
      >
        Rich Text — add formatted content in Content
      </div>
    );
  }
  return (
    <div
      style={{ width: "100%", lineHeight: 1.75, color: "var(--text)", overflowWrap: "anywhere" }}
      dangerouslySetInnerHTML={{ __html: sanitizeHtml(html) }}
    />
  );
}

// ─── On-canvas image upload (editor only, plan §5.7 image drop-in) ───────────
// The whole image area is a <label> wrapping the file input — clicking anywhere
// on the image opens the picker natively (works on every browser, unlike
// .click() on display:none inputs).

function ImagePicker({
  ctx,
  onUploaded,
  label = "Upload image",
  children,
}: {
  ctx: RenderCtx;
  onUploaded?: (url: string) => void;
  label?: string;
  children?: ReactNode;
}) {
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (ctx.mode !== "editor" || !ctx.onPatchProps) return <>{children}</>;

  return (
    <label
      aria-label={label}
      title="Click to upload an image"
      onClick={(e) => {
        // Never let outer click handlers (e.g. a linked product card's
        // preventDefault) cancel this label's file-picker activation.
        e.stopPropagation();
      }}
      style={{ position: "relative", display: "block", width: "100%", cursor: "pointer" }}
    >
      {children}
      <input
        type="file"
        accept={IMAGE_ACCEPT}
        style={{ position: "absolute", width: 1, height: 1, opacity: 0, pointerEvents: "none" }}
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (!file) return;
          setError(null);
          setProgress(0);
          void uploadMedia("image", file, setProgress).then((result) => {
            setProgress(null);
            if (result.ok) (onUploaded ?? ((url: string) => ctx.onPatchProps?.({ url })))(result.url);
            else setError(result.error);
          });
        }}
      />
      <span
        style={{
          position: "absolute",
          top: 8,
          right: 8,
          padding: "7px 12px",
          borderRadius: 999,
          border: "1px solid rgba(255,255,255,0.25)",
          background: "rgba(0,0,0,0.62)",
          color: "#fff",
          fontSize: "0.72rem",
          fontWeight: 800,
          boxShadow: "0 8px 20px rgba(0,0,0,0.35)",
          whiteSpace: "nowrap",
        }}
      >
        {progress !== null ? `Uploading… ${progress}%` : `⬆ ${label}`}
      </span>
      {error && (
        <span
          style={{
            position: "absolute",
            top: 42,
            right: 8,
            padding: "4px 8px",
            borderRadius: 6,
            background: "rgba(0,0,0,0.7)",
            color: "var(--destructive, #F87171)",
            fontSize: "0.64rem",
            whiteSpace: "nowrap",
          }}
        >
          {error}
        </span>
      )}
    </label>
  );
}

// ─── Registry ─────────────────────────────────────────────────────────────────

export const WIDGETS: Record<ElementTypeName, WidgetDef> = {
  headline: {
    type: "headline",
    name: "Headline",
    category: "text",
    icon: "H",
    defaultProps: { text: "Your big idea, in one line" },
    fields: [{ key: "text", label: "Text", type: "text" }],
    defaultStyles: { fontSize: "clamp(1.9rem, 4.5vw, 3rem)", fontWeight: "800", lineHeight: "1.12", color: "var(--text)" },
    render: (props, ctx) => <EditableText tag={ctx.mode === "editor" || !ctx.claimH1 || ctx.claimH1() ? "h1" : "h2"} propKey="text" value={String(props.text ?? "")} ctx={ctx} style={{ margin: 0 }} />,
  },
  subheadline: {
    type: "subheadline",
    name: "Sub-headline",
    category: "text",
    icon: "H2",
    defaultProps: { text: "A supporting line that explains the offer." },
    fields: [{ key: "text", label: "Text", type: "text" }],
    defaultStyles: { fontSize: "1.15rem", lineHeight: "1.55", color: "var(--muted)", fontWeight: "500" },
    render: (props, ctx) => <EditableText tag="h2" propKey="text" value={String(props.text ?? "")} ctx={ctx} style={{ margin: 0 }} />,
  },
  paragraph: {
    type: "paragraph",
    name: "Paragraph",
    category: "text",
    icon: "¶",
    defaultProps: { text: "Tell your story here. Explain the value, keep it clear and concrete." },
    fields: [{ key: "text", label: "Text", type: "textarea" }],
    defaultStyles: { fontSize: "1rem", lineHeight: "1.7", color: "var(--muted)" },
    render: (props, ctx) => <EditableText tag="p" propKey="text" value={String(props.text ?? "")} ctx={ctx} style={{ margin: 0 }} />,
  },
  richText: {
    type: "richText",
    name: "Rich Text",
    category: "text",
    icon: "A̲",
    isNew: true,
    defaultProps: {
      html: "<p>Write <strong>rich text</strong> with <em>emphasis</em>, <u>underline</u> and <a href=\"https://example.com\">links</a>.</p><ul><li>Bulleted point one</li><li>Bulleted point two</li></ul>",
    },
    fields: [
      {
        key: "html",
        label: "Content (HTML)",
        type: "textarea",
        help: "Formatting allowed: <strong>, <em>, <u>, <a>, lists, headings, quotes… Scripts and styles are removed.",
      },
    ],
    render: (props) => <RichTextWidget props={props} />,
  },
  bulletList: {
    type: "bulletList",
    name: "Bullet list",
    category: "text",
    icon: "•",
    defaultProps: { items: ["Without a big budget", "Without technical knowledge", "Without a team"] },
    fields: [{ key: "items", label: "Items", type: "list" }],
    render: (props) => {
      const items: string[] = Array.isArray(props.items) ? props.items : [];
      return (
        <ul style={{ margin: 0, padding: 0, listStyle: "none", display: "flex", flexDirection: "column", gap: 8 }}>
          {items.map((item, i) => (
            <li key={i} style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
              <span
                aria-hidden="true"
                style={{
                  width: 18,
                  height: 18,
                  borderRadius: 5,
                  background: "var(--secondary, var(--accent))",
                  color: "var(--secondary-text, #fff)",
                  fontSize: 11,
                  fontWeight: 900,
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  flexShrink: 0,
                  marginTop: 2,
                }}
              >
                ✓
              </span>
              <span style={{ color: "var(--text)" }}>{item}</span>
            </li>
          ))}
        </ul>
      );
    },
  },
  button: {
    type: "button",
    name: "Button",
    category: "buttons",
    icon: "▢",
    defaultProps: { label: "Continue →", linkType: "page", url: "/", pageId: "" },
    fields: [
      { key: "label", label: "Label", type: "text" },
      {
        key: "linkType",
        label: "Links to",
        type: "select",
        options: [
          { value: "page", label: "Funnel page" },
          { value: "next", label: "Next step in funnel" },
          { value: "url", label: "URL" },
          { value: "phone", label: "Phone call" },
          { value: "whatsapp", label: "WhatsApp" },
        ],
      },
      { key: "pageId", label: "Page", type: "text", help: "Page id from the Pages panel (linkType = Funnel page)." },
      { key: "url", label: "URL / number", type: "text" },
    ],
    defaultStyles: {
      display: "inline-flex",
      justifyContent: "center",
      width: "fit-content",
      padding: "13px 26px",
      borderRadius: "var(--radius)",
      background: "var(--btn-bg)",
      color: "var(--btn-text)",
      fontWeight: "800",
      fontSize: "1rem",
      border: "none",
      cursor: "pointer",
      textDecoration: "none",
    },
    render: (props, ctx) => {
      const label = String(props.label ?? "Continue →");
      const linkType = String(props.linkType ?? "url");
      const onClick = (e: React.MouseEvent) => {
        if (ctx.mode === "editor") {
          e.preventDefault();
          return;
        }
        if (linkType === "next") {
          e.preventDefault(); // only a published funnel page knows its next step
        } else if (linkType === "page" && props.pageId) {
          e.preventDefault();
          ctx.navigate(String(props.pageId));
        } else if (linkType === "phone") {
          e.preventDefault();
          if (typeof window !== "undefined") window.location.href = `tel:${props.url ?? ""}`;
        } else if (linkType === "whatsapp") {
          e.preventDefault();
          if (typeof window !== "undefined") window.open(`https://wa.me/${String(props.url ?? "").replace(/\D/g, "")}`, "_blank");
        }
      };
      return (
        <a href={linkType === "url" ? String(props.url ?? "#") : "#"} onClick={onClick}>
          {label}
        </a>
      );
    },
  },
  image: {
    type: "image",
    name: "Image",
    category: "media",
    icon: "🖼",
    defaultProps: { url: "", alt: "" },
    fields: [
      { key: "url", label: "Image URL", type: "text", help: "Use the Upload button to self-host an image file on this server." },
      { key: "alt", label: "Alt text", type: "text", help: "Required for accessibility (plan §5.12)." },
    ],
    render: (props, ctx) => (
      <ImagePicker ctx={ctx}>
        {props.url ? (
          <img
            src={String(props.url)}
            alt={String(props.alt ?? "")}
            style={{
              width: "100%",
              aspectRatio: "var(--img-ratio, auto)",
              objectFit: "cover",
              borderRadius: "var(--img-radius, var(--radius))",
              display: "block",
            }}
          />
        ) : (
          <div
            style={{
              width: "100%",
              aspectRatio: "var(--img-ratio, 16 / 7)",
              borderRadius: "var(--img-radius, var(--radius))",
              border: "1px dashed var(--muted)",
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              justifyContent: "center",
              gap: 6,
              color: "var(--muted)",
              textAlign: "center",
              padding: 10,
              boxSizing: "border-box",
            }}
          >
            <span style={{ fontSize: "1.4rem" }}>🖼</span>
            <span style={{ fontSize: "0.72rem" }}>Set or upload an image in Content</span>
          </div>
        )}
      </ImagePicker>
    ),
  },
  imageSlider: {
    type: "imageSlider",
    name: "Image Slider",
    category: "media",
    icon: "🎞",
    defaultProps: {
      items: ["| Slide one — set an image URL", "| Slide two — set an image URL"],
      autoplay: true,
      interval: 4000,
      showDots: true,
    },
    fields: [
      { key: "items", label: "Slides (image URL | caption)", type: "list" },
      { key: "autoplay", label: "Auto-play", type: "toggle" },
      { key: "interval", label: "Interval (ms)", type: "number" },
      { key: "showDots", label: "Show dots", type: "toggle" },
    ],
    render: (props) => <ImageSliderWidget props={props} />,
  },
  video: {
    type: "video",
    name: "Video",
    category: "media",
    icon: "▶",
    defaultProps: {
      url: "",
      showPlayButton: true,
      playButtonColor: "",
      playButtonIconColor: "#FFFFFF",
      playButtonSize: 58,
      playButtonOpacity: 100,
      playButtonShadow: true,
    },
    fields: [
      {
        key: "url",
        label: "Video URL (YouTube/Vimeo or self-hosted)",
        type: "text",
        help: "Use the Upload button to self-host a video file on this server. Funnel watch tracking works with uploaded files, YouTube and Vimeo.",
      },
      { key: "offerText", label: "Offer button text", type: "text", help: "A button that appears under the video. Needs a link too." },
      { key: "offerUrl", label: "Offer button link", type: "text" },
      { key: "offerAt", label: "Show it at (seconds)", type: "number", help: "Uploaded files, YouTube and Vimeo." },
      {
        key: "showPlayButton",
        label: "Center start button",
        type: "toggle",
        help: "Big play button in the middle of the video — clicking starts playback.",
      },
      {
        key: "playButtonColor",
        label: "Button color",
        type: "color",
        help: "Empty = theme accent gradient.",
      },
      { key: "playButtonIconColor", label: "Icon color", type: "color" },
      { key: "playButtonSize", label: "Button size (px)", type: "number", help: "24–180 px. Default 58." },
      { key: "playButtonOpacity", label: "Opacity (%)", type: "number", help: "0–100." },
      { key: "playButtonShadow", label: "Glow shadow", type: "toggle" },
    ],
    render: (props, ctx) => <VideoWidget props={props} nodeId={ctx.nodeId ?? ""} editing={ctx.mode === "editor"} />,
  },
  blogPosts: {
    type: "blogPosts",
    name: "Blog Posts",
    category: "blog",
    icon: "📰",
    defaultProps: {
      title: "Latest posts",
      buttonText: "Read more",
      items: [
        "7 Ways to Grow a Local Business | Practical marketing ideas you can apply this week. | Mar 4, 2026",
        "The Simple Automation Stack | Save 10+ hours a week with these workflows. | Feb 21, 2026",
        "How to Price Your Services | A no-nonsense guide to profitable retainers. | Feb 8, 2026",
      ],
    },
    fields: [
      { key: "title", label: "Section title", type: "text" },
      { key: "items", label: "Posts (Title | Excerpt | Date)", type: "list" },
      { key: "buttonText", label: "Link text", type: "text" },
    ],
    render: (props) => <BlogPostsWidget props={props} />,
  },
  categoryNav: {
    type: "categoryNav",
    name: "Category Navigation",
    category: "blog",
    icon: "🗂",
    defaultProps: { items: ["All", "Marketing", "Sales", "Automation", "Case studies"] },
    fields: [{ key: "items", label: "Categories", type: "list" }],
    render: (props) => <CategoryNavWidget props={props} />,
  },
  socialShare: {
    type: "socialShare",
    name: "Social Share",
    category: "blog",
    icon: "📤",
    defaultProps: { label: "Share this:", networks: ["facebook", "x", "linkedin", "whatsapp", "email", "copy"] },
    fields: [
      { key: "label", label: "Label", type: "text" },
      {
        key: "networks",
        label: "Networks",
        type: "list",
        help: "facebook · x · linkedin · whatsapp · email · copy",
      },
    ],
    render: (props, ctx) => <ShareWidget props={props} ctx={ctx} />,
  },
  subscribe: {
    type: "subscribe",
    name: "Subscribe to Mailing List",
    category: "blog",
    icon: "✉️",
    defaultProps: {
      title: "Subscribe to our mailing list",
      placeholder: "Your email address",
      buttonText: "Subscribe",
      showConsent: true,
      consentText: "I agree to receive emails and can unsubscribe at any time.",
      successMessage: "You're subscribed! Check your inbox to confirm.",
    },
    fields: [
      { key: "title", label: "Title", type: "text" },
      { key: "placeholder", label: "Input placeholder", type: "text" },
      { key: "buttonText", label: "Button text", type: "text" },
      { key: "showConsent", label: "Consent checkbox", type: "toggle" },
      { key: "consentText", label: "Consent text", type: "textarea" },
      { key: "successMessage", label: "Success message", type: "text" },
    ],
    render: (props, ctx) => <SubscribeWidget props={props} ctx={ctx} />,
  },
  code: {
    type: "code",
    name: "Code",
    category: "custom",
    icon: "‹/›",
    defaultProps: { html: "<h3>Custom HTML block</h3><p>Style it with your own markup.</p>" },
    fields: [
      {
        key: "html",
        label: "HTML",
        type: "textarea",
        help: "Scripts, styles and event handlers are stripped for safety (plan §10).",
      },
    ],
    render: (props) => <CodeWidget props={props} />,
  },
  survey: {
    type: "survey",
    name: "Survey",
    category: "custom",
    icon: "☷",
    defaultProps: {
      title: "Quick survey",
      items: [
        "How do you currently find customers? | Referrals, Social media, Paid ads, Other",
        "What's your biggest bottleneck right now? | Time, Leads, Pricing, Delivery",
      ],
      collectEmail: true,
      successMessage: "Thanks! Your answers were recorded.",
    },
    fields: [
      { key: "title", label: "Title", type: "text" },
      { key: "items", label: "Questions (Question | Option, Option)", type: "list" },
      {
        key: "collectEmail",
        label: "Collect email at the end",
        type: "toggle",
        help: "Answers are saved to the lead in your pipeline (form snapshot).",
      },
      { key: "successMessage", label: "Success message", type: "text" },
    ],
    render: (props, ctx) => <QuestionnaireWidget props={props} ctx={ctx} scored={false} />,
  },
  quiz: {
    type: "quiz",
    name: "Quiz",
    category: "custom",
    icon: "☑",
    isNew: true,
    defaultProps: {
      title: "How ready is your business for automation?",
      items: [
        "Do you use a CRM? | Yes:2, Sometimes:1, Not yet:0",
        "Are follow-ups automated? | Fully:2, Partially:1, No:0",
        "Do you track where leads come from? | Always:2, Rarely:1, Never:0",
      ],
      collectEmail: true,
      successMessage: "Thanks for taking the quiz!",
    },
    fields: [
      { key: "title", label: "Title", type: "text" },
      { key: "items", label: "Questions (Question | Option:score, …)", type: "list" },
      { key: "collectEmail", label: "Collect email at the end", type: "toggle" },
      { key: "successMessage", label: "Success message", type: "text" },
    ],
    render: (props, ctx) => <QuestionnaireWidget props={props} ctx={ctx} scored={true} />,
  },
  calendar: {
    type: "calendar",
    name: "Calendar",
    category: "custom",
    icon: "🗓",
    defaultProps: {
      title: "Upcoming events",
      items: ["Mon 21 Sept | Live Demo | 20:00", "Thu 24 Sept | Q&A Session | 18:30", "Tue 29 Sept | Workshop | 11:00"],
    },
    fields: [
      { key: "title", label: "Title", type: "text" },
      { key: "items", label: "Events (Date | Title | Time)", type: "list" },
    ],
    render: (props) => <CalendarWidget props={props} />,
  },
  services: {
    type: "services",
    name: "Services",
    category: "custom",
    icon: "🛠",
    defaultProps: {
      title: "What we do",
      items: [
        "Strategy Session | A 60-minute audit of your current marketing. | Free",
        "Growth Package | Full funnel build with automation and reporting. | ₹50,000/mo",
        "Website Refresh | Conversion-focused redesign in 2 weeks. | ₹30,000",
      ],
    },
    fields: [
      { key: "title", label: "Title", type: "text" },
      { key: "items", label: "Services (Title | Description | Price)", type: "list" },
    ],
    render: (props) => <ServicesWidget props={props} />,
  },
  rentals: {
    type: "rentals",
    name: "Rentals",
    category: "custom",
    icon: "🔑",
    defaultProps: {
      title: "Available for rent",
      items: [
        "| Premium Camera Kit | ₹2,500/day | 4K camera, tripod and lighting set.",
        "| Party Sound System | ₹1,800/day | Speakers, mixer and wireless mics.",
      ],
    },
    fields: [
      { key: "title", label: "Title", type: "text" },
      { key: "items", label: "Rentals (Image URL | Name | Price | Description)", type: "list" },
    ],
    render: (props) => <RentalsWidget props={props} />,
  },
  map: {
    type: "map",
    name: "Map",
    category: "custom",
    icon: "🗺",
    defaultProps: { address: "Bandra West, Mumbai", embedUrl: "", height: 320 },
    fields: [
      { key: "address", label: "Address or place", type: "text", help: "Used to build a Google Maps embed." },
      { key: "embedUrl", label: "Custom embed URL (https)", type: "text", help: "Optional — overrides the address lookup." },
      { key: "height", label: "Height (px)", type: "number" },
    ],
    render: (props) => <MapWidget props={props} />,
  },
  svg: {
    type: "svg",
    name: "SVG",
    category: "custom",
    icon: "✦",
    defaultProps: {
      svg: '<svg viewBox="0 0 120 60" width="180" height="90"><rect x="4" y="4" width="112" height="52" rx="10" fill="none" stroke="currentColor" stroke-width="3"/><path d="M24 40 L44 22 L60 34 L78 18 L96 40" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/><circle cx="38" cy="16" r="5" fill="currentColor"/></svg>',
      height: 0,
    },
    fields: [
      {
        key: "svg",
        label: "SVG markup",
        type: "textarea",
        help: "Scripts, external references and event handlers are removed.",
      },
      { key: "height", label: "Min height (px)", type: "number" },
    ],
    render: (props) => <SvgWidget props={props} />,
  },
  reviews: {
    type: "reviews",
    name: "Reviews",
    category: "custom",
    icon: "★",
    defaultProps: {
      title: "What customers say",
      items: [
        "Fantastic service — fast, friendly and professional. | Priya S. | Google | 5",
        "They delivered exactly what we needed, on time. | Rahul M. | Trustpilot | 4",
        "Best decision we made this year. Highly recommend! | Anita K. | Facebook | 5",
      ],
    },
    fields: [
      { key: "title", label: "Title", type: "text" },
      { key: "items", label: "Reviews (Review | Name | Source | Rating)", type: "list" },
    ],
    render: (props) => <ReviewsWidget props={props} />,
  },
  numberCounter: {
    type: "numberCounter",
    name: "Number Counter",
    category: "custom",
    icon: "{+}",
    isNew: true,
    defaultProps: { value: 12500, prefix: "", suffix: "+", label: "Businesses grown", duration: 1500 },
    fields: [
      { key: "value", label: "Target value", type: "number" },
      { key: "prefix", label: "Prefix", type: "text", help: 'e.g. "₹", "$".' },
      { key: "suffix", label: "Suffix", type: "text", help: 'e.g. "+", "%", "k".' },
      { key: "label", label: "Label", type: "text" },
      { key: "duration", label: "Animation (ms)", type: "number" },
    ],
    render: (props) => <NumberCounterWidget props={props} />,
  },
  qrCode: {
    type: "qrCode",
    name: "QR Code",
    category: "custom",
    icon: "▩",
    isNew: true,
    defaultProps: { content: "https://example.com", size: 180, fgColor: "#111111", bgColor: "#FFFFFF", caption: "Scan to visit" },
    fields: [
      { key: "content", label: "Content (URL or text)", type: "text" },
      { key: "caption", label: "Caption", type: "text" },
      { key: "size", label: "Size (px)", type: "number" },
      { key: "fgColor", label: "Code color", type: "color" },
      { key: "bgColor", label: "Background color", type: "color" },
    ],
    render: (props) => <QrCodeWidget props={props} />,
  },
  pricingTable: {
    type: "pricingTable",
    name: "Pricing Table",
    category: "custom",
    icon: "🪙",
    isNew: true,
    defaultProps: {
      title: "Simple, transparent pricing",
      buttonText: "Choose plan",
      items: [
        "Starter | ₹4,999/mo | 1 funnel, Email support, Basic analytics",
        "Growth | ₹12,999/mo | 5 funnels, Priority support, Automation | popular",
        "Scale | ₹24,999/mo | Unlimited funnels, Dedicated manager, API access",
      ],
    },
    fields: [
      { key: "title", label: "Title", type: "text" },
      { key: "items", label: "Plans (Plan | Price | Features | popular)", type: "list" },
      { key: "buttonText", label: "Button text", type: "text" },
    ],
    render: (props) => <PricingTableWidget props={props} />,
  },
  countdown: {
    type: "countdown",
    name: "Countdown",
    category: "conversion",
    icon: "⏳",
    defaultProps: {
      title: "Offer ends soon — don't miss out",
      targetDate: "",
      expiredMessage: "This offer has expired",
    },
    fields: [
      { key: "title", label: "Title", type: "text" },
      {
        key: "targetDate",
        label: "Target date & time",
        type: "text",
        help: "Real date required (plan §5.9) — e.g. 2026-12-31T20:00.",
      },
      { key: "expiredMessage", label: "Expired message", type: "text" },
      {
        key: "variant",
        label: "Timer style",
        type: "select",
        options: [
          { value: "boxes", label: "Boxes" },
          { value: "solid", label: "Solid" },
          { value: "outline", label: "Outline" },
          { value: "minimal", label: "Minimal" },
        ],
      },
    ],
    render: (props) => <TimerWidget props={props} kind="countdown" />,
  },
  minuteTimer: {
    type: "minuteTimer",
    name: "Minute Timer",
    category: "conversion",
    icon: "⏱",
    defaultProps: { title: "This deal disappears in", minutes: 5, expiredMessage: "Time's up — this deal is gone" },
    fields: [
      { key: "title", label: "Title", type: "text" },
      { key: "minutes", label: "Minutes", type: "number", help: "Counts down from N minutes per visit." },
      { key: "expiredMessage", label: "Expired message", type: "text" },
      {
        key: "variant",
        label: "Timer style",
        type: "select",
        options: [
          { value: "boxes", label: "Boxes" },
          { value: "solid", label: "Solid" },
          { value: "outline", label: "Outline" },
          { value: "minimal", label: "Minimal" },
        ],
      },
    ],
    render: (props) => <TimerWidget props={props} kind="minute" />,
  },
  dayTimer: {
    type: "dayTimer",
    name: "Day Timer",
    category: "conversion",
    icon: "🕐",
    defaultProps: { title: "Launch pricing ends in", days: 2, expiredMessage: "Launch pricing has ended" },
    fields: [
      { key: "title", label: "Title", type: "text" },
      { key: "days", label: "Days", type: "number", help: "Counts down from N days per visit." },
      { key: "expiredMessage", label: "Expired message", type: "text" },
      {
        key: "variant",
        label: "Timer style",
        type: "select",
        options: [
          { value: "boxes", label: "Boxes" },
          { value: "solid", label: "Solid" },
          { value: "outline", label: "Outline" },
          { value: "minimal", label: "Minimal" },
        ],
      },
    ],
    render: (props) => <TimerWidget props={props} kind="day" />,
  },
  navMenu: {
    type: "navMenu",
    name: "Navigation Menu",
    category: "layout",
    icon: "☰",
    isNew: true,
    defaultProps: {
      items: ["Home | /", "About | #about", "Services | #services", "Contact | #contact"],
      align: "center",
    },
    fields: [
      { key: "items", label: "Menu items (Label | Link)", type: "list" },
      {
        key: "align",
        label: "Alignment",
        type: "select",
        options: [
          { value: "left", label: "Left" },
          { value: "center", label: "Center" },
          { value: "right", label: "Right" },
        ],
      },
    ],
    render: (props, ctx) => <NavMenuWidget props={props} ctx={ctx} />,
  },
  progressBar: {
    type: "progressBar",
    name: "Progress Bar",
    category: "conversion",
    icon: "▰",
    defaultProps: { label: "Goal progress", value: 72, showPercent: true, height: 12, variant: "pill" },
    fields: [
      { key: "label", label: "Label", type: "text" },
      { key: "value", label: "Value (%)", type: "number" },
      { key: "height", label: "Bar height (px)", type: "number" },
      { key: "showPercent", label: "Show percentage", type: "toggle" },
      {
        key: "variant",
        label: "Bar style",
        type: "select",
        options: [
          { value: "pill", label: "Pill" },
          { value: "square", label: "Square" },
          { value: "gradient", label: "Gradient" },
          { value: "outline", label: "Outline" },
          { value: "striped", label: "Striped" },
          { value: "underline", label: "Underline" },
        ],
      },
    ],
    render: (props) => <ProgressBarWidget props={props} />,
  },
  imageFeature: {
    type: "imageFeature",
    name: "Image Feature",
    category: "media",
    icon: "🏞",
    defaultProps: {
      url: "",
      alt: "Feature image",
      title: "Everything you need in one place",
      description: "Pair a strong visual with a short explanation of the feature, product or service you want to highlight.",
      imagePosition: "left",
    },
    fields: [
      { key: "url", label: "Image URL", type: "text", help: "Use the Upload button to self-host an image file on this server." },
      { key: "alt", label: "Alt text", type: "text" },
      { key: "title", label: "Title", type: "text" },
      { key: "description", label: "Description", type: "textarea" },
      {
        key: "imagePosition",
        label: "Image position",
        type: "select",
        options: [
          { value: "left", label: "Left" },
          { value: "right", label: "Right" },
          { value: "top", label: "Top" },
        ],
      },
    ],
    render: (props, ctx) => <ImageFeatureWidget props={props} ctx={ctx} />,
  },
  socialIcons: {
    type: "socialIcons",
    name: "Social Icons",
    category: "blog",
    icon: "🌐",
    defaultProps: {
      items: [
        "instagram | https://instagram.com/yourbrand",
        "facebook | https://facebook.com/yourbrand",
        "x | https://x.com/yourbrand",
        "youtube | https://youtube.com/@yourbrand",
      ],
      align: "center",
      size: 40,
      variant: "circle",
    },
    fields: [
      {
        key: "items",
        label: "Profiles (Platform | Link)",
        type: "list",
        help: "facebook · instagram · x · linkedin · youtube · tiktok · whatsapp · telegram · email",
      },
      {
        key: "variant",
        label: "Icon style",
        type: "select",
        options: [
          { value: "circle", label: "Circle" },
          { value: "square", label: "Square" },
          { value: "brand", label: "Brand" },
          { value: "dark", label: "Dark" },
          { value: "rounded-dark", label: "Rounded dark" },
        ],
      },
      {
        key: "align",
        label: "Alignment",
        type: "select",
        options: [
          { value: "left", label: "Left" },
          { value: "center", label: "Center" },
          { value: "right", label: "Right" },
        ],
      },
      { key: "size", label: "Icon size (px)", type: "number" },
    ],
    render: (props, ctx) => <SocialIconsWidget props={props} ctx={ctx} />,
  },
  instagramFeed: {
    type: "instagramFeed",
    name: "Instagram Feed",
    category: "blog",
    icon: "◎",
    isNew: true,
    defaultProps: {
      username: "yourbrand",
      brandName: "Your brand",
      showHeader: true,
      showStats: true,
      postsCount: "740",
      followersCount: "3.3M",
      followingCount: "1.5K",
      followText: "+ Follow",
      columns: 3,
      items: ["| https://www.instagram.com/yourbrand/ | New drop is live!", "| https://www.instagram.com/yourbrand/ | Behind the scenes", "| https://www.instagram.com/yourbrand/ | Customer love"],
    },
    fields: [
      { key: "brandName", label: "Brand name", type: "text" },
      { key: "username", label: "Instagram handle", type: "text", help: "Without the @." },
      { key: "showHeader", label: "Show header", type: "toggle" },
      { key: "showStats", label: "Show stats", type: "toggle", help: "Posts / Followers / Following counts." },
      { key: "postsCount", label: "Posts", type: "text" },
      { key: "followersCount", label: "Followers", type: "text" },
      { key: "followingCount", label: "Following", type: "text" },
      { key: "followText", label: "Follow button text", type: "text" },
      { key: "items", label: "Posts (Image URL | Link | Caption)", type: "list", help: "Paste an instagram.com/p/… or /reel/… URL as the source to embed the real post." },
      {
        key: "columns",
        label: "Columns",
        type: "select",
        options: [
          { value: "2", label: "2 per row" },
          { value: "3", label: "3 per row" },
          { value: "4", label: "4 per row" },
        ],
      },
      { key: "showHeader", label: "Show header", type: "toggle" },
    ],
    render: (props, ctx) => <InstagramFeedWidget props={props} ctx={ctx} />,
  },
  orderConfirmation: {
    type: "orderConfirmation",
    name: "Order Confirmation",
    category: "store",
    icon: "🧾",
    defaultProps: {
      title: "Order confirmed! 🎉",
      orderNumber: "#2026-1042",
      items: ["Starter Kit | 2 | ₹4,999", "Setup call | 1 | Free"],
      total: "₹4,999",
      message: "We've emailed your receipt — your items are on the way.",
    },
    fields: [
      { key: "title", label: "Title", type: "text" },
      { key: "orderNumber", label: "Order number", type: "text" },
      { key: "items", label: "Items (Product | Qty | Price)", type: "list" },
      { key: "total", label: "Total", type: "text" },
      { key: "message", label: "Message", type: "textarea" },
    ],
    render: (props) => <OrderConfirmationWidget props={props} />,
  },
  orderForm: {
    type: "orderForm",
    name: "Order Form",
    category: "store",
    icon: "📋",
    defaultProps: {
      title: "Complete your order",
      buttonText: "Place order",
      showPhone: true,
      showAddress: true,
      showNotes: true,
      consentEnabled: true,
      consentText: "I agree to be contacted about this order by phone, SMS and email.",
      successMessage: "Thanks! Your order has been received.",
    },
    fields: [
      { key: "title", label: "Title", type: "text" },
      { key: "buttonText", label: "Button text", type: "text" },
      { key: "showPhone", label: "Ask phone", type: "toggle" },
      { key: "showAddress", label: "Ask delivery address", type: "toggle" },
      { key: "showNotes", label: "Ask order notes", type: "toggle" },
      { key: "consentEnabled", label: "Consent checkbox", type: "toggle" },
      { key: "consentText", label: "Consent text", type: "textarea" },
      { key: "successMessage", label: "Success message", type: "text" },
    ],
    render: (props, ctx) => <OrderFormWidget props={props} ctx={ctx} />,
  },
  cart: {
    type: "cart",
    name: "Cart",
    category: "store",
    icon: "🛒",
    defaultProps: {
      title: "Your cart",
      items: ["Starter Kit | 2 | ₹4,999", "Onboarding call | 1 | Free"],
      total: "₹9,998",
      buttonText: "Checkout",
      payLink: "",
    },
    fields: [
      { key: "title", label: "Title", type: "text" },
      { key: "items", label: "Items (Product | Qty | Price)", type: "list" },
      { key: "total", label: "Total", type: "text" },
      { key: "buttonText", label: "Button text", type: "text" },
      { key: "payLink", label: "Payment link (from Settings → Payments)", type: "text" },
    ],
    render: (props) => <CartWidget props={props} />,
  },
  searchBar: {
    type: "searchBar",
    name: "Searchbar",
    category: "store",
    icon: "🔍",
    defaultProps: { placeholder: "Search products…", buttonText: "Search", searchUrl: "" },
    fields: [
      { key: "placeholder", label: "Placeholder", type: "text" },
      { key: "buttonText", label: "Button text", type: "text" },
      {
        key: "searchUrl",
        label: "Results URL",
        type: "text",
        help: 'Where searches go — use {q} for the query, e.g. /search?q={q}.',
      },
    ],
    render: (props, ctx) => <SearchBarWidget props={props} ctx={ctx} />,
  },
  collectionList: {
    type: "collectionList",
    name: "Collection List",
    category: "store",
    icon: "🗂",
    defaultProps: {
      title: "Shop by collection",
      columns: 3,
      items: [
        "| New arrivals | https://example.com/new | 24 items",
        "| Best sellers | https://example.com/best | 12 items",
        "| Sale | https://example.com/sale | 8 items",
      ],
    },
    fields: [
      { key: "title", label: "Title", type: "text" },
      { key: "items", label: "Collections (Image URL | Name | Link | Count)", type: "list" },
      {
        key: "columns",
        label: "Columns",
        type: "select",
        options: [
          { value: "2", label: "2 per row" },
          { value: "3", label: "3 per row" },
          { value: "4", label: "4 per row" },
        ],
      },
    ],
    render: (props, ctx) => <CollectionListWidget props={props} ctx={ctx} />,
  },
  featuredProducts: {
    type: "featuredProducts",
    name: "Featured Products",
    category: "store",
    icon: "✦",
    defaultProps: {
      title: "Featured products",
      columns: 3,
      perPage: 3,
      items: [
        `${placeholderImage("Starter Kit")} | Starter Kit | ₹4,999 | https://example.com/starter | New, 7 day free trial | ₹6,499 | 23% off`,
        `${placeholderImage("Growth Bundle")} | Growth Bundle | ₹12,999 | https://example.com/growth | Best seller, Subscription | ₹17,999 | 28% off`,
        `${placeholderImage("Automation Pack")} | Automation Pack | ₹7,499 | https://example.com/pack | Sale | ₹9,999 | 25% off`,
      ],
    },
    fields: [
      { key: "title", label: "Title", type: "text" },
      {
        key: "items",
        label: "Products (Image URL | Name | Price | Link | Badges | Old price | Discount)",
        type: "list",
        help: "Separate badges with commas — e.g. Subscription, 7 day free trial.",
      },
      {
        key: "columns",
        label: "Columns",
        type: "select",
        options: [
          { value: "2", label: "2 per row" },
          { value: "3", label: "3 per row" },
          { value: "4", label: "4 per row" },
        ],
      },
      {
        key: "perPage",
        label: "Products per page",
        type: "number",
        help: "Shows Previous / Next with a Page X / Y counter when there are more.",
      },
    ],
    render: (props, ctx) => <FeaturedProductsWidget props={props} ctx={ctx} />,
  },
  upsell: {
    type: "upsell",
    name: "Upsell",
    category: "store",
    icon: "📈",
    defaultProps: {
      title: "One-time offer",
      productName: "Add the Automation Pack",
      originalPrice: "₹7,499",
      price: "₹3,999",
      description: "Add it to your order today and save 47% — this price is only shown once.",
      buttonText: "Yes, upgrade my order",
      urgencyText: "Offer reserved for the next 15 minutes",
      link: "",
    },
    fields: [
      { key: "title", label: "Eyebrow", type: "text" },
      { key: "productName", label: "Product name", type: "text" },
      { key: "originalPrice", label: "Original price", type: "text" },
      { key: "price", label: "Offer price", type: "text" },
      { key: "description", label: "Description", type: "textarea" },
      { key: "buttonText", label: "Button text", type: "text" },
      { key: "urgencyText", label: "Urgency line", type: "text" },
      { key: "link", label: "Button link (URL)", type: "text" },
    ],
    render: (props, ctx) => <UpsellWidget props={props} ctx={ctx} />,
  },
  featuredProduct: {
    type: "featuredProduct",
    name: "Featured Product",
    category: "store",
    icon: "📦",
    defaultProps: {
      image: "",
      badge: "Best seller",
      name: "Growth Bundle",
      price: "₹12,999",
      description: "Everything in Starter plus automation, reporting and priority support — our most complete package.",
      buttonText: "Buy now",
      link: "",
    },
    fields: [
      { key: "image", label: "Image URL", type: "text" },
      { key: "badge", label: "Badge", type: "text" },
      { key: "name", label: "Product name", type: "text" },
      { key: "price", label: "Price", type: "text" },
      { key: "description", label: "Description", type: "textarea" },
      { key: "buttonText", label: "Button text", type: "text" },
      { key: "link", label: "Button link (URL)", type: "text" },
    ],
    render: (props, ctx) => <FeaturedProductWidget props={props} ctx={ctx} />,
  },
  digitalProduct: {
    type: "digitalProduct",
    name: "Digital Product",
    category: "store",
    icon: "📘",
    isNew: true,
    defaultProps: { productId: "", buttonText: "Buy now", showCover: true, showDescription: true },
    fields: [
      { key: "productId", label: "Product", type: "digitalProduct", help: "One of your products from Digital Products." },
      { key: "buttonText", label: "Button text", type: "text" },
      { key: "showCover", label: "Show cover image", type: "toggle" },
      { key: "showDescription", label: "Show description", type: "toggle" },
    ],
    render: (props, ctx) => <DigitalProductWidget props={props} ctx={ctx} />,
  },
  buyButton: {
    type: "buyButton",
    name: "Buy Button",
    category: "store",
    icon: "🛒",
    isNew: true,
    defaultProps: { productId: "", label: "Buy now", showPrice: true },
    fields: [
      { key: "productId", label: "Product", type: "digitalProduct", help: "One of your products from Digital Products." },
      { key: "label", label: "Button text", type: "text" },
      { key: "showPrice", label: "Show the price on the button", type: "toggle" },
    ],
    render: (props, ctx) => <BuyButtonWidget props={props} ctx={ctx} />,
  },
  divider: {
    type: "divider",
    name: "Divider",
    category: "layout",
    icon: "—",
    defaultProps: {},
    fields: [],
    render: () => <hr style={{ width: "100%", border: "none", borderTop: "1px solid var(--border-color, var(--muted))", opacity: 0.35, margin: 0 }} />,
  },
  spacer: {
    type: "spacer",
    name: "Spacer",
    category: "layout",
    icon: "↕",
    defaultProps: { height: "32" },
    fields: [{ key: "height", label: "Height (px)", type: "number" }],
    render: (props) => <div aria-hidden="true" style={{ width: "100%", height: `${Number(props.height ?? 32)}px` }} />,
  },
  form: {
    type: "form",
    name: "Form",
    category: "forms",
    icon: "▤",
    defaultProps: {
      title: "Get Instant Free Access",
      buttonText: "Continue →",
      showEmail: true,
      showPhone: true,
      consentEnabled: true,
      consentText:
        "I agree to be contacted about this enquiry by phone, SMS and email. I can reply STOP at any time to opt out.",
      successMessage: "You're all set! Check your inbox.",
      afterSubmit: "message",
      pageId: "",
      url: "",
    },
    fields: [
      { key: "title", label: "Card title", type: "text" },
      { key: "buttonText", label: "Button text", type: "text" },
      { key: "showEmail", label: "Ask email", type: "toggle" },
      { key: "showPhone", label: "Ask phone", type: "toggle" },
      { key: "consentEnabled", label: "Consent checkbox", type: "toggle", help: "Required when outbound automation is used (plan §5.8)." },
      { key: "consentText", label: "Consent text", type: "textarea" },
      { key: "successMessage", label: "Success message", type: "text" },
      {
        key: "afterSubmit",
        label: "After submit",
        type: "select",
        options: [
          { value: "message", label: "Show message" },
          { value: "page", label: "Go to page" },
          { value: "next", label: "Next step in funnel" },
          { value: "url", label: "Redirect URL" },
        ],
      },
      { key: "pageId", label: "Target page id", type: "text" },
      { key: "url", label: "Redirect URL", type: "text" },
    ],
    render: (props, ctx) => <FormWidget props={props} ctx={ctx} />,
  },
  photoGallery: {
    type: "photoGallery",
    name: "Photo Gallery",
    category: "conversion",
    icon: "▦",
    defaultProps: {
      items: ["| Team workshop", "| Client day", "| Product launch", "| Office tour"],
      columns: 3,
      showCaptions: true,
    },
    fields: [
      { key: "items", label: "Photos (image URL | caption)", type: "list" },
      {
        key: "columns",
        label: "Columns",
        type: "select",
        options: [
          { value: "2", label: "2 per row" },
          { value: "3", label: "3 per row" },
          { value: "4", label: "4 per row" },
        ],
      },
      { key: "showCaptions", label: "Show captions", type: "toggle" },
    ],
    render: (props) => <PhotoGalleryWidget props={props} />,
  },
  logoShowcase: {
    type: "logoShowcase",
    name: "Logo Showcase",
    category: "conversion",
    icon: "◫",
    isNew: true,
    defaultProps: {
      title: "Trusted by teams like yours",
      items: ["| Acme Corp", "| Globex", "| Initech", "| Umbrella", "| Stark Industries"],
      grayscale: true,
    },
    fields: [
      { key: "title", label: "Heading", type: "text" },
      { key: "items", label: "Logos (logo URL | name)", type: "list" },
      { key: "grayscale", label: "Grayscale style", type: "toggle" },
    ],
    render: (props) => <LogoShowcaseWidget props={props} />,
  },
  testimonials: {
    type: "testimonials",
    name: "Testimonials",
    category: "conversion",
    icon: "❝",
    isNew: true,
    defaultProps: {
      showStars: true,
      items: [
        "The training helped me understand exactly what to sell and how to present it. | Rahul | Digital Agency Owner | 5",
        "I can finally offer my clients a complete marketing solution under my own brand. | Amit | Agency Founder | 5",
        "The biggest change was confidence — I now approach local businesses professionally. | Priya | Marketing Consultant | 5",
      ],
    },
    fields: [
      { key: "items", label: "Quotes (Quote | Name | Role | Rating)", type: "list" },
      { key: "showStars", label: "Show star rating", type: "toggle" },
    ],
    render: (props) => <TestimonialsWidget props={props} />,
  },
  faq: {
    type: "faq",
    name: "FAQ / Accordion",
    category: "conversion",
    icon: "?",
    defaultProps: {
      items: [
        "Do I need any technical skills? | No — everything is point and click.",
        "Is this really free? | Yes, 100% free with no credit card required.",
      ],
    },
    fields: [{ key: "items", label: "Questions (Question | Answer)", type: "list" }],
    render: (props) => {
      // list editor stores strings as "Question | Answer"
      const raw = Array.isArray(props.items) ? props.items : [];
      const items = raw.map((item) => {
        const [q, ...rest] = String(item).split("|");
        return { q: q.trim(), a: rest.join("|").trim() };
      });
      return <FaqWidget items={items} />;
    },
  },
};

export const WIDGET_LIST: WidgetDef[] = Object.values(WIDGETS);

export function widgetOf(type: string): WidgetDef | undefined {
  return WIDGETS[type as ElementTypeName];
}

/** Quick Add categories (plan §5.3 / acceptance §15.2). */
export const QUICK_ADD_GROUPS: Array<{ label: string; types: ElementTypeName[] }> = [
  { label: "Text", types: ["headline", "subheadline", "paragraph", "bulletList", "richText"] },
  { label: "Buttons & links", types: ["button"] },
  { label: "Media", types: ["imageSlider", "video", "image"] },
  { label: "Forms & surveys", types: ["form"] },
  { label: "Blog & social", types: ["blogPosts", "categoryNav", "socialShare", "subscribe"] },
  { label: "Social", types: ["socialIcons"] },
  { label: "Social Widgets", types: ["instagramFeed"] },
  { label: "Order Elements", types: ["orderConfirmation", "orderForm"] },
  { label: "Digital Products", types: ["digitalProduct", "buyButton"] },
  { label: "Store", types: ["cart", "searchBar", "collectionList", "featuredProducts", "upsell", "featuredProduct"] },
  { label: "Custom", types: ["code", "survey", "quiz", "calendar", "services", "rentals", "map", "svg", "reviews", "numberCounter", "qrCode", "pricingTable"] },
  { label: "Countdown", types: ["countdown", "minuteTimer", "dayTimer"] },
  { label: "Blocks", types: ["navMenu", "divider", "progressBar", "imageFeature"] },
  { label: "Conversion", types: ["faq", "photoGallery", "logoShowcase", "testimonials", "spacer"] },
];
