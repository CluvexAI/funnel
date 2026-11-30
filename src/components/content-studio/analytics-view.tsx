// Content Studio — Analytics (plan §11). Per-client scorecards, best formats and times,
// topic performance, and the monthly exportable report.

"use client";

import type { StudioSnapshot } from "./types";

function fmtNum(n: number): string {
  return n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n);
}

export function AnalyticsView({ snapshot }: { snapshot: StudioSnapshot }) {
  const card = snapshot.scorecard;

  return (
    <div style={{ display: "grid", gap: "1rem" }}>
      {/* Totals */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: "0.7rem" }}>
        {(
          [
            ["Reach", card.totals.reach],
            ["Impressions", card.totals.impressions],
            ["Engagement", card.totals.engagement],
            ["Clicks", card.totals.clicks],
            ["Video views", card.totals.videoViews],
            ["Shares", card.totals.shares],
          ] as [string, number][]
        ).map(([label, value]) => (
          <div key={label} className="metric-card">
            <div className="metric-value">{fmtNum(value)}</div>
            <div className="metric-label">{label}</div>
          </div>
        ))}
      </div>

      {/* Insights row */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: "0.8rem" }}>
        <div className="card" style={{ padding: "1rem", display: "grid", gap: "0.5rem" }}>
          <h3 style={{ fontSize: "0.9rem", fontWeight: 700 }}>Winners & losers</h3>
          {card.topTopics.length === 0 && card.bottomTopics.length === 0 ? (
            <div style={{ color: "var(--text-muted)", fontSize: "0.8rem" }}>Publish a few posts to start seeing topic performance.</div>
          ) : (
            <>
              {card.topTopics.map((t) => (
                <div key={t.topic} style={{ fontSize: "0.78rem" }}>
                  <span className="badge badge-success">up</span> {t.topic} · {t.engagement} engagements
                </div>
              ))}
              {card.bottomTopics.map((t) => (
                <div key={t.topic} style={{ fontSize: "0.78rem" }}>
                  <span className="badge badge-danger">down</span> {t.topic} · {t.engagement} engagements
                </div>
              ))}
            </>
          )}
          <div style={{ fontSize: "0.75rem", color: "var(--text-muted)", marginTop: "0.3rem" }}>
            Best format: <strong>{card.bestFormat ?? "—"}</strong> · Best hour: <strong>{card.bestHour != null ? `${card.bestHour}:00` : "—"}</strong>
            <span style={{ marginLeft: "0.35rem" }}>(used for smart slots)</span>
          </div>
        </div>

        <div className="card" style={{ padding: "1rem", display: "grid", gap: "0.5rem" }}>
          <h3 style={{ fontSize: "0.9rem", fontWeight: 700 }}>By platform</h3>
          {Object.keys(card.byPlatform).length === 0 ? (
            <div style={{ color: "var(--text-muted)", fontSize: "0.8rem" }}>No platform data yet.</div>
          ) : (
            Object.entries(card.byPlatform).map(([platform, data]) => (
              <div key={platform} style={{ display: "flex", justifyContent: "space-between", fontSize: "0.8rem" }}>
                <span>{platform}</span>
                <span style={{ color: "var(--text-muted)" }}>
                  {data.posts} posts · {fmtNum(data.reach)} reach · {fmtNum(data.engagement)} engaged
                </span>
              </div>
            ))
          )}
        </div>

        <div className="card" style={{ padding: "1rem", display: "grid", gap: "0.5rem" }}>
          <h3 style={{ fontSize: "0.9rem", fontWeight: 700 }}>Monthly report (exportable)</h3>
          <ReportBlock snapshot={snapshot} />
        </div>
      </div>

      {/* Per-post table */}
      <div className="card" style={{ padding: "0.6rem" }}>
        <h3 style={{ fontSize: "0.9rem", fontWeight: 700, padding: "0.4rem 0.5rem" }}>Per-post performance</h3>
        {card.posts.length === 0 ? (
          <div style={{ color: "var(--text-muted)", fontSize: "0.8rem", padding: "1rem", textAlign: "center" }}>
            Nothing published yet — metrics sync at 24h, 72h and 7d after each publish (plan §11).
          </div>
        ) : (
          <div style={{ display: "grid", gap: "0.35rem" }}>
            {card.posts.map((p) => (
              <div key={p.variantId} style={{ display: "grid", gridTemplateColumns: "1fr 100px 90px 90px auto", gap: "0.6rem", alignItems: "center", fontSize: "0.78rem", padding: "0.45rem 0.55rem", border: "1px solid var(--border)", borderRadius: 6 }}>
                <span style={{ fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{p.title || "(untitled)"}</span>
                <span className="badge badge-neutral">{p.platform}</span>
                <span>{fmtNum(p.reach)} reach</span>
                <span>{fmtNum(p.engagement)} engaged</span>
                {p.permalink ? (
                  <a href={p.permalink} target="_blank" rel="noreferrer" style={{ color: "var(--blue-500)", fontSize: "0.72rem" }}>
                    ↗
                  </a>
                ) : (
                  <span />
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function ReportBlock({ snapshot }: { snapshot: StudioSnapshot }) {
  const card = snapshot.scorecard;
  const published = card.posts.length;
  const byPlatform = card.posts.reduce<Record<string, number>>((acc, p) => {
    acc[p.platform] = (acc[p.platform] ?? 0) + 1;
    return acc;
  }, {});
  return (
    <div style={{ display: "grid", gap: "0.35rem", fontSize: "0.8rem" }}>
      <div>Published posts: <strong>{published}</strong></div>
      <div>
        By platform:{" "}
        {Object.entries(byPlatform)
          .map(([p, n]) => `${p} (${n})`)
          .join(" · ") || "—"}
      </div>
      <div>Top topic: <strong>{card.topTopics[0]?.topic ?? "—"}</strong></div>
      <div>
        <button
          className="btn-secondary"
          style={{ marginTop: "0.3rem" }}
          onClick={() => {
            const payload = {
              month: new Date().toISOString().slice(0, 7),
              publishedPosts: published,
              byPlatform,
              totals: card.totals,
              topTopics: card.topTopics,
              bestFormat: card.bestFormat,
              bestHour: card.bestHour,
              generatedAt: Date.now(),
            };
            const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
            const url = URL.createObjectURL(blob);
            const a = document.createElement("a");
            a.href = url;
            a.download = `content-report-${payload.month}.json`;
            a.click();
            URL.revokeObjectURL(url);
          }}
        >
          ⬇ Export JSON report
        </button>
      </div>
    </div>
  );
}
