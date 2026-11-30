"use client";

// Public download page — /d/<token>. The token proves a paid order; each file is fetched through /api/dp/download.
import { Suspense, useEffect, useState } from "react";
import { useParams } from "next/navigation";

interface Access { title: string; buyerName: string; expiresAt: number; maxDownloads: number; files: { id: string; name: string; size: number; ext: string; left: number }[] }
const size = (n: number) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

function DownloadContent() {
  const params = useParams();
  const token = typeof params?.token === "string" ? params.token : "";
  const [data, setData] = useState<Access | null>(null);
  const [error, setError] = useState("");
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let live = true;
    fetch(`/api/dp/access?token=${encodeURIComponent(token)}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => { if (!live) return; if (d.ok) { setData(d); setError(""); } else setError(String(d.error ?? "This download link isn't valid.")); })
      .catch(() => { if (live) setError("Couldn't load your download. Check your connection."); });
    return () => { live = false; };
  }, [token, tick]);

  const shell = (children: React.ReactNode) => (
    <div style={{ minHeight: "100vh", background: "radial-gradient(circle at 50% -10%,#1b1440,#07060f 60%)", color: "#f3f2ff", display: "grid", placeItems: "center", padding: 16, fontFamily: "system-ui,-apple-system,Segoe UI,sans-serif" }}>
      <div style={{ width: "100%", maxWidth: 480, background: "#0e0d1a", border: "1px solid rgba(255,255,255,.1)", borderRadius: 20, padding: 26, display: "grid", gap: 14 }}>{children}</div>
    </div>
  );

  if (error) return shell(<div style={{ textAlign: "center" }}><h1 style={{ fontSize: 20, margin: "0 0 6px" }}>Download unavailable</h1><p style={{ color: "#9ca3af", margin: 0 }}>{error}</p></div>);
  if (!data) return shell(<p style={{ color: "#9ca3af", textAlign: "center", margin: 0 }}>Loading…</p>);
  const days = Math.max(0, Math.ceil((data.expiresAt - Date.now()) / 86_400_000));

  return shell(
    <>
      <div>
        <h1 style={{ fontSize: 20, margin: "0 0 4px" }}>{data.title}</h1>
        <p style={{ color: "#9ca3af", margin: 0, fontSize: 13 }}>Hi {data.buyerName || "there"}, your files are ready. This link works for {days} more day{days === 1 ? "" : "s"}; each file can be downloaded {data.maxDownloads} time{data.maxDownloads === 1 ? "" : "s"}.</p>
      </div>
      <div style={{ display: "grid", gap: 8 }}>
        {data.files.map((f) => (
          <div key={f.id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 12px", border: "1px solid rgba(255,255,255,.1)", borderRadius: 12 }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontWeight: 700, fontSize: 14, overflowWrap: "anywhere" }}>{f.name}</div>
              <div style={{ fontSize: 12, color: "#9ca3af" }}>{f.ext.toUpperCase()} · {size(f.size)} · {f.left} download{f.left === 1 ? "" : "s"} left</div>
            </div>
            {f.left > 0 ? (
              <a href={`/api/dp/download?token=${encodeURIComponent(token)}&file=${encodeURIComponent(f.id)}`} onClick={() => window.setTimeout(() => setTick((t) => t + 1), 1500)}
                style={{ padding: "9px 14px", borderRadius: 10, background: "#8b5cf6", color: "#fff", fontWeight: 800, fontSize: 13, textDecoration: "none" }}>Download</a>
            ) : <span style={{ fontSize: 12, color: "#9ca3af" }}>Limit reached</span>}
          </div>
        ))}
      </div>
    </>,
  );
}

// useParams() only has the token at request time, so the page streams in behind <Suspense> (Cache Components).
export default function DownloadPage() {
  return <Suspense fallback={<div style={{ minHeight: "100vh", background: "#07060f" }} />}><DownloadContent /></Suspense>;
}
