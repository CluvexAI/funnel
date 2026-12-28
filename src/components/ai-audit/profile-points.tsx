// The "Google profile details & links" part of an audit report: each point pointed out and described, with what to fix when it is missing or weak.
// Plain markup with no state, so the signed-in report and the share link both use it; `tone` only chooses the card style of the page it sits in.

import type { Point, PointStatus, ProfileReport } from "@/lib/ai-audit/profile-points";

const DOT: Record<PointStatus, [string, string]> = {
  good: ["var(--green, var(--green-400, #22c55e))", "In good shape"],
  warn: ["var(--yellow, var(--yellow-400, #eab308))", "Needs work"],
  missing: ["var(--red, var(--red-400, #ef4444))", "Missing"],
  info: ["rgba(127,127,127,.55)", "For information"],
};
const MUTED = "var(--text-secondary, var(--muted, inherit))";
const LINE = "rgba(127,127,127,.28)";

function PointCard({ p }: { p: Point }) {
  const [color, word] = DOT[p.status];
  const fixed = p.status === "warn" || p.status === "missing";
  return (
    <div style={{ padding: "0.7rem 0.8rem", border: `1px solid ${LINE}`, borderRadius: 10, minWidth: 0 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <span role="img" aria-label={word} title={word} style={{ flex: "none", width: 9, height: 9, borderRadius: 99, background: color }} />
        <b style={{ fontSize: "0.84rem" }}>{p.label}</b>
      </div>
      <div style={{ fontSize: "0.82rem", marginTop: 4, wordBreak: "break-word", overflowWrap: "anywhere" }}>
        {p.link ? <a href={p.link} target="_blank" rel="noopener noreferrer" style={{ color: "var(--accent, #b45f2e)", textDecoration: "underline" }}>{p.value}</a> : p.value}
      </div>
      {p.lines?.length ? <ul style={{ margin: "4px 0 0", paddingLeft: "1.05rem", fontSize: "0.78rem" }}>{p.lines.map((l) => <li key={l}>{l}</li>)}</ul> : null}
      <p style={{ margin: "6px 0 0", fontSize: "0.74rem", lineHeight: 1.45, color: MUTED }}>{p.about}</p>
      {fixed && p.fix ? <p style={{ margin: "4px 0 0", fontSize: "0.76rem", lineHeight: 1.45 }}><b>Fix:</b> {p.fix}</p> : null}
    </div>
  );
}

export function ProfilePoints({ profile, tone = "console" }: { profile: ProfileReport | null | undefined; tone?: "console" | "public" }) {
  if (!profile?.groups?.length) return null;
  const cardClass = tone === "public" ? "pa-card pa-col" : "card";
  return (
    <>
      {profile.groups.map((g) => {
        const flagged = g.points.filter((p) => p.status === "warn" || p.status === "missing").length;
        return (
          <details key={g.key} className={cardClass} style={{ marginBottom: "0.9rem" }} open={g.key === "details" || g.key === "social" || g.key === "findmore"}>
            <summary style={{ cursor: "pointer", fontWeight: 700, fontSize: "0.92rem" }}>
              {g.title}
              <span style={{ fontWeight: 500, fontSize: "0.76rem", marginLeft: 8, color: MUTED }}>{g.points.length} points{flagged ? ` · ${flagged} to fix` : ""}</span>
            </summary>
            <p style={{ fontSize: "0.8rem", color: MUTED, margin: "0.5rem 0 0.7rem" }}>{g.intro}</p>
            <div style={{ display: "grid", gap: "0.6rem", gridTemplateColumns: "repeat(auto-fill, minmax(250px, 1fr))" }}>
              {g.points.map((p) => <PointCard key={p.id} p={p} />)}
            </div>
          </details>
        );
      })}
      <p style={{ fontSize: "0.7rem", color: MUTED, margin: "0 0 0.9rem" }}>Sources: {profile.sources.join(" and ")}. Links open free third-party tools; we are not affiliated with them.</p>
    </>
  );
}
