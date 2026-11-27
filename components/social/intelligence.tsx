"use client";

// Social Media app > Social Intelligence (beta): patterns in the published posts (when, what format, which hashtags) and the posts that got most engagement once results
// are entered in Statistics. It states the sample size and says plainly that patterns are not performance.

import { useEffect, useState } from "react";
import type { Intelligence } from "@/lib/social/more";
import { api } from "./api";
import { useSocial } from "./context";
import { card, muted } from "./ui";

function Bars({ rows, label, value }: { rows: { key: string; n: number }[]; label: (k: string) => string; value?: (n: number) => string }) {
  const max = Math.max(1, ...rows.map((r) => r.n));
  return (
    <div style={{ display: "grid", gap: 6 }}>
      {rows.map((r) => (
        <div key={r.key} style={{ display: "grid", gridTemplateColumns: "96px 1fr 34px", gap: 8, alignItems: "center", fontSize: "0.82rem" }}>
          <span>{label(r.key)}</span>
          <div style={{ background: "var(--bg-hover, rgba(127,127,127,.15))", borderRadius: 999, height: 9 }}><div style={{ width: `${(r.n / max) * 100}%`, height: 9, borderRadius: 999, background: "var(--accent)" }} /></div>
          <b style={{ textAlign: "right" }}>{value ? value(r.n) : r.n}</b>
        </div>
      ))}
    </div>
  );
}

export function IntelligenceView() {
  const { brand, postsVersion } = useSocial();
  const [data, setData] = useState<Intelligence | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!brand) return;
    void api.intelligence(brand.id).then((r) => { if (r.ok) { setData(r.data); setError(""); } else setError(r.error); });
  }, [brand, postsVersion]);

  if (error) return <p role="alert" style={{ color: "#EF4444" }}>{error}</p>;
  if (!data) return <p style={muted}>Loading…</p>;

  return (
    <div style={{ display: "grid", gap: "1rem" }}>
      <p style={{ ...muted, margin: 0 }}>
        <b>Beta.</b> Based on {data.sample} published post{data.sample === 1 ? "" : "s"} of {brand?.name}. These are patterns in what you posted, not proof of what works: results (likes, comments) are needed for that, and real connections will bring them automatically.
      </p>

      {data.sample < 5 ? (
        <div style={{ ...card, padding: "2rem 1rem", textAlign: "center", ...muted }}>Publish at least 5 posts to see patterns. You have {data.sample}.</div>
      ) : (
        <>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: 10 }}>
            {data.insights.map((i) => (
              <div key={i.title} style={{ ...card, padding: "0.9rem 1rem" }}>
                <b style={{ fontSize: "0.92rem" }}>{i.title}</b>
                <p style={{ ...muted, margin: "4px 0 0" }}>{i.detail}</p>
              </div>
            ))}
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: 10 }}>
            <section style={{ ...card, padding: "0.9rem 1rem" }}>
              <h2 style={{ margin: "0 0 8px", fontSize: "0.98rem" }}>Posts by day (UTC)</h2>
              <Bars rows={data.days.map((d) => ({ key: d.day, n: d.posts }))} label={(k) => k} />
            </section>
            <section style={{ ...card, padding: "0.9rem 1rem" }}>
              <h2 style={{ margin: "0 0 8px", fontSize: "0.98rem" }}>Posts by hour (UTC)</h2>
              <Bars rows={data.hours.map((h) => ({ key: String(h.hour), n: h.posts }))} label={(k) => `${k.padStart(2, "0")}:00`} />
            </section>
            <section style={{ ...card, padding: "0.9rem 1rem" }}>
              <h2 style={{ margin: "0 0 8px", fontSize: "0.98rem" }}>Formats</h2>
              <Bars rows={data.types.map((t) => ({ key: t.type, n: t.posts }))} label={(k) => k} />
            </section>
            <section style={{ ...card, padding: "0.9rem 1rem" }}>
              <h2 style={{ margin: "0 0 8px", fontSize: "0.98rem" }}>Hashtags you use most</h2>
              {data.hashtags.length ? <Bars rows={data.hashtags.map((h) => ({ key: h.tag, n: h.posts }))} label={(k) => k} /> : <p style={muted}>No hashtags in your published posts.</p>}
            </section>
          </div>

          <section style={{ ...card, padding: "0.9rem 1rem" }}>
            <h2 style={{ margin: "0 0 8px", fontSize: "0.98rem" }}>Posts with most engagement</h2>
            {data.topPosts.length === 0 ? <p style={muted}>No results entered yet. Add likes and comments for your published posts in Statistics.</p> : (
              <ol style={{ margin: 0, paddingLeft: "1.2rem", display: "grid", gap: 6 }}>
                {data.topPosts.map((p) => <li key={p.id} style={{ fontSize: "0.86rem" }}><b>{p.engagement}</b> likes and comments · {p.caption || "(media only)"}</li>)}
              </ol>
            )}
          </section>
        </>
      )}
    </div>
  );
}
