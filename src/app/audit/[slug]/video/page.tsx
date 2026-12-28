"use client";

// Public video sales letter: what a business owner sees when they open the link they were sent. The video, a link to their full audit report
// and one button. The presenter is labelled as an AI, and a visitor can ask not to be messaged again (`?stop=1` from the link in every message).

import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useParams, useSearchParams } from "next/navigation";
import "../../audit-public.css";

interface Video { business: string; videoUrl: string; captionsUrl: string; presenter: string; durationSec: number; cta: { text: string; url: string }; reportUrl: string; from: string }

const wrap: React.CSSProperties = { maxWidth: 880, margin: "0 auto", padding: "1.25rem 1rem 3rem", display: "grid", gap: "1rem" };
const card: React.CSSProperties = { background: "#fff", border: "2px solid #111", borderRadius: 12, padding: "1rem 1.1rem" };
const btn: React.CSSProperties = { display: "inline-block", background: "#111", color: "#fff", border: "2px solid #111", borderRadius: 10, padding: "0.7rem 1.2rem", fontWeight: 800, textDecoration: "none", cursor: "pointer", font: "inherit" };

function VideoPage() {
  const slug = String(useParams<{ slug: string }>().slug ?? "");
  const stop = useSearchParams().get("stop") === "1";
  const [v, setV] = useState<Video | null>(null);
  const [state, setState] = useState<"loading" | "ok" | "missing">("loading");
  const [stopped, setStopped] = useState<"" | "done" | "error">("");
  const sent = useRef(new Set<string>());

  const track = useCallback((event: string) => {
    if (sent.current.has(event)) return;
    sent.current.add(event);
    void fetch(`/api/audit/${encodeURIComponent(slug)}/video/event`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ event }), keepalive: true }).catch(() => undefined);
  }, [slug]);

  useEffect(() => {
    let alive = true;
    fetch(`/api/audit/${encodeURIComponent(slug)}/video`, { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => { if (!alive) return; if (j.ok) { setV(j.video as Video); setState("ok"); if (!stop) track("view"); } else setState("missing"); })
      .catch(() => alive && setState("missing"));
    return () => { alive = false; };
  }, [slug, stop, track]);

  async function stopNow() {
    try {
      const r = await fetch(`/api/audit/${encodeURIComponent(slug)}/video/stop`, { method: "POST" });
      setStopped(r.ok ? "done" : "error");
    } catch { setStopped("error"); }
  }

  if (state === "loading") return <main className="pa-page"><div style={wrap}><p>Loading…</p></div></main>;
  if (state === "missing" || !v) return <main className="pa-page"><div style={wrap}><div style={card}><h1 style={{ margin: 0, fontSize: "1.3rem" }}>This video isn&apos;t available</h1><p>The link may have expired or been copied incorrectly.</p></div></div></main>;

  if (stop) {
    return (
      <main className="pa-page"><div style={wrap}><div style={card}>
        <h1 style={{ margin: 0, fontSize: "1.3rem" }}>{stopped === "done" ? "You won't get more messages" : "Stop messages from this sender?"}</h1>
        {stopped === "done" ? <p>We have noted it. Nothing more will be sent to you about this video.</p> : (
          <>
            <p>This stops any further messages about the video for {v.business}. You can still watch it.</p>
            <button type="button" style={btn} onClick={stopNow}>Yes, stop sending me messages</button>
            {stopped === "error" ? <p role="alert">That didn&apos;t work. Please try again in a minute.</p> : null}
          </>
        )}
        <p><a href={`/audit/${encodeURIComponent(slug)}/video`}>Watch the video</a></p>
      </div></div></main>
    );
  }

  const mins = v.durationSec >= 60 ? `${Math.round(v.durationSec / 60)} min` : `${v.durationSec}s`;
  return (
    <main className="pa-page">
      <div style={wrap}>
        <header>
          <p style={{ margin: 0, fontWeight: 700, opacity: 0.7 }}>{v.from ? `From ${v.from}` : "Video for you"} · {mins}</p>
          <h1 style={{ margin: "0.2rem 0 0", fontSize: "1.6rem" }}>What the online audit found for {v.business}</h1>
        </header>
        <video
          src={v.videoUrl} controls playsInline preload="metadata"
          style={{ width: "100%", borderRadius: 12, background: "#000", border: "2px solid #111" }}
          onPlay={() => track("play")}
          onEnded={() => track("end")}
          onTimeUpdate={(e) => {
            const el = e.currentTarget;
            if (!el.duration) return;
            const f = el.currentTime / el.duration;
            if (f >= 0.25) track("p25");
            if (f >= 0.5) track("p50");
            if (f >= 0.75) track("p75");
          }}
        />
        <p style={{ margin: 0, fontSize: "0.85rem", opacity: 0.75 }}>The presenter, {v.presenter.replace(/\s*\(AI\)\s*$/, "")}, is an AI. Everything it points at is from your own audit report.</p>
        <div style={{ display: "flex", gap: "0.7rem", flexWrap: "wrap" }}>
          {v.cta.url ? <a href={v.cta.url} target="_blank" rel="noopener noreferrer" style={btn} onClick={() => track("cta")}>{v.cta.text}</a> : null}
          <a href={v.reportUrl} style={{ ...btn, background: "#fff", color: "#111" }}>Open your full audit report</a>
        </div>
        <p style={{ fontSize: "0.8rem", opacity: 0.7 }}>Don&apos;t want messages like this? <a href={`/audit/${encodeURIComponent(slug)}/video?stop=1`}>Tell us here</a>.</p>
      </div>
    </main>
  );
}

export default function Page() {
  return <Suspense fallback={null}><VideoPage /></Suspense>;
}
