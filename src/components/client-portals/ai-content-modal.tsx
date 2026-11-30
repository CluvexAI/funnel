"use client";

// AI Content Agent (Store Studio) — the full makeover flow. Claude writes the
// store story, tagline, highlights and product copy; gpt-image-1 paints product
// photos and hero cover art (designed in-app art when no key is set); Seedance
// films a short brand video. Everything is staged for review first — nothing
// touches the store until the owner presses "Apply to store".

import { useState } from "react";
import { toast } from "@/components/pipeline/ui";
import { aiContentAction, type AiContentCopyDraft } from "./api";

export interface AiContentProductResult {
  productId: string;
  name: string;
  description: string;
  badges: string[];
  imageUrl: string;
}

export interface AiContentResult {
  tagline: string;
  story: string;
  highlights: string[];
  coverImageUrl: string;
  videoUrl: string;
  engine: string;
  products: AiContentProductResult[];
}

type JobStatus = "pending" | "running" | "done" | "failed" | "skipped";

interface Job {
  key: string;
  label: string;
  status: JobStatus;
}

/** Per-product image generation is capped so a big catalog can't blow the budget. */
const MAX_IMAGE_TARGETS = 10;

const labelStyle: React.CSSProperties = {
  fontSize: "0.62rem",
  fontWeight: 800,
  letterSpacing: "0.08em",
  color: "#94A3B8",
  textTransform: "uppercase",
  display: "block",
  marginBottom: 4,
};

const inputStyle: React.CSSProperties = {
  width: "100%",
  padding: "0.5rem 0.75rem",
  fontSize: "0.78rem",
  background: "rgba(0,0,0,0.25)",
  border: "1px solid rgba(255,255,255,0.12)",
  borderRadius: 8,
  color: "#FFFFFF",
};

const gradientBtn: React.CSSProperties = {
  background: "linear-gradient(135deg, #EC4899, #8B5CF6)",
  color: "#FFFFFF",
  border: "none",
  borderRadius: 10,
  padding: "0.7rem 1.1rem",
  fontSize: "0.82rem",
  fontWeight: 800,
  cursor: "pointer",
};

export function AiContentAgentModal({
  slug,
  businessName,
  niche,
  city,
  products,
  accent,
  mode,
  onClose,
  onApply,
}: {
  slug: string;
  businessName: string;
  niche: string;
  city: string;
  /** The store's accent / canvas mode right now: the hero banner is generated in these colours. */
  accent?: string;
  mode?: "dark" | "light";
  products: { id: string; name: string; type?: string; imageUrl: string; description: string }[];
  onClose: () => void;
  onApply: (result: AiContentResult) => Promise<void> | void;
}) {
  const [step, setStep] = useState<"brief" | "working" | "review">("brief");
  const [prompt, setPrompt] = useState(
    `${businessName} — ${niche || "local business"}${city ? ` in ${city}` : ""}. What makes us special: friendly service, quality we're proud of, and regulars who feel like family.`,
  );
  const [wantCopy, setWantCopy] = useState(true);
  const [wantImages, setWantImages] = useState(true);
  const [wantCover, setWantCover] = useState(true);
  const [wantVideo, setWantVideo] = useState(true);

  const [jobs, setJobs] = useState<Job[]>([]);

  // Review-stage state (editable before Apply).
  const [engine, setEngine] = useState("builtin");
  const [tagline, setTagline] = useState("");
  const [story, setStory] = useState("");
  const [highlights, setHighlights] = useState<string[]>([]);
  const [highlightDraft, setHighlightDraft] = useState("");
  const [coverImageUrl, setCoverImageUrl] = useState("");
  const [videoUrl, setVideoUrl] = useState("");
  const [productRows, setProductRows] = useState<AiContentProductResult[]>([]);
  const [applying, setApplying] = useState(false);

  const targets = products.slice(0, MAX_IMAGE_TARGETS);

  function markJob(key: string, status: JobStatus) {
    setJobs((js) => js.map((j) => (j.key === key ? { ...j, status } : j)));
  }

  /** Runs every selected phase in order, keeping the job list live. */
  async function generate() {
    const planned: Job[] = [];
    if (wantCopy) planned.push({ key: "copy", label: "Story, tagline & product copy", status: "pending" });
    if (wantCover) planned.push({ key: "cover", label: "Hero cover art", status: "pending" });
    if (wantImages) {
      for (const p of targets) planned.push({ key: `img:${p.id}`, label: `Photo — ${p.name}`, status: "pending" });
    }
    if (wantVideo) planned.push({ key: "video", label: "Brand video (Seedance)", status: "pending" });
    if (planned.length === 0) {
      toast("Pick at least one thing for the agent to create.", "error");
      return;
    }
    setJobs(planned);
    setStep("working");

    // Copy first: its product descriptions feed the review rows.
    let draft: AiContentCopyDraft | null = null;
    if (wantCopy) {
      markJob("copy", "running");
      try {
        const res = (await aiContentAction(slug, { action: "copy", prompt })) as {
          ok: boolean;
          draft: AiContentCopyDraft;
        };
        draft = res.draft;
        setEngine(draft.engine);
        setTagline(draft.tagline);
        setStory(draft.story);
        setHighlights(draft.highlights);
        markJob("copy", "done");
      } catch (e) {
        markJob("copy", "failed");
        toast(e instanceof Error ? e.message : "Copy generation failed.", "error");
      }
    }

    if (wantCover) {
      markJob("cover", "running");
      try {
        const res = (await aiContentAction(slug, {
          action: "image",
          imageKind: "cover",
          itemName: businessName,
          ...(accent ? { accent } : {}),
          ...(mode ? { mode } : {}),
        })) as { ok: boolean; url: string };
        setCoverImageUrl(res.url);
        markJob("cover", "done");
      } catch {
        markJob("cover", "failed");
      }
    }

    const rows: AiContentProductResult[] = [];
    for (const p of targets) {
      const copy = draft?.productCopy?.find((c) => c.name.trim().toLowerCase() === p.name.trim().toLowerCase());
      const row: AiContentProductResult = {
        productId: p.id,
        name: p.name,
        description: copy?.description || p.description,
        badges: copy?.badges ?? [],
        imageUrl: p.imageUrl,
      };
      if (wantImages) {
        markJob(`img:${p.id}`, "running");
        try {
          const res = (await aiContentAction(slug, {
            action: "image",
            imageKind: "product",
            itemName: p.name,
            itemType: p.type,
          })) as { ok: boolean; url: string };
          row.imageUrl = res.url;
          markJob(`img:${p.id}`, "done");
        } catch {
          markJob(`img:${p.id}`, "failed");
        }
      }
      rows.push(row);
    }
    setProductRows(rows);

    if (wantVideo) {
      markJob("video", "running");
      try {
        const res = (await aiContentAction(slug, { action: "video", prompt })) as {
          ok: boolean;
          url: string | null;
        };
        if (res.url) {
          setVideoUrl(res.url);
          markJob("video", "done");
        } else {
          // Video is optional polish — no key or provider hiccup just skips it.
          markJob("video", "skipped");
        }
      } catch {
        markJob("video", "skipped");
      }
    }

    setStep("review");
    toast("Your makeover is ready — review it below.", "success");
  }

  /** Regenerate one product photo without redoing the whole run. */
  async function regenerateImage(row: AiContentProductResult) {
    try {
      const res = (await aiContentAction(slug, {
        action: "image",
        imageKind: "product",
        itemName: row.name,
      })) as { ok: boolean; url: string };
      setProductRows((rs) => rs.map((r) => (r.productId === row.productId ? { ...r, imageUrl: res.url } : r)));
    } catch {
      toast("Couldn't regenerate that photo.", "error");
    }
  }

  async function apply() {
    setApplying(true);
    try {
      await onApply({
        tagline,
        story,
        highlights,
        coverImageUrl,
        videoUrl,
        engine,
        products: productRows.map((r) => ({
          ...r,
          // Keep the owner's hand edits over the generated copy.
          description: r.description.trim(),
        })),
      });
    } finally {
      setApplying(false);
    }
  }

  return (
    <div
      style={{ position: "fixed", inset: 0, zIndex: 90, background: "rgba(0,0,0,0.8)", display: "grid", placeItems: "center", padding: "1rem" }}
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: "min(94vw, 640px)",
          maxHeight: "88vh",
          overflowY: "auto",
          background: "#161724",
          border: "1px solid rgba(255,255,255,0.1)",
          borderRadius: 16,
          padding: "1.35rem",
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12 }}>
          <div>
            <div style={{ fontSize: "1.05rem", fontWeight: 800, color: "#FFFFFF" }}>✨ AI Content Agent</div>
            <div style={{ fontSize: "0.72rem", color: "#94A3B8", marginTop: 3, lineHeight: 1.5 }}>
              Claude writes your story · gpt-image-1 paints your photos · Seedance films your brand video.
              Review everything before it goes live.
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            style={{ background: "rgba(255,255,255,0.06)", border: "none", color: "#CBD5E1", borderRadius: "50%", width: 30, height: 30, cursor: "pointer", flexShrink: 0 }}
          >
            ✕
          </button>
        </div>

        {step === "brief" && (
          <div style={{ marginTop: "1.1rem", display: "flex", flexDirection: "column", gap: "0.85rem" }}>
            <div>
              <label style={labelStyle}>WHAT MAKES YOUR BUSINESS SPECIAL?</label>
              <textarea
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                rows={3}
                style={{ ...inputStyle, resize: "vertical", lineHeight: 1.6 }}
              />
            </div>

            <div>
              <label style={labelStyle}>WHAT SHOULD THE AGENT CREATE?</label>
              <div style={{ display: "flex", flexDirection: "column", gap: "0.55rem" }}>
                <CheckRow checked={wantCopy} onChange={setWantCopy} title="Story, tagline & product copy" hint="About section, slogan, highlight chips and rewritten product descriptions" />
                <CheckRow checked={wantImages} onChange={setWantImages} title={`Product photos (${targets.length})`} hint="A generated photo for every product, capped at 10 per run" />
                <CheckRow checked={wantCover} onChange={setWantCover} title="Hero cover art" hint="The wide image your shop opens with" />
                <CheckRow checked={wantVideo} onChange={setWantVideo} title="Brand video (Seedance)" hint="Short cinematic clip — skipped automatically if video isn't configured" />
              </div>
            </div>

            <button type="button" style={gradientBtn} onClick={() => void generate()}>
              ✨ Generate my makeover
            </button>
          </div>
        )}

        {step === "working" && (
          <div style={{ marginTop: "1.1rem", display: "flex", flexDirection: "column", gap: "0.55rem" }}>
            {jobs.map((j) => (
              <div
                key={j.key}
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: 10,
                  padding: "0.6rem 0.75rem",
                  borderRadius: 10,
                  background: "rgba(255,255,255,0.03)",
                  border: "1px solid rgba(255,255,255,0.07)",
                }}
              >
                <span style={{ fontSize: "0.76rem", color: "#E2E8F0" }}>{j.label}</span>
                <span style={{ fontSize: "0.72rem", fontWeight: 700, color: statusColor(j.status) }}>
                  {statusIcon(j.status)} {statusLabel(j.status)}
                </span>
              </div>
            ))}
          </div>
        )}

        {step === "review" && (
          <div style={{ marginTop: "1.1rem", display: "flex", flexDirection: "column", gap: "0.9rem" }}>
            <div>
              <label style={labelStyle}>TAGLINE</label>
              <input value={tagline} onChange={(e) => setTagline(e.target.value)} style={inputStyle} />
            </div>

            <div>
              <label style={labelStyle}>ABOUT / STORY</label>
              <textarea value={story} onChange={(e) => setStory(e.target.value)} rows={4} style={{ ...inputStyle, resize: "vertical", lineHeight: 1.6 }} />
            </div>

            <div>
              <label style={labelStyle}>HIGHLIGHTS</label>
              <div style={{ display: "flex", gap: "0.45rem", flexWrap: "wrap" }}>
                {highlights.map((h) => (
                  <span
                    key={h}
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 6,
                      background: "rgba(236,72,153,0.12)",
                      border: "1px solid rgba(236,72,153,0.3)",
                      color: "#F9A8D4",
                      borderRadius: 999,
                      padding: "0.3rem 0.7rem",
                      fontSize: "0.68rem",
                      fontWeight: 700,
                    }}
                  >
                    ✦ {h}
                    <button
                      type="button"
                      onClick={() => setHighlights((hs) => hs.filter((x) => x !== h))}
                      style={{ background: "none", border: "none", color: "#F9A8D4", cursor: "pointer", fontSize: "0.7rem", padding: 0 }}
                    >
                      ✕
                    </button>
                  </span>
                ))}
              </div>
              <div style={{ display: "flex", gap: "0.5rem", marginTop: "0.55rem" }}>
                <input
                  value={highlightDraft}
                  onChange={(e) => setHighlightDraft(e.target.value)}
                  placeholder="Add a highlight…"
                  style={{ ...inputStyle, flex: 1 }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && highlightDraft.trim()) {
                      setHighlights((hs) => [...hs, highlightDraft.trim()]);
                      setHighlightDraft("");
                    }
                  }}
                />
                <button
                  type="button"
                  style={{ ...gradientBtn, padding: "0.5rem 0.9rem", fontSize: "0.75rem" }}
                  onClick={() => {
                    if (highlightDraft.trim()) {
                      setHighlights((hs) => [...hs, highlightDraft.trim()]);
                      setHighlightDraft("");
                    }
                  }}
                >
                  Add
                </button>
              </div>
            </div>

            {coverImageUrl ? (
              <div>
                <label style={labelStyle}>HERO COVER ART</label>
                <img src={coverImageUrl} alt="Hero cover" style={{ width: "100%", borderRadius: 12, border: "1px solid rgba(255,255,255,0.1)", display: "block" }} />
              </div>
            ) : null}

            {videoUrl ? (
              <div>
                <label style={labelStyle}>BRAND VIDEO</label>
                <video src={videoUrl} controls playsInline preload="metadata" style={{ width: "100%", borderRadius: 12, background: "#000", display: "block" }} />
              </div>
            ) : null}

            {productRows.length > 0 ? (
              <div>
                <label style={labelStyle}>PRODUCTS</label>
                <div style={{ display: "flex", flexDirection: "column", gap: "0.6rem" }}>
                  {productRows.map((row) => (
                    <div
                      key={row.productId}
                      style={{ display: "flex", gap: 10, padding: "0.6rem", borderRadius: 12, background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.07)" }}
                    >
                      <div style={{ position: "relative", flexShrink: 0 }}>
                        <img src={row.imageUrl} alt={row.name} style={{ width: 64, height: 64, objectFit: "cover", borderRadius: 10, display: "block" }} />
                        <button
                          type="button"
                          title="Regenerate photo"
                          onClick={() => void regenerateImage(row)}
                          style={{ position: "absolute", right: -6, top: -6, background: "#2563EB", color: "#fff", border: "none", borderRadius: "50%", width: 22, height: 22, cursor: "pointer", fontSize: "0.66rem" }}
                        >
                          ↻
                        </button>
                      </div>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontSize: "0.76rem", fontWeight: 800, color: "#FFFFFF" }}>{row.name}</div>
                        <input
                          value={row.description}
                          onChange={(e) =>
                            setProductRows((rs) => rs.map((r) => (r.productId === row.productId ? { ...r, description: e.target.value } : r)))
                          }
                          style={{ ...inputStyle, marginTop: 5, fontSize: "0.72rem" }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}

            <div style={{ display: "flex", gap: "0.6rem", marginTop: "0.25rem" }}>
              <button
                type="button"
                onClick={() => setStep("brief")}
                style={{ flex: 1, background: "rgba(255,255,255,0.06)", color: "#E2E8F0", border: "1px solid rgba(255,255,255,0.12)", borderRadius: 10, padding: "0.7rem 1rem", fontSize: "0.8rem", fontWeight: 700, cursor: "pointer" }}
              >
                Back
              </button>
              <button type="button" style={{ ...gradientBtn, flex: 2 }} disabled={applying} onClick={() => void apply()}>
                {applying ? "Applying…" : "✓ Apply to store"}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function CheckRow({
  checked,
  onChange,
  title,
  hint,
}: {
  checked: boolean;
  onChange: (c: boolean) => void;
  title: string;
  hint: string;
}) {
  return (
    <button
      type="button"
      onClick={() => onChange(!checked)}
      style={{
        display: "flex",
        alignItems: "center",
        gap: 10,
        textAlign: "left",
        padding: "0.6rem 0.75rem",
        borderRadius: 10,
        cursor: "pointer",
        background: checked ? "rgba(99,102,241,0.12)" : "rgba(255,255,255,0.03)",
        border: checked ? "1px solid rgba(129,140,248,0.45)" : "1px solid rgba(255,255,255,0.08)",
      }}
    >
      <span
        style={{
          width: 18,
          height: 18,
          borderRadius: 6,
          flexShrink: 0,
          display: "grid",
          placeItems: "center",
          background: checked ? "#6366F1" : "rgba(255,255,255,0.08)",
          color: "#fff",
          fontSize: "0.62rem",
          fontWeight: 900,
        }}
      >
        {checked ? "✓" : ""}
      </span>
      <span style={{ minWidth: 0 }}>
        <span style={{ display: "block", fontSize: "0.76rem", fontWeight: 700, color: "#E2E8F0" }}>{title}</span>
        <span style={{ display: "block", fontSize: "0.66rem", color: "#94A3B8", marginTop: 1 }}>{hint}</span>
      </span>
    </button>
  );
}

function statusIcon(status: JobStatus): string {
  return status === "done" ? "✓" : status === "failed" ? "✕" : status === "skipped" ? "–" : status === "running" ? "◐" : "○";
}

function statusLabel(status: JobStatus): string {
  return status === "done" ? "Done" : status === "failed" ? "Failed" : status === "skipped" ? "Skipped" : status === "running" ? "Working…" : "Queued";
}

function statusColor(status: JobStatus): string {
  return status === "done" ? "#34D399" : status === "failed" ? "#F87171" : status === "skipped" ? "#94A3B8" : "#60A5FA";
}
