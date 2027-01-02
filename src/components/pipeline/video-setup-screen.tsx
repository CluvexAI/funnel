"use client";

// Funnel & Website CRM > Video tracking setup: one form per funnel for the demo video, the button that appears at a chosen time, the
// Facebook Pixel and the tracking switch.

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { uploadMedia, VIDEO_ACCEPT } from "@/components/builder/media";
import type { SetupVideo, VideoSetup } from "@/lib/websites/funnels/video-setup";
import { FunnelTabs } from "./funnel-tabs";
import { toast } from "./ui";

interface FunnelRow { id: string; name: string }

const card: React.CSSProperties = { border: "1px solid var(--border)", borderRadius: 16, padding: "1rem 1.1rem", background: "var(--bg-panel)", display: "flex", flexDirection: "column", gap: "0.8rem" };
const label: React.CSSProperties = { display: "flex", flexDirection: "column", gap: 4, fontSize: "0.8rem", fontWeight: 700 };
const hint: React.CSSProperties = { margin: 0, fontSize: "0.74rem", color: "var(--text-muted)", fontWeight: 400 };

async function call<T>(url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, body ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : { cache: "no-store" });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(res.status === 403 ? "Setting up videos needs access to the Website & Funnel Builder." : data.error || "Something went wrong. Try again.");
  return data;
}

const errorText = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong. Try again.");

export function VideoSetupScreen() {
  const [funnels, setFunnels] = useState<FunnelRow[] | null>(null);
  const [funnelId, setFunnelId] = useState("");
  const [setup, setSetup] = useState<VideoSetup | null>(null);
  const [error, setError] = useState("");
  const [version, setVersion] = useState(0);

  useEffect(() => {
    void call<{ funnels: FunnelRow[] }>("/api/websites/funnels")
      .then((d) => { setFunnels(d.funnels); setFunnelId((id) => id || d.funnels[0]?.id || ""); })
      .catch((e) => setError(errorText(e)));
  }, []);

  const load = useCallback((id: string) => {
    void call<VideoSetup>(`/api/websites/funnels/${id}/video-setup`)
      .then((d) => { setSetup(d); setError(""); setVersion((v) => v + 1); })
      .catch((e) => setError(errorText(e)));
  }, []);
  useEffect(() => { if (funnelId) load(funnelId); }, [funnelId, load]);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "0.9rem", maxWidth: 760 }}>
      <div style={{ display: "flex", gap: "0.7rem", alignItems: "center" }}>
        <Link href="/apps" className="btn-ghost" style={{ fontSize: "0.78rem", textDecoration: "none" }}>← Apps</Link>
        <h1 style={{ fontSize: "1.1rem", fontWeight: 800, margin: 0 }}>Funnel &amp; Website CRM</h1>
      </div>
      <FunnelTabs on="setup" />
      {error ? <p role="alert" style={{ margin: 0, fontSize: "0.82rem", color: "#F59E0B" }}>⚠ {error}</p> : null}
      {funnels && !funnels.length ? <p style={hint}>No funnels yet. <Link href="/website-builder" style={{ color: "var(--accent)" }}>Create one in Website &amp; Funnel Builder</Link>, then set its demo video up here.</p> : null}
      {funnels?.length ? (
        <label style={label}>Funnel
          <select className="input" value={funnelId} onChange={(e) => { setSetup(null); setFunnelId(e.target.value); }}>
            {funnels.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
          </select>
        </label>
      ) : null}
      {setup ? <SetupForm key={`${funnelId}:${version}`} funnelId={funnelId} setup={setup} onSaved={() => load(funnelId)} /> : null}
    </div>
  );
}

const blank = (pageId: string, pageName: string): SetupVideo => ({ pageId, pageName, nodeId: "", url: "", offerText: "", offerUrl: "", offerAt: 0 });

export function SetupForm({ funnelId, setup, onSaved }: { funnelId: string; setup: VideoSetup; onSaved: () => void }) {
  // The funnel's videos; a funnel with none offers each page as the place to add one.
  const choices = setup.videos.length ? setup.videos : setup.pages.map((p) => blank(p.id, p.name));
  const first = choices.find((v) => v.url) ?? choices[choices.length - 1] ?? blank("", "");
  const [video, setVideo] = useState(first);
  const [pixelId, setPixelId] = useState(setup.pixelId);
  const [tracking, setTracking] = useState(setup.tracking || !setup.videos.some((v) => v.url));
  const [minutes, setMinutes] = useState(String(Math.floor(first.offerAt / 60)));
  const [seconds, setSeconds] = useState(String(first.offerAt % 60));
  const [busy, setBusy] = useState("");

  const pick = (i: number) => {
    const next = choices[i];
    setVideo(next);
    setMinutes(String(Math.floor(next.offerAt / 60)));
    setSeconds(String(next.offerAt % 60));
  };
  const set = (patch: Partial<SetupVideo>) => setVideo((v) => ({ ...v, ...patch }));

  const send = async (body: object, done: (live: boolean) => string) => {
    setBusy("Saving…");
    try {
      const { live } = await call<{ live: boolean }>(`/api/websites/funnels/${funnelId}/video-setup`, body);
      toast(done(live), "success");
      onSaved();
    } catch (e) {
      toast(errorText(e), "error");
    } finally {
      setBusy("");
    }
  };

  const upload = async (file: File | undefined) => {
    if (!file) return;
    setBusy("Uploading…");
    const out = await uploadMedia("video", file, (p) => setBusy(`Uploading… ${p}%`));
    setBusy("");
    if (out.ok) set({ url: out.url });
    else toast(out.error, "error");
  };

  if (!choices.length) {
    return (
      <div style={card}>
        <p style={{ margin: 0, fontSize: "0.85rem" }}>This funnel has no pages yet.</p>
        <button type="button" className="btn-primary" style={{ alignSelf: "flex-start" }} disabled={!!busy} onClick={() => void send({ createPages: true }, () => "Sign-up and demo pages added. Now paste your video.")}>Create a sign-up page and a demo page</button>
      </div>
    );
  }

  return (
    <form
      style={{ display: "flex", flexDirection: "column", gap: "0.9rem" }}
      onSubmit={(e) => {
        e.preventDefault();
        const offerAt = (Math.max(0, Number(minutes) || 0)) * 60 + Math.max(0, Number(seconds) || 0);
        void send({ pageId: video.pageId, nodeId: video.nodeId, url: video.url, offerText: video.offerText, offerUrl: video.offerUrl, offerAt, pixelId, tracking },
          (live) => (live ? "Saved. It is live now." : "Saved. Publish the funnel to put it live."));
      }}
    >
      <div style={card}>
        <div style={{ display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
          <b>Demo video</b>
          <Link href={`/website-builder/${setup.siteId}/editor?page=${video.pageId}&funnel=${funnelId}`} className="btn-secondary" style={{ fontSize: "0.76rem", textDecoration: "none" }}>Edit page text and colours</Link>
        </div>
        {choices.length > 1 ? (
          <label style={label}>{setup.videos.length ? "Which video" : "Add the video to"}
            <select className="input" value={choices.findIndex((c) => c.pageId === video.pageId && c.nodeId === video.nodeId)} onChange={(e) => pick(Number(e.target.value))}>
              {choices.map((c, i) => <option key={`${c.pageId}:${c.nodeId}`} value={i}>{c.pageName}{c.url ? ` · ${c.url.slice(0, 60)}` : ""}</option>)}
            </select>
          </label>
        ) : <p style={hint}>On the page “{video.pageName}”.</p>}
        <label style={label}>Video link
          <input className="input" value={video.url} required placeholder="Paste a YouTube or Vimeo link" onChange={(e) => set({ url: e.target.value })} />
        </label>
        <label style={label}>Or upload a video file
          <input type="file" accept={VIDEO_ACCEPT} disabled={!!busy} onChange={(e) => void upload(e.target.files?.[0])} />
        </label>
        <p style={hint}>For YouTube, use an Unlisted video with embedding allowed.</p>
      </div>

      <div style={card}>
        <b>Offer button</b>
        <div style={{ display: "flex", gap: "0.8rem", flexWrap: "wrap" }}>
          <label style={{ ...label, flex: "1 1 260px" }}>Button text
            <input className="input" value={video.offerText} maxLength={80} placeholder="Create my free account" onChange={(e) => set({ offerText: e.target.value })} />
          </label>
          <fieldset style={{ ...label, border: "none", padding: 0, margin: 0 }}>
            <legend style={{ padding: 0, marginBottom: 4 }}>Show at (min : sec)</legend>
            <span style={{ display: "flex", gap: 6, alignItems: "center" }}>
              <input className="input" style={{ width: 80 }} type="number" min={0} aria-label="Minutes" value={minutes} onChange={(e) => setMinutes(e.target.value)} />:
              <input className="input" style={{ width: 80 }} type="number" min={0} max={59} aria-label="Seconds" value={seconds} onChange={(e) => setSeconds(e.target.value)} />
            </span>
          </fieldset>
        </div>
        <label style={label}>Button link
          <input className="input" value={video.offerUrl} placeholder="https://your-signup-page.com" onChange={(e) => set({ offerUrl: e.target.value })} />
        </label>
        <p style={hint}>Leave the text empty for no button.</p>
      </div>

      <div style={card}>
        <label style={label}>Facebook Pixel ID (optional)
          <input className="input" inputMode="numeric" value={pixelId} placeholder="123456789012345" onChange={(e) => setPixelId(e.target.value.replace(/\D/g, ""))} />
        </label>
        {setup.handPixel ? <p style={hint}>This website already has a Pixel in its Tracking Code, so leave this empty.</p> : null}
        <label style={{ display: "flex", gap: 8, alignItems: "center", fontSize: "0.82rem", fontWeight: 700 }}>
          <input type="checkbox" checked={tracking} onChange={(e) => setTracking(e.target.checked)} /> Track how much of the video each lead watches
        </label>
        <p style={hint}>Visitors see a short notice under the video. Data is kept for 180 days.</p>
      </div>

      <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
        <button type="submit" className="btn-primary" disabled={!!busy}>Save funnel</button>
        <span role="status" style={hint}>{busy || (setup.published ? "Saving puts these settings live; other unpublished edits stay as they are." : "This website is not published yet.")}</span>
      </div>
    </form>
  );
}
