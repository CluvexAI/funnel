"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { promptDialog } from "@/components/ui/dialogs";
import type { FunnelGraph, StepType } from "@/lib/websites/funnels/graph";
import { FunnelCanvas, type CanvasPage, type StepAction } from "./funnel-canvas";
import { PublishDialog, type PublishSettings, type PublishState } from "./publish-dialog";
import { WatchViews } from "./watch-views";
import { AdsPanel } from "./ads-panel";
import { AddPageDialog, AddPageMenu, DeleteStepDialog, QrDialog, RelinkDialog, VariantDialog } from "./step-dialogs";

interface Live { base: string; startPageId: string; pages: { id: string; slug: string }[] }
interface Loaded extends PublishState { funnel: { id: string; name: string; rev: number; graph: FunnelGraph }; live: Live | null; site: { id: string; name: string; pages: CanvasPage[] } | null }
type Saving = "saved" | "saving" | "error" | "conflict";

const STATUS: Record<Saving, string> = { saved: "✓ Saved", saving: "Saving…", error: "Not saved", conflict: "Not saved" };

/** Reads the funnel id in the browser, so the page itself needs no request data while it is prerendered. */
export function FunnelRoute() {
  const { id } = useParams<{ id: string }>();
  return <FunnelShell key={String(id)} id={String(id ?? "")} />;
}

export function FunnelShell({ id }: { id: string }) {
  const [data, setData] = useState<Loaded | null | undefined>(undefined);
  const [graph, setGraph] = useState<FunnelGraph | null>(null);
  const [name, setName] = useState("");
  const [tab, setTab] = useState<"builder" | "stats" | "contacts" | "ads">("builder");
  const [saving, setSaving] = useState<Saving>("saved");
  const [notice, setNotice] = useState("");
  const [adding, setAdding] = useState<StepType | null>(null);
  const [acting, setActing] = useState<{ action: "qr" | "delete" | "variant" | "relink"; nodeId: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const working = useRef(false);
  const [publishing, setPublishing] = useState(false);
  const [publishError, setPublishError] = useState("");

  const rev = useRef(0);
  const pending = useRef<FunnelGraph | null>(null);
  const timer = useRef<number | undefined>(undefined);
  // Saves run one at a time, so a slow one can't be overtaken and then refused as a conflict.
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const conflict = useRef(false);

  useEffect(() => {
    let off = false;
    fetch(`/api/websites/funnels/${encodeURIComponent(id)}`, { cache: "no-store" })
      .then(async (r) => (r.ok ? ((await r.json()) as Loaded) : null))
      .then((j) => {
        if (off) return;
        if (j?.funnel) { rev.current = j.funnel.rev; setGraph(j.funnel.graph); setName(j.funnel.name); }
        setData(j?.funnel ? j : null);
      })
      .catch(() => { if (!off) setData(null); });
    return () => { off = true; };
  }, [id]);

  const flush = useCallback(() => {
    window.clearTimeout(timer.current);
    queue.current = queue.current.then(async () => {
      const g = pending.current;
      if (!g || conflict.current) return;
      pending.current = null;
      try {
        const res = await fetch(`/api/websites/funnels/${encodeURIComponent(id)}`, { method: "PUT", keepalive: true, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ graph: g, baseRev: rev.current }) });
        const j = (await res.json().catch(() => ({}))) as { rev?: number; error?: string };
        if (res.ok && typeof j.rev === "number") { rev.current = j.rev; if (!pending.current) setSaving("saved"); return; }
        if (res.status === 409) conflict.current = true;
        setSaving(res.status === 409 ? "conflict" : "error");
        setNotice(j.error ?? "Could not save.");
      } catch { setSaving("error"); setNotice("Could not reach the server."); }
      pending.current ??= g; // keep it for the next try
    });
  }, [id]);

  // Leaving the page sends whatever is still waiting.
  useEffect(() => flush, [flush]);

  const change = useCallback((g: FunnelGraph) => {
    // While a step action is on the server, its answer replaces the graph, so edits made meanwhile would be lost.
    if (working.current) return;
    setGraph(g);
    if (conflict.current) return;
    setNotice("");
    setSaving("saving");
    pending.current = g;
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(flush, 600);
  }, [flush]);

  const rename = async () => {
    const next = (await promptDialog("Rename funnel", name))?.trim();
    if (!next) return;
    const res = await fetch(`/api/websites/funnels/${encodeURIComponent(id)}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: next }) }).catch(() => null);
    if (res?.ok) setName(next);
    else setNotice(((await res?.json().catch(() => null)) as { error?: string } | null)?.error ?? "Could not rename the funnel.");
  };

  /** Create, connect, duplicate or delete a step: the server changes the website's pages and the funnel together. */
  const step = async (body: Record<string, unknown>) => {
    if (working.current) return;
    working.current = true; setBusy(true); setNotice("");
    try {
      flush();
      await queue.current; // send unsaved moves first, so the server works on what is on screen
      if (pending.current || conflict.current) { setNotice("Save the funnel first, then try again."); return; }
      const res = await fetch(`/api/websites/funnels/${encodeURIComponent(id)}/steps`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...body, baseRev: rev.current }) });
      const j = (await res.json().catch(() => ({}))) as { graph?: FunnelGraph; rev?: number; pages?: CanvasPage[]; error?: string };
      if (!res.ok || !j.graph || typeof j.rev !== "number" || !j.pages) { setNotice(j.error ?? "Could not do that."); return; }
      rev.current = j.rev;
      setGraph(j.graph);
      const pages = j.pages;
      setData((d) => (d?.site ? { ...d, site: { ...d.site, pages } } : d));
      setSaving("saved");
    } catch { setNotice("Could not reach the server."); }
    finally { working.current = false; setBusy(false); setAdding(null); setActing(null); }
  };

  /** Rereads what is published. The canvas keeps its own state. */
  const refresh = async () => {
    const res = await fetch(`/api/websites/funnels/${encodeURIComponent(id)}`, { cache: "no-store" });
    if (res.ok) setData((await res.json()) as Loaded);
  };

  /** Waits for unsaved moves, so what gets published is what is on screen. */
  const openPublish = async () => {
    setPublishError("");
    flush();
    await queue.current;
    try { await refresh(); setPublishing(true); } catch { setNotice("Could not reach the server."); }
  };

  const publish = async (method: "POST" | "DELETE", settings?: PublishSettings, live = false) => {
    setBusy(true); setPublishError("");
    try {
      flush();
      await queue.current;
      if (pending.current || conflict.current) { setPublishError("Save the funnel first, then try again."); return; }
      const res = await fetch(`/api/websites/funnels/${encodeURIComponent(id)}/publish`, { method, headers: { "Content-Type": "application/json" }, ...(settings ? { body: JSON.stringify({ ...settings, publish: live }) } : {}) });
      if (!res.ok) { setPublishError(((await res.json().catch(() => null)) as { error?: string } | null)?.error ?? "Could not publish."); return; }
      await refresh();
    } catch { setPublishError("Could not reach the server."); }
    finally { setBusy(false); }
  };

  const act = (action: StepAction, nodeId: string) => {
    if (action === "duplicate") void step({ action, nodeId });
    else setActing({ action, nodeId });
  };

  if (data === undefined) return <p style={{ color: "var(--text-muted)" }}>Loading funnel…</p>;
  if (!data || !graph) return <p>Funnel not found. <Link href="/website-builder?tab=funnels" style={{ color: "var(--accent)" }}>Back to funnels</Link></p>;

  const used = new Set(graph.nodes.flatMap((n) => (n.kind === "page" ? [n.pageId] : [])));
  const free = data.site?.pages.filter((p) => !used.has(p.id)) ?? [];
  const acted = graph.nodes.find((n) => n.id === acting?.nodeId);
  const actedPage = acted?.kind === "page" ? data.site?.pages.find((p) => p.id === acted.pageId) : undefined;
  const actedName = actedPage?.name ?? "Missing page";
  const livePage = data.live?.pages.find((p) => p.id === actedPage?.id);
  // The QR dialog only opens from a click, so window is there.
  const liveUrl = data.live && livePage ? `${new URL(data.live.base, window.location.origin).href}${livePage.id === data.live.startPageId ? "" : `/${livePage.slug}`}` : "";

  return (
    <>
      <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", marginBottom: "0.8rem" }}>
        <Link href="/website-builder?tab=funnels" style={{ fontSize: "0.82rem", color: "var(--text-secondary)", textDecoration: "none" }}>← Funnels</Link>
        <h1 className="page-title" style={{ margin: 0, fontSize: "1.2rem" }}>{name}</h1>
        <button type="button" className="btn btn-ghost" onClick={() => void rename()}>Rename</button>
        <span style={{ fontSize: "0.78rem", color: "var(--text-muted)" }}>{data.site ? data.site.name : "Website deleted"}</span>
        <span role="status" style={{ marginLeft: "auto", fontSize: "0.78rem", color: saving === "saved" || saving === "saving" ? "var(--text-muted)" : "var(--danger, #EF4444)" }}>{STATUS[saving]}</span>
        {data.site ? <Link className="btn btn-secondary" href={`/website-builder/${data.site.id}/editor`}>Edit website</Link> : null}
        {data.site ? <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void openPublish()}>{data.publishedAt ? "Campaign link" : "Publish"}</button> : null}
      </div>

      <div role="tablist" aria-label="Funnel views" style={{ display: "flex", gap: 6, marginBottom: "0.8rem" }}>
        {([["builder", "Builder"], ["stats", "Stats"], ["contacts", "Contacts"], ["ads", "Ads tracking"]] as const).map(([k, text]) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? "btn btn-primary" : "btn btn-secondary"} onClick={() => setTab(k)}>{text}</button>
        ))}
      </div>

      {tab === "stats" || tab === "contacts" ? <WatchViews funnelId={id} view={tab} /> : null}
      {tab === "ads" ? <AdsPanel funnelId={id} /> : null}

      {data.site && tab === "builder" ? (
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginBottom: "0.8rem" }}>
          <AddPageMenu disabled={busy} onPick={setAdding} />
          {busy ? <span role="status" style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>Working…</span> : null}
        </div>
      ) : null}

      {notice ? (
        <p role="alert" style={{ margin: "0 0 0.6rem", fontSize: "0.82rem", color: "var(--danger, #EF4444)" }}>
          {notice} {saving === "conflict" ? <button type="button" className="btn btn-secondary" onClick={() => window.location.reload()}>Reload</button> : null}
          {saving === "error" ? <button type="button" className="btn btn-secondary" onClick={() => { setSaving("saving"); setNotice(""); flush(); }}>Try again</button> : null}
        </p>
      ) : null}

      {tab === "builder" ? <FunnelCanvas graph={graph} pages={data.site?.pages ?? []} siteId={data.site?.id ?? ""} funnelId={data.funnel.id} funnelName={name} onChange={change} onNotice={setNotice} onAction={act} /> : null}

      {publishing ? <PublishDialog state={data} graph={graph} pages={data.site?.pages ?? []} busy={busy} error={publishError} onSave={(settings, live) => void publish("POST", settings, live)} onUnpublish={() => void publish("DELETE")} onClose={() => setPublishing(false)} /> : null}
      {adding ? <AddPageDialog stepType={adding} free={free} busy={busy} onCreate={() => void step({ action: "create", stepType: adding })} onConnect={(pageId) => void step({ action: "connect", stepType: adding, pageId })} onClose={() => setAdding(null)} /> : null}
      {acting?.action === "delete" ? <DeleteStepDialog name={actedName} busy={busy} onDelete={(deletePage) => void step({ action: "delete", nodeId: acting.nodeId, deletePage })} onClose={() => setActing(null)} /> : null}
      {acting?.action === "variant" ? <VariantDialog name={actedName} suggestion={`${actedPage?.slug ?? "page"}-b`} busy={busy} onCreate={(slug) => void step({ action: "variant", nodeId: acting.nodeId, slug })} onClose={() => setActing(null)} /> : null}
      {acting?.action === "relink" ? <RelinkDialog name={actedName} free={free} busy={busy} onPick={(pageId) => void step({ action: "relink", nodeId: acting.nodeId, pageId })} onClose={() => setActing(null)} /> : null}
      {acting?.action === "qr" ? <QrDialog name={actedName} url={liveUrl} onClose={() => setActing(null)} /> : null}
    </>
  );
}
