// Short Video Reels: small shared styles on the console's CSS variables (so themes and accents keep working).
export const card: React.CSSProperties = { background: "var(--bg-panel)", border: "1px solid var(--border)", borderRadius: 16 };
export const muted: React.CSSProperties = { color: "var(--text-muted)", fontSize: "0.82rem", lineHeight: 1.55 };
export const field: React.CSSProperties = { width: "100%", background: "var(--bg-hover, rgba(127,127,127,.1))", border: "1px solid var(--border)", borderRadius: 10, padding: "9px 11px", color: "var(--text-primary)", fontSize: "0.88rem", boxSizing: "border-box" };
export const lab: React.CSSProperties = { fontSize: "0.7rem", letterSpacing: "0.06em", textTransform: "uppercase", color: "var(--text-muted)", fontWeight: 600, marginBottom: 6, display: "block" };
export const pill = (c: string): React.CSSProperties => ({ fontSize: "0.68rem", fontWeight: 700, padding: "2px 9px", borderRadius: 999, color: c, background: `color-mix(in srgb, ${c} 16%, transparent)`, whiteSpace: "nowrap" });
export const err: React.CSSProperties = { color: "#EF4444", fontSize: "0.84rem", margin: 0 };
export const choice = (on: boolean): React.CSSProperties => ({ flex: 1, padding: "8px 0", borderRadius: 10, fontWeight: 700, fontSize: "0.86rem", cursor: "pointer", border: `1px solid ${on ? "var(--accent)" : "var(--border)"}`, background: on ? "color-mix(in srgb, var(--accent) 18%, transparent)" : "transparent", color: on ? "var(--accent)" : "var(--text-secondary)" });

export const STATUS: Record<string, { label: string; color: string }> = {
  queued: { label: "Queued", color: "#94A3B8" }, editing: { label: "Editing", color: "#38BDF8" }, verifying: { label: "Verifying", color: "#A78BFA" }, review: { label: "Review", color: "#EAB308" },
  approved: { label: "Approved", color: "#22C55E" }, failed: { label: "Failed", color: "#EF4444" }, scheduled: { label: "Scheduled", color: "#22C55E" },
};

/** Sizes in the units disks and downloads are quoted in (1 GB = 1000 MB), so a figure here matches the figure for the disk. */
export const fmtBytes = (n: number): string => (n >= 1e9 ? `${(n / 1e9).toFixed(n >= 1e10 ? 1 : 2)} GB` : n >= 1e6 ? `${Math.round(n / 1e6)} MB` : (n > 0 ? `${Math.max(1, Math.round(n / 1e3))} KB` : "0 KB"));
export const fmtDuration = (s: number): string => { const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = Math.round(s % 60); return h ? `${h} h ${m} min` : m ? `${m} min ${x} s` : `${x} s`; };
/** "just now", "7m ago", "2h ago", "3d ago". */
export const timeAgo = (ts: number, now: number): string => { const s = Math.max(0, Math.round((now - ts) / 1000)); return s < 45 ? "just now" : s < 3600 ? `${Math.max(1, Math.round(s / 60))}m ago` : s < 86400 ? `${Math.round(s / 3600)}h ago` : `${Math.round(s / 86400)}d ago`; };
export const SOURCE_LABEL: Record<"upload" | "link" | "youtube", string> = { upload: "Uploaded", link: "From a link", youtube: "From YouTube" };
