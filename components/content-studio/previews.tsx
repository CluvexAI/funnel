// Content Studio — side-by-side platform previews (plan §9). Renders each variant the way
// it will look on Facebook, Instagram and Google Business Profile.

import type { MediaAsset, PostVariant } from "./types";

const PLATFORM_META: Record<string, { label: string; color: string; icon: string }> = {
  facebook: { label: "Facebook Page", color: "#1877F2", icon: "f" },
  instagram: { label: "Instagram", color: "#E1306C", icon: "◎" },
  gbp: { label: "Google Business Profile", color: "#34A853", icon: "G" },
};

export function PlatformBadge({ platform }: { platform: string }) {
  const meta = PLATFORM_META[platform] ?? { label: platform, color: "#888", icon: "?" };
  return (
    <span className="badge" style={{ display: "inline-flex", alignItems: "center", gap: "0.35rem" }}>
      <span
        style={{
          width: 16,
          height: 16,
          borderRadius: 4,
          background: meta.color,
          color: "#fff",
          fontSize: "0.65rem",
          fontWeight: 700,
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        {meta.icon}
      </span>
      {meta.label}
    </span>
  );
}

export function VariantPreview({
  variant,
  media,
  businessName,
}: {
  variant: PostVariant;
  media: MediaAsset[];
  businessName: string;
}) {
  const attached = media.filter((m) => variant.mediaIds.includes(m.id));
  const meta = PLATFORM_META[variant.platform] ?? { label: variant.platform, color: "#888", icon: "?" };

  return (
    <div className="card" style={{ padding: "0.9rem", display: "flex", flexDirection: "column", gap: "0.6rem" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <PlatformBadge platform={variant.platform} />
        <span className="badge badge-neutral">{variant.format}</span>
      </div>

      {/* Author row */}
      <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
        <div
          style={{
            width: 32,
            height: 32,
            borderRadius: "50%",
            background: meta.color,
            color: "#fff",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            fontWeight: 700,
            fontSize: "0.8rem",
          }}
        >
          {businessName.trim().charAt(0).toUpperCase() || "B"}
        </div>
        <div>
          <div style={{ fontWeight: 700, fontSize: "0.82rem" }}>{businessName || "Your Business"}</div>
          <div style={{ fontSize: "0.7rem", color: "var(--text-muted)" }}>Sponsored · just now</div>
        </div>
      </div>

      {/* Caption — IG first line emphasised (plan §8) */}
      {variant.platform === "instagram" ? (
        <div style={{ fontSize: "0.8rem", lineHeight: 1.5, whiteSpace: "pre-wrap" }}>
          <strong>{variant.caption.split("\n")[0]}</strong>
          {variant.caption.includes("\n") ? variant.caption.slice(variant.caption.indexOf("\n")) : ""}
          {variant.hashtags.length > 0 && (
            <div style={{ marginTop: "0.4rem", color: "#3B82F6", fontSize: "0.75rem" }}>{variant.hashtags.join(" ")}</div>
          )}
        </div>
      ) : (
        <div style={{ fontSize: "0.8rem", lineHeight: 1.5, whiteSpace: "pre-wrap" }}>
          {variant.caption}
          {variant.hashtags.length > 0 && (
            <div style={{ marginTop: "0.4rem", color: "#3B82F6", fontSize: "0.75rem" }}>{variant.hashtags.join(" ")}</div>
          )}
        </div>
      )}

      {/* Media */}
      {attached.length > 0 ? (
        <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap" }}>
          {attached.slice(0, 4).map((m) =>
            m.type === "image" ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                key={m.id}
                src={m.storageUrl}
                alt={m.altText || variant.extra.altText || ""}
                style={{ width: 88, height: 88, objectFit: "cover", borderRadius: 8, border: "1px solid var(--border)" }}
              />
            ) : (
              <div
                key={m.id}
                style={{
                  width: 88,
                  height: 88,
                  borderRadius: 8,
                  border: "1px solid var(--border)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  fontSize: "0.65rem",
                  color: "var(--text-muted)",
                }}
              >
                ▶ video
              </div>
            ),
          )}
        </div>
      ) : (
        <div
          style={{
            borderRadius: 8,
            border: "1px dashed var(--border)",
            padding: "0.8rem",
            fontSize: "0.72rem",
            color: "var(--text-muted)",
            textAlign: "center",
          }}
        >
          No media attached{variant.platform === "instagram" ? " — Instagram requires media" : ""}
        </div>
      )}

      {/* GBP specifics */}
      {variant.platform === "gbp" && (
        <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
          <span className="badge badge-accent">{variant.extra.gbpPostType ?? "whats_new"}</span>
          <span
            style={{
              border: "1px solid var(--border)",
              borderRadius: 999,
              padding: "0.25rem 0.75rem",
              fontSize: "0.72rem",
              fontWeight: 600,
            }}
          >
            {variant.extra.ctaButton || variant.cta || "Learn more"}
          </span>
        </div>
      )}

      {/* IG Reel script (plan §8) */}
      {variant.platform === "instagram" && variant.extra.reelScript && (
        <details style={{ fontSize: "0.72rem" }}>
          <summary style={{ cursor: "pointer", color: "var(--text-secondary)" }}>Reel script</summary>
          <div style={{ marginTop: "0.35rem", display: "grid", gap: "0.25rem" }}>
            <div>
              <strong>Hook:</strong> {variant.extra.reelScript.hook}
            </div>
            <div>
              <strong>On-screen:</strong> {variant.extra.reelScript.onScreenText}
            </div>
            <ol style={{ paddingLeft: "1rem", margin: 0 }}>
              {variant.extra.reelScript.shots.map((s, i) => (
                <li key={i}>{s}</li>
              ))}
            </ol>
            <div>
              <strong>CTA:</strong> {variant.extra.reelScript.ctaLine}
            </div>
          </div>
        </details>
      )}

      {/* Fake engagement row */}
      <div style={{ display: "flex", gap: "0.9rem", fontSize: "0.7rem", color: "var(--text-muted)", borderTop: "1px solid var(--border)", paddingTop: "0.45rem" }}>
        <span>👍 Like</span>
        <span>💬 Comment</span>
        <span>↗ Share</span>
      </div>
    </div>
  );
}
