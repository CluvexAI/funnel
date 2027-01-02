"use client";

import { FUNNEL_PIPELINE_ID } from "@/components/pipeline/types";
import Link from "next/link";
import { useState } from "react";
import { MAX_WEIGHT, startPages, type Campaign } from "@/lib/websites/funnels/campaign";
import type { FunnelGraph } from "@/lib/websites/funnels/graph";
import { Modal } from "../modal";
import type { CanvasPage } from "./funnel-canvas";

export interface PublishState { campaign: Campaign; publishedAt: number | null; unpublishedChanges: boolean; formsUnsaved: boolean; pipelines: { id: string; name: string }[]; pipelineId: string; trackVideo: boolean }
export type PublishSettings = Campaign & { pipelineId?: string; trackVideo?: boolean };

const input: React.CSSProperties = { padding: "0.5rem 0.65rem", borderRadius: 8, border: "1px solid var(--border)", background: "var(--bg-elevated)", color: "var(--text-primary)", font: "inherit" };
const label: React.CSSProperties = { display: "block", fontSize: "0.78rem", fontWeight: 700, marginBottom: 4 };
const hint: React.CSSProperties = { margin: "4px 0 0", fontSize: "0.75rem", color: "var(--text-muted)" };

/** The campaign link, the split test between start pages, and publishing. */
export function PublishDialog({ state, graph, pages, busy, error, onSave, onUnpublish, onClose }: {
  state: PublishState; graph: FunnelGraph; pages: CanvasPage[]; busy: boolean; error: string;
  onSave: (settings: PublishSettings, publish: boolean) => void; onUnpublish: () => void; onClose: () => void;
}) {
  const [slug, setSlug] = useState(state.campaign.slug);
  const [redirect, setRedirect] = useState(state.campaign.redirect);
  const [variants, setVariants] = useState(state.campaign.variants);
  const [copied, setCopied] = useState(false);
  const [pipelineId, setPipelineId] = useState(state.pipelineId);
  const [trackVideo, setTrackVideo] = useState(state.trackVideo);

  const starts = startPages(graph, { slug, redirect, variants });
  const total = starts.reduce((sum, s) => sum + (s.enabled ? s.weight : 0), 0);
  const set = (nodeId: string, patch: { weight?: number; enabled?: boolean }) => {
    const s = starts.find((x) => x.nodeId === nodeId)!;
    setVariants({ ...variants, [nodeId]: { weight: s.weight, enabled: s.enabled, ...patch } });
  };
  // The dialog only opens from a click, so window is there.
  const link = `${window.location.origin}/go/${state.campaign.slug}`;
  // Sent only when changed, so saving other settings never unlinks a pipeline this list doesn't show.
  const settings: PublishSettings = { slug, redirect, variants, ...(pipelineId !== state.pipelineId ? { pipelineId } : {}), trackVideo };

  return (
    <Modal title="Publish and campaign link" onClose={onClose} footer={<>
      {state.publishedAt ? <button type="button" className="btn btn-ghost" disabled={busy} style={{ marginRight: "auto", color: "var(--danger, #EF4444)" }} onClick={onUnpublish}>Turn link off</button> : null}
      <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => onSave(settings, false)}>Save settings</button>
      <button type="button" className="btn btn-primary" disabled={busy || !starts.length} onClick={() => onSave(settings, true)}>{busy ? "Working…" : state.publishedAt ? "Publish changes" : "Publish"}</button>
    </>}>
      <div style={{ display: "grid", gap: 16 }}>
        {error ? <p role="alert" style={{ margin: 0, fontSize: "0.82rem", color: "var(--danger, #EF4444)" }}>{error}</p> : null}

        {state.publishedAt ? (
          <div style={{ padding: "0.7rem 0.8rem", borderRadius: 10, border: "1px solid var(--accent)" }}>
            <span style={label}>Your campaign link is live</span>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
              <a href={link} target="_blank" rel="noreferrer" style={{ color: "var(--accent)", wordBreak: "break-all" }}>{link}</a>
              <button type="button" className="btn btn-secondary" onClick={() => void navigator.clipboard.writeText(link).then(() => setCopied(true)).catch(() => undefined)}>{copied ? "Copied" : "Copy"}</button>
            </div>
            {state.unpublishedChanges ? <p style={hint}>You have changes visitors don&apos;t see yet.</p> : null}
          </div>
        ) : null}

        <div>
          <label htmlFor="fnl-slug" style={label}>Link name</label>
          <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
            <code style={{ fontSize: "0.8rem" }}>/go/</code>
            <input id="fnl-slug" value={slug} maxLength={40} style={{ ...input, flex: 1 }} onChange={(e) => setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "-"))} />
          </div>
        </div>

        <div>
          <span style={label}>Start pages (split test)</span>
          {starts.length ? starts.map((s) => {
            const name = pages.find((p) => p.id === s.pageId)?.name ?? "Missing page";
            return (
              <div key={s.nodeId} style={{ display: "flex", gap: 10, alignItems: "center", padding: "0.4rem 0" }}>
                <label style={{ display: "flex", gap: 6, alignItems: "center", flex: 1, minWidth: 0 }}><input type="checkbox" checked={s.enabled} onChange={(e) => set(s.nodeId, { enabled: e.target.checked })} /> {name}</label>
                <input type="number" aria-label={`Weight for ${name}`} min={0} max={MAX_WEIGHT} value={s.weight} style={{ ...input, width: 80 }} onChange={(e) => set(s.nodeId, { weight: Math.min(MAX_WEIGHT, Math.max(0, Math.round(Number(e.target.value) || 0))) })} />
                <span style={{ width: 46, textAlign: "right", fontSize: "0.8rem", color: "var(--text-muted)" }}>{s.enabled && total ? `${Math.round((s.weight / total) * 100)}%` : "0%"}</span>
              </div>
            );
          }) : <p style={hint}>Connect the campaign box to a page first.</p>}
          {starts.length === 1 ? <p style={hint}>To split test, add a second page and connect the campaign box to it too.</p> : null}
        </div>

        <div>
          <label htmlFor="fnl-redirect" style={label}>Visitors who already sent a form go to (optional)</label>
          <input id="fnl-redirect" value={redirect} placeholder="https://… or /thank-you" style={{ ...input, width: "100%" }} onChange={(e) => setRedirect(e.target.value)} />
        </div>

        <div>
          <label htmlFor="fnl-pipeline" style={label}>Save form leads to</label>
          <select id="fnl-pipeline" value={pipelineId} style={{ ...input, width: "100%" }} onChange={(e) => setPipelineId(e.target.value)}>
            <option value="">No pipeline (leads are not saved)</option>
            {state.pipelines.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          <p style={hint}>Applies to every form on this website, as soon as you save.</p>
          {pipelineId !== FUNNEL_PIPELINE_ID
            ? <button type="button" className="btn-ghost" style={{ fontSize: "0.78rem" }} onClick={() => setPipelineId(FUNNEL_PIPELINE_ID)}>Use the Funnel &amp; Website CRM</button>
            : <p style={hint}>See these leads in the <Link href="/funnel-crm" style={{ color: "var(--accent)" }}>Funnel &amp; Website CRM</Link>.</p>}
        </div>

        <div>
          <label style={{ display: "flex", gap: 6, alignItems: "center", fontSize: "0.82rem", fontWeight: 700 }}><input type="checkbox" checked={trackVideo} onChange={(e) => setTrackVideo(e.target.checked)} /> Track how much of each video leads watch</label>
          <p style={hint}>Works with uploaded videos, YouTube and Vimeo. Visitors see a short notice under each tracked video, and data is kept for 180 days.</p>
        </div>

        {state.formsUnsaved && !pipelineId ? <p role="note" style={{ margin: 0, fontSize: "0.8rem", color: "#F59E0B" }}>⚠ This website isn&apos;t linked to a pipeline, so form submissions are <strong>not saved</strong>. Visitors still move to the next step.</p> : null}
        <p style={hint}>Publishing puts the whole website live, including changes to pages outside this funnel. Pixels and other head or footer code come from the website&apos;s Tracking Code panel.</p>
      </div>
    </Modal>
  );
}
