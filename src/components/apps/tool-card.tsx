"use client";

import { useRouter } from "next/navigation";
import { ToolIcon, toolTint } from "./tool-visuals";

// The card used by the Apps page and the Tool Library Tools tab, so both render the identical card.

export interface Tool {
  id: string;
  key: string;
  name: string;
  description: string;
  icon: string;
  category: "growth" | "agency";
  stepOrder?: number; // agency track step
  locked: boolean;
  unlockReason?: string;
  href?: string;
  /** Open the tool in a new tab (a tool that lives in its own app, like the AI Video studio). */
  newTab?: boolean;
  comingSoon?: boolean;
  /** Overrides the Growth / Agency badge. */
  badge?: string;
  /** A locked tool that is simply not built yet: shows a "Coming soon" pill instead of an unlock reason. */
  soonPill?: boolean;
}

export const LockIcon = () => (
  <svg viewBox="0 0 20 20" fill="currentColor" className="lock-icon" aria-hidden="true">
    <rect x="4" y="9" width="12" height="9" rx="1.5" />
    <path d="M7 9V7a3 3 0 0 1 6 0v2" fill="none" stroke="currentColor" strokeWidth="1.6" />
  </svg>
);

export function ToolCard({ tool, delay }: { tool: Tool; delay: string }) {
  const router = useRouter();

  const handleCardClick = () => {
    if (!tool.locked && tool.href) {
      if (tool.newTab) window.open(tool.href, "_blank", "noopener,noreferrer");
      else router.push(tool.href);
    }
  };

  return (
    <div
      className={`tool-card${tool.locked ? " locked" : ""} animate-fade-up ${delay}`}
      role="article"
      aria-label={tool.name}
      aria-disabled={tool.locked || !tool.href ? true : undefined}
      id={`tool-${tool.key}`}
      onClick={handleCardClick}
      style={{
        cursor: tool.locked ? "not-allowed" : tool.href ? "pointer" : "default",
        background: `linear-gradient(160deg, color-mix(in srgb, ${toolTint(tool.key)} 9%, var(--bg-panel)), var(--bg-panel) 70%)`,
        borderColor: `color-mix(in srgb, ${toolTint(tool.key)} 18%, var(--border))`,
        minHeight: "12rem",
      }}
    >
      {tool.locked && <LockIcon />}

      <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: "0.5rem" }}>
        <ToolIcon toolKey={tool.key} />
        <div style={{ display: "flex", alignItems: "center", gap: "0.35rem", flexWrap: "wrap", justifyContent: "flex-end" }}>
          {tool.stepOrder ? (
            <span className="badge badge-neutral" style={{ fontSize: "0.6rem", color: toolTint(tool.key), background: `color-mix(in srgb, ${toolTint(tool.key)} 12%, transparent)` }}>
              Step {String(tool.stepOrder).padStart(2, "0")}
            </span>
          ) : null}
          <span className="badge badge-neutral" style={{ fontSize: "0.6rem" }}>{tool.badge ?? (tool.category === "agency" ? "Agency" : "Growth")}</span>
        </div>
      </div>
      <div style={{ minWidth: 0 }}>
        <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
          <span className="tool-name" style={{ fontSize: "1.05rem", fontWeight: 700 }}>{tool.name}</span>
          {tool.locked ? <span className="badge badge-neutral" style={{ fontSize: "0.55rem", letterSpacing: "0.06em" }}>LOCKED</span> : null}
        </div>
        <p className="tool-description" style={{ marginTop: "0.35rem" }}>{tool.description}</p>
      </div>

      {tool.locked && tool.soonPill ? (
        <span className="badge badge-neutral" style={{ alignSelf: "flex-start", marginTop: "auto", fontSize: "0.7rem" }} id={`open-${tool.key}`}>
          Coming soon
        </span>
      ) : tool.locked ? (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "0.375rem",
            fontSize: "0.72rem",
            color: "var(--text-muted)",
            marginTop: "auto",
          }}
        >
          <LockIcon />
          {tool.unlockReason}
        </div>
      ) : tool.href ? (
        <div
          className="tool-open-btn"
          id={`open-${tool.key}`}
          style={{
            color: toolTint(tool.key),
          }}
        >
          Open <span>→</span>
        </div>
      ) : (
        <span className="badge badge-neutral" style={{ alignSelf: "flex-start", marginTop: "auto", fontSize: "0.7rem" }} id={`open-${tool.key}`}>
          Coming soon
        </span>
      )}
    </div>
  );
}
