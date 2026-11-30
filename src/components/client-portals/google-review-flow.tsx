"use client";

// Two-step Google review flow ("Rate your experience" → "One last step").
// Used by the public customer page (/shop/:slug/review) and, in preview mode,
// by the owner dashboard's Review tab.
//
// Google has no API for writing reviews, so the flow:
//   1. collects the star rating + review text here,
//   2. copies the text to the clipboard,
//   3. opens Google's own review dialog for the store's connected Business
//      Profile, where the customer pastes and posts it.
// Every rating goes to Google — routing only happy customers there ("review
// gating") breaks Google's review policy, so the flow never filters.

import { useEffect, useId, useRef, useState } from "react";

const C = {
  panel: "#1A2130",
  panelBorder: "rgba(255,255,255,0.08)",
  field: "#242C3D",
  fieldBorder: "rgba(255,255,255,0.12)",
  text: "#F1F5F9",
  sub: "#94A3B8",
  muted: "#64748B",
  star: "#FBBF24",
  starEmpty: "#475569",
  google: "#4285F4",
  continue: "#3B6FD8",
};

const RATING_LABELS = ["Tap to rate", "Poor", "Fair", "Good", "Very good", "Excellent!"];

export function GoogleGIcon({ size = 20 }: { size?: number }) {
  return (
    <span
      aria-hidden
      style={{
        width: size,
        height: size,
        borderRadius: "50%",
        background: "#FFFFFF",
        display: "inline-grid",
        placeItems: "center",
        flexShrink: 0,
      }}
    >
      <svg width={size * 0.62} height={size * 0.62} viewBox="0 0 48 48">
        <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
        <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
        <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
        <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
      </svg>
    </span>
  );
}

export function GoogleWordmark({ size = 26 }: { size?: number }) {
  const letters: [string, string][] = [
    ["G", "#4285F4"],
    ["o", "#EA4335"],
    ["o", "#FBBC05"],
    ["g", "#4285F4"],
    ["l", "#34A853"],
    ["e", "#EA4335"],
  ];
  return (
    <span
      aria-label="Google"
      style={{ fontSize: size, fontWeight: 700, letterSpacing: "-0.02em", fontFamily: "'Product Sans', Arial, sans-serif" }}
    >
      {letters.map(([l, c], i) => (
        <span key={i} style={{ color: c }}>
          {l}
        </span>
      ))}
    </span>
  );
}

function Star({ filled, size }: { filled: boolean; size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden>
      <path
        d="M12 2.5l2.94 5.96 6.56.95-4.75 4.63 1.12 6.54L12 17.5l-5.87 3.08 1.12-6.54L2.5 9.41l6.56-.95L12 2.5z"
        fill={filled ? C.star : "none"}
        stroke={filled ? C.star : C.starEmpty}
        strokeWidth={1.6}
        strokeLinejoin="round"
      />
    </svg>
  );
}

async function copyText(text: string): Promise<boolean> {
  if (!text) return false;
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Older mobile browsers / insecure contexts — fall back to execCommand.
    try {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand("copy");
      document.body.removeChild(ta);
      return ok;
    } catch {
      return false;
    }
  }
}

export interface GoogleReviewFlowProps {
  businessName: string;
  /** Google's write-review URL for the connected listing; null = not connected. */
  reviewUrl: string | null;
  /** Owner preview: nothing is opened or posted, a banner says so. */
  preview?: boolean;
  /** When no listing is linked, "Post on Google" asks the owner to connect one instead of failing. */
  onConnectRequest?: () => void;
  onClose?: () => void;
}

export function GoogleReviewFlow({ businessName, reviewUrl, preview = false, onConnectRequest, onClose }: GoogleReviewFlowProps) {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [rating, setRating] = useState(0);
  const [hover, setHover] = useState(0);
  const [name, setName] = useState("");
  const [review, setReview] = useState("");
  const [copied, setCopied] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const nameId = useId();
  const reviewId = useId();
  const bodyRef = useRef<HTMLDivElement>(null);

  const store = businessName.trim() || "our store";
  const shown = hover || rating;
  const text = review.trim();

  useEffect(() => {
    bodyRef.current?.scrollTo({ top: 0 });
  }, [step]);

  async function onContinue() {
    if (!rating) return;
    setCopied(await copyText(text));
    setNote(null);
    setStep(2);
  }

  async function onPost() {
    if (!reviewUrl && onConnectRequest) {
      // Keep the review copied, then let the owner link the store's Google listing.
      if (text) setCopied(await copyText(text));
      onConnectRequest();
      return;
    }
    if (preview) {
      setNote(
        reviewUrl
          ? `Preview only — customers are taken to Google's review dialog for ${store} here.`
          : "Preview only — connect your Google Business Profile so customers land on your listing."
      );
      return;
    }
    if (!reviewUrl) return;
    // Copy again: the clipboard may have been overwritten since step 1.
    if (text) setCopied(await copyText(text));
    window.open(reviewUrl, "_blank", "noopener");
    setStep(3);
  }

  function reset() {
    setStep(1);
    setRating(0);
    setReview("");
    setName("");
    setCopied(false);
    setNote(null);
  }

  const title = step === 1 ? "Rate your experience" : step === 2 ? "One last step" : "Thank you!";

  return (
    <div
      className="grf"
      role="dialog"
      aria-label={title}
      style={{
        width: "100%",
        maxWidth: 400,
        background: C.panel,
        color: C.text,
        borderRadius: 22,
        border: `1px solid ${C.panelBorder}`,
        boxShadow: "0 24px 60px rgba(2,6,23,0.45)",
        overflow: "hidden",
        display: "flex",
        flexDirection: "column",
        fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif',
      }}
    >
      <style>{`
        .grf input::placeholder, .grf textarea::placeholder { color: ${C.muted}; }
        .grf input:focus, .grf textarea:focus { outline: none; border-color: ${C.google} !important; box-shadow: 0 0 0 3px rgba(66,133,244,0.25); }
        .grf .grf-star { transition: transform .12s ease; }
        .grf .grf-star:hover { transform: scale(1.12); }
        .grf button:focus-visible { outline: 2px solid ${C.google}; outline-offset: 2px; }
        .grf .grf-pop { animation: grfPop .28s ease; }
        @keyframes grfPop { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: none; } }
      `}</style>

      {/* Header */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 10,
          padding: "1rem 1.1rem",
          borderBottom: `1px solid ${C.panelBorder}`,
        }}
      >
        <GoogleGIcon size={22} />
        <div style={{ fontSize: "1.05rem", fontWeight: 800, flex: 1, letterSpacing: "-0.01em" }}>{title}</div>
        {onClose ? (
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            style={{
              width: 32,
              height: 32,
              borderRadius: "50%",
              border: "none",
              background: "rgba(255,255,255,0.08)",
              color: C.text,
              fontSize: "1rem",
              cursor: "pointer",
              display: "grid",
              placeItems: "center",
            }}
          >
            ✕
          </button>
        ) : null}
      </div>

      <div ref={bodyRef} className="grf-pop" key={step} style={{ padding: "1.1rem 1.25rem 1.3rem" }}>
        {preview ? (
          <div
            style={{
              border: "1px dashed rgba(148,163,184,0.45)",
              background: "rgba(59,111,216,0.12)",
              borderRadius: 10,
              padding: "0.45rem 0.7rem",
              fontSize: "0.72rem",
              fontWeight: 700,
              color: "#CBD5E1",
              marginBottom: "1rem",
            }}
          >
            Preview mode — reviews are not sent from here.
          </div>
        ) : null}

        {step === 1 ? (
          <>
            <div role="radiogroup" aria-label="Star rating" style={{ display: "flex", justifyContent: "center", gap: 6 }}>
              {[1, 2, 3, 4, 5].map((n) => (
                <button
                  key={n}
                  type="button"
                  role="radio"
                  aria-checked={rating === n}
                  aria-label={`${n} star${n > 1 ? "s" : ""}`}
                  className="grf-star"
                  onClick={() => setRating(n)}
                  onMouseEnter={() => setHover(n)}
                  onMouseLeave={() => setHover(0)}
                  style={{ background: "none", border: "none", padding: 2, cursor: "pointer", lineHeight: 0 }}
                >
                  <Star filled={n <= shown} size={34} />
                </button>
              ))}
            </div>
            <div
              style={{
                textAlign: "center",
                fontSize: "0.75rem",
                fontWeight: 600,
                color: shown ? C.star : C.sub,
                marginTop: 6,
                minHeight: "1.1em",
              }}
            >
              {RATING_LABELS[shown]}
            </div>

            <label htmlFor={nameId} style={{ display: "block", fontSize: "0.75rem", fontWeight: 700, color: "#CBD5E1", marginTop: "1.2rem" }}>
              Your name
            </label>
            <input
              id={nameId}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="John Smith"
              autoComplete="name"
              maxLength={80}
              style={{
                width: "100%",
                boxSizing: "border-box",
                marginTop: 6,
                padding: "0.7rem 0.85rem",
                background: C.field,
                border: `1px solid ${C.fieldBorder}`,
                borderRadius: 12,
                color: C.text,
                fontSize: "0.88rem",
              }}
            />

            <label htmlFor={reviewId} style={{ display: "block", fontSize: "0.75rem", fontWeight: 700, color: "#CBD5E1", marginTop: "1rem" }}>
              Your review
            </label>
            <textarea
              id={reviewId}
              value={review}
              onChange={(e) => setReview(e.target.value)}
              placeholder={`Share what you loved about ${store}...`}
              rows={4}
              maxLength={4000}
              style={{
                width: "100%",
                boxSizing: "border-box",
                marginTop: 6,
                padding: "0.7rem 0.85rem",
                background: C.field,
                border: `1px solid ${C.fieldBorder}`,
                borderRadius: 12,
                color: C.text,
                fontSize: "0.88rem",
                resize: "vertical",
                fontFamily: "inherit",
                lineHeight: 1.45,
              }}
            />
            <div style={{ fontSize: "0.7rem", color: C.muted, marginTop: 6, lineHeight: 1.5 }}>
              Write once — your review posts straight to <GoogleWordmark size={12} /> in one tap.
            </div>

            <button
              type="button"
              onClick={onContinue}
              disabled={!rating}
              style={{
                width: "100%",
                marginTop: "1.1rem",
                padding: "0.8rem",
                borderRadius: 999,
                border: "none",
                background: C.continue,
                color: "#FFFFFF",
                fontWeight: 800,
                fontSize: "0.9rem",
                cursor: rating ? "pointer" : "not-allowed",
                opacity: rating ? 1 : 0.45,
                transition: "opacity .15s ease",
              }}
            >
              Continue
            </button>
          </>
        ) : step === 2 ? (
          <div style={{ textAlign: "center" }}>
            <GoogleWordmark size={26} />
            <div style={{ display: "flex", justifyContent: "center", gap: 4, marginTop: 6 }} aria-label={`${rating} out of 5 stars`}>
              {[1, 2, 3, 4, 5].map((n) => (
                <Star key={n} filled={n <= rating} size={28} />
              ))}
            </div>
            <div style={{ fontSize: "0.95rem", fontWeight: 800, marginTop: "0.9rem" }}>
              {name.trim() ? `Thanks, ${name.trim().split(/\s+/)[0]}! ` : ""}Your review is ready to post on Google!
            </div>
            <div style={{ fontSize: "0.78rem", color: C.sub, marginTop: 6, lineHeight: 1.5 }}>
              {text ? (
                <>
                  {copied ? "We've copied your review." : "Copy your review below."} Just tap the button, then{" "}
                  <b style={{ color: C.text }}>paste</b> and <b style={{ color: C.text }}>post</b> on Google — it takes 2 seconds.
                </>
              ) : (
                <>
                  Tap the button, pick your stars and <b style={{ color: C.text }}>post</b> on Google — it takes 2 seconds.
                </>
              )}
            </div>

            {text ? (
              <button
                type="button"
                onClick={async () => setCopied(await copyText(text))}
                title="Copy review"
                style={{
                  width: "100%",
                  marginTop: "1rem",
                  display: "flex",
                  alignItems: "flex-start",
                  gap: 8,
                  textAlign: "left",
                  padding: "0.7rem 0.85rem",
                  background: C.field,
                  border: `1px solid ${C.fieldBorder}`,
                  borderRadius: 12,
                  color: C.text,
                  fontSize: "0.82rem",
                  cursor: "pointer",
                  fontFamily: "inherit",
                }}
              >
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke={C.sub} strokeWidth="2" aria-hidden style={{ flexShrink: 0, marginTop: 2 }}>
                  <rect x="9" y="9" width="12" height="12" rx="2" />
                  <path d="M5 15V5a2 2 0 0 1 2-2h10" />
                </svg>
                <span style={{ flex: 1, maxHeight: 80, overflow: "hidden", display: "-webkit-box", WebkitLineClamp: 3, WebkitBoxOrient: "vertical" }}>
                  {text}
                </span>
                <span style={{ fontSize: "0.68rem", fontWeight: 700, color: copied ? "#34D399" : C.sub, flexShrink: 0, marginTop: 2 }}>
                  {copied ? "Copied" : "Copy"}
                </span>
              </button>
            ) : null}

            <button
              type="button"
              onClick={onPost}
              disabled={!preview && !reviewUrl && !onConnectRequest}
              style={{
                width: "100%",
                marginTop: "1rem",
                padding: "0.8rem",
                borderRadius: 999,
                border: "none",
                background: C.google,
                color: "#FFFFFF",
                fontWeight: 800,
                fontSize: "0.9rem",
                cursor: !preview && !reviewUrl && !onConnectRequest ? "not-allowed" : "pointer",
                opacity: !preview && !reviewUrl && !onConnectRequest ? 0.5 : 1,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                gap: 8,
                boxShadow: "0 8px 20px rgba(66,133,244,0.35)",
              }}
            >
              <GoogleGIcon size={20} /> Post on Google
            </button>
            {!preview && !reviewUrl && !onConnectRequest ? (
              <div style={{ fontSize: "0.72rem", color: "#FCA5A5", marginTop: 8 }}>
                {store} hasn&apos;t linked its Google listing yet.
              </div>
            ) : null}
            {note ? (
              <div style={{ fontSize: "0.72rem", color: "#93C5FD", marginTop: 8, lineHeight: 1.45 }}>{note}</div>
            ) : null}

            <button
              type="button"
              onClick={() => (onClose ? onClose() : setStep(1))}
              style={{
                marginTop: "0.8rem",
                background: "none",
                border: "none",
                color: C.sub,
                fontWeight: 700,
                fontSize: "0.78rem",
                cursor: "pointer",
              }}
            >
              Maybe later
            </button>
          </div>
        ) : (
          <div style={{ textAlign: "center", padding: "0.5rem 0" }}>
            <div style={{ fontSize: "2.2rem" }} aria-hidden>
              🎉
            </div>
            <div style={{ fontSize: "0.95rem", fontWeight: 800, marginTop: 6 }}>Thanks for supporting {store}!</div>
            <div style={{ fontSize: "0.78rem", color: C.sub, marginTop: 6, lineHeight: 1.5 }}>
              Google opened in a new tab. {text ? "Paste your review there and tap Post." : "Pick your stars there and tap Post."}
            </div>
            <div style={{ display: "flex", gap: 8, marginTop: "1.1rem" }}>
              <button
                type="button"
                onClick={onPost}
                style={{
                  flex: 1,
                  padding: "0.7rem",
                  borderRadius: 999,
                  border: `1px solid ${C.fieldBorder}`,
                  background: "transparent",
                  color: C.text,
                  fontWeight: 700,
                  fontSize: "0.8rem",
                  cursor: "pointer",
                }}
              >
                Open Google again
              </button>
              <button
                type="button"
                onClick={onClose ?? reset}
                style={{
                  flex: 1,
                  padding: "0.7rem",
                  borderRadius: 999,
                  border: "none",
                  background: C.continue,
                  color: "#FFFFFF",
                  fontWeight: 700,
                  fontSize: "0.8rem",
                  cursor: "pointer",
                }}
              >
                Done
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
