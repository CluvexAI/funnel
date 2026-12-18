"use client";

// The slide the AI Meeting bot shares on screen. Fixed 1280x720 (what Recall renders). All text is shown as plain text, never as HTML.
import { useEffect, useState } from "react";

interface View { live: boolean; demo?: { title: string; step: number; total: number; state: string } | null; slide: { index: number; total: number; title: string; bullets: string[]; image?: string; deck: string } | null }

export function StagePage({ id, token }: { id: string; token: string }) {
  const [view, setView] = useState<View | null>(null);
  const [gone, setGone] = useState(false);

  useEffect(() => {
    let stop = false, misses = 0;
    const tick = async () => {
      try {
        const r = await fetch(`/api/ai-stage/${encodeURIComponent(id)}/${encodeURIComponent(token)}`, { cache: "no-store" });
        if (stop) return;
        // Only a signed-out link (404) for several checks in a row is "expired". A slow page, a tunnel hiccup or a 5xx is just tried again.
        if (r.status === 404) { if (++misses >= 5) setGone(true); return; }
        if (!r.ok) return;
        misses = 0; setGone(false);
        const j = (await r.json()) as { live: boolean; slide: View["slide"]; demo?: View["demo"] };
        setView({ live: j.live, slide: j.slide, demo: j.demo ?? null });
      } catch { /* try again on the next tick */ }
    };
    void tick();
    const t = setInterval(tick, 1000);
    return () => { stop = true; clearInterval(t); };
  }, [id, token]);

  // A live demo: the pictures of the app the AI is running, fetched as soon as a newer one exists.
  const demoOn = Boolean(view?.demo);
  const [shot, setShot] = useState<string | null>(null);
  useEffect(() => {
    if (!demoOn) { setShot(null); return; }
    let stop = false, since = 0, last: string | null = null;
    void (async () => {
      while (!stop) {
        try {
          const r = await fetch(`/api/ai-stage/${encodeURIComponent(id)}/${encodeURIComponent(token)}?frame=${since}`, { cache: "no-store" });
          if (stop) return;
          if (r.status === 200) { since = Number(r.headers.get("X-Frame-Seq")) || since + 1; const u = URL.createObjectURL(await r.blob()); setShot(u); if (last) URL.revokeObjectURL(last); last = u; }
          else if (r.status !== 204) await new Promise((x) => setTimeout(x, 1500));
        } catch { await new Promise((x) => setTimeout(x, 1500)); }
      }
    })();
    return () => { stop = true; if (last) URL.revokeObjectURL(last); };
  }, [demoOn, id, token]);

  const s = view?.slide;
  if (demoOn) {
    return (
      <main style={{ width: 1280, height: 720, overflow: "hidden", background: "#000", color: "#f4f4f8", fontFamily: "system-ui, sans-serif", position: "relative" }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {shot ? <img src={shot} alt="" style={{ width: 1280, height: 720, objectFit: "contain", display: "block" }} /> : <p style={{ margin: 0, paddingTop: 320, textAlign: "center", fontSize: 28, opacity: 0.7 }}>Starting the demo…</p>}
      </main>
    );
  }
  return (
    <main style={{ width: 1280, height: 720, overflow: "hidden", background: "#0b0b10", color: "#f4f4f8", fontFamily: "system-ui, sans-serif", display: "flex", flexDirection: "column", padding: "56px 72px", boxSizing: "border-box" }}>
      {gone ? <p style={{ margin: "auto", fontSize: 28, opacity: 0.7 }}>This slide link has expired.</p>
        : !s ? <p style={{ margin: "auto", fontSize: 28, opacity: 0.7 }}>{view && !view.live ? "The presentation has ended." : "Starting the presentation…"}</p>
        : (
          <>
            <h1 style={{ fontSize: 52, lineHeight: 1.15, margin: "0 0 32px", fontWeight: 700 }}>{s.title}</h1>
            <div style={{ display: "flex", gap: 48, flex: 1, minHeight: 0 }}>
              <ul style={{ flex: 1, margin: 0, paddingLeft: 32, fontSize: 32, lineHeight: 1.45, display: "flex", flexDirection: "column", gap: 14 }}>
                {s.bullets.map((b, i) => <li key={i}>{b}</li>)}
              </ul>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {s.image ? <img src={s.image} alt="" style={{ maxWidth: 480, maxHeight: 440, objectFit: "contain", alignSelf: "center", borderRadius: 12 }} /> : null}
            </div>
            <footer style={{ display: "flex", justifyContent: "space-between", fontSize: 18, opacity: 0.55, marginTop: 16 }}>
              <span>{s.deck}</span><span>{s.index + 1} / {s.total}</span>
            </footer>
          </>
        )}
    </main>
  );
}
