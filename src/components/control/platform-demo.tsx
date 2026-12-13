"use client";

import { useRef, useState } from "react";
import { PageHead, act, useApi } from "@/components/control/ui";
import { uploadFile } from "@/components/courses/upload";
import type { DemoVideo } from "@/lib/platform-demo/store";

// Admin: upload the Platform Demo video. Resellers see it in the "Platform Demo" card on their Dashboard.
const mb = (n: number) => `${(n / 1_048_576).toFixed(1)} MB`;

export function PlatformDemoScreen() {
  const { data, error, reload } = useApi<{ video: DemoVideo | null }>("/api/control/platform-demo");
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const video = data?.video ?? null;

  const choose = async (file: File | undefined) => {
    if (!file || busy) return;
    setProblem(""); setBusy(true);
    try {
      const url = await uploadFile(file, "video");
      const ok = await act("/api/control/platform-demo", { action: "set", url, name: file.name, sizeBytes: file.size }, "Demo video published to every reseller dashboard.");
      if (ok) reload();
    } catch (e) { setProblem(e instanceof Error ? e.message : "The upload failed."); }
    setBusy(false);
    if (input.current) input.current.value = "";
  };
  const remove = async () => { if (!busy && (await act("/api/control/platform-demo", { action: "remove" }, "Demo video removed."))) reload(); };

  return (
    <>
      <PageHead title="Platform Demo" subtitle="The video resellers see in the Platform Demo card on their Dashboard. Upload a new one to replace it." />
      {error ? <div className="card" role="alert">{error}</div> : null}
      <div className="card" style={{ display: "grid", gap: "0.9rem", maxWidth: 760 }}>
        {video ? (
          <>
            <video controls preload="metadata" src={video.url} style={{ width: "100%", maxHeight: 420, borderRadius: 12, background: "#000" }} />
            <div style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>
              <b style={{ color: "var(--text-primary)" }}>{video.name || "Demo video"}</b>{video.sizeBytes ? ` · ${mb(video.sizeBytes)}` : ""}{video.updatedAt ? ` · updated ${new Date(video.updatedAt).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}` : ""}{video.updatedBy ? ` by ${video.updatedBy}` : ""}
            </div>
          </>
        ) : (
          <div style={{ padding: "2rem 1rem", textAlign: "center", color: "var(--text-muted)", border: "1px dashed var(--border)", borderRadius: 12 }}>No demo video yet. Resellers currently see &quot;Demo video coming soon&quot;.</div>
        )}
        <div style={{ display: "flex", gap: "0.6rem", flexWrap: "wrap", alignItems: "center" }}>
          <input ref={input} type="file" accept="video/mp4,video/webm,video/quicktime,video/x-m4v,video/ogg" hidden onChange={(e) => void choose(e.target.files?.[0])} />
          <button type="button" className="btn btn-primary" disabled={busy} onClick={() => input.current?.click()}>{busy ? "Uploading…" : video ? "Replace video" : "Upload video"}</button>
          {video ? <button type="button" className="btn" disabled={busy} onClick={() => void remove()}>Remove</button> : null}
          <span style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>MP4, WebM or MOV, up to 200 MB.</span>
        </div>
        {problem ? <div role="alert" style={{ color: "var(--danger, #ef4444)", fontSize: "0.82rem" }}>{problem}</div> : null}
      </div>
    </>
  );
}
