"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { FunnelDoc } from "@/components/builder/model";
import { DocRenderer } from "@/components/builder/renderer";
import { PopupHost } from "@/components/builder/popup-runtime";
import { injectTrackingCode } from "@/components/builder/tracking";
import { VideoWatchContext } from "@/components/builder/video-watch";
import { loadAds, reportAd, type Moment } from "@/lib/tracking/funnel-ads";
import { captureTouch, newEventId } from "@/lib/tracking/client";
import type { PageAds } from "@/lib/websites/funnels/ads";
import { mergeParts, partsOf, percentOf, type Range } from "@/lib/websites/funnels/watch";

/**
 * One page of a published website. The server sends the page's finished HTML (so search engines and AI crawlers that run no JavaScript can read it);
 * this component then takes over in the browser for popups, forms, tracking and moving between pages.
 * `navBase` is "" on the site's own domain and "/site/<name>" on the platform address.
 */
export function PublicSite({ doc, pageId, navBase, viewUrl, watchUrl, ads, adEventUrl }: { /** Where video and button events are repeated from the server. */ adEventUrl?: string; /** The funnel's Pixel and Google tag, on a /site/ address as on a connected domain. */ ads?: PageAds; doc: FunnelDoc; pageId: string; navBase: string; /** Where to report a visit, when the site counts page views. */ viewUrl?: string; /** Where to report video watching, when this page's funnel tracks it. */ watchUrl?: string }) {
  const router = useRouter();
  // The tag of a personal recording link. Taken out of the address before any pixel or analytics code can read it.
  const leadRef = useRef("");
  useEffect(() => {
    const url = new URL(window.location.href);
    const tag = url.searchParams.get("fl");
    try {
      if (tag) window.sessionStorage.setItem("fnl_ref", tag);
      leadRef.current = tag ?? window.sessionStorage.getItem("fnl_ref") ?? "";
    } catch { leadRef.current = tag ?? ""; }
    if (!tag) return;
    url.searchParams.delete("fl");
    window.history.replaceState(window.history.state, "", url);
  }, []);
  // "Ask first": nothing that tracks is loaded until the visitor says yes. Their answer is kept in this browser.
  const [answer, setAnswer] = useState<"" | "yes" | "no" | "ask">("");
  const consentKey = ads?.consent ? `cx_consent:${ads.pixelId}:${ads.googleTagId}` : "";
  useEffect(() => {
    if (!consentKey) return;
    let saved: string | null = null;
    try { saved = window.localStorage.getItem(consentKey); } catch { /* private mode: ask again */ }
    setAnswer(saved === "yes" || saved === "no" ? saved : "ask");
  }, [consentKey]);
  const allowed = !consentKey || answer === "yes";
  const decide = (choice: "yes" | "no") => {
    try { window.localStorage.setItem(consentKey, choice); } catch { /* private mode */ }
    setAnswer(choice);
  };
  // Declared after the effect that takes the personal tag out of the address.
  useEffect(() => { if (ads && allowed) loadAds(ads); }, [ads, allowed]);
  // A form sent from here says whether the visitor agreed, for what the server sends about it.
  useEffect(() => { (window as unknown as { cxAdsAllowed?: boolean }).cxAdsAllowed = allowed; }, [allowed]);
  const fire = useCallback((moment: Moment, eventId = newEventId()) => {
    if (!ads || !allowed) return;
    reportAd(ads, moment, eventId);
    // A lead reaches the server with its form; the rest is repeated from here with the same id.
    const repeat = moment === "demo50" || moment === "demo90" ? ads.events.demo : moment === "offer" && ads.events.offer;
    if (repeat && adEventUrl) void fetch(adEventUrl, { method: "POST", keepalive: true, headers: { "content-type": "application/json" }, body: JSON.stringify({ pageId, moment, eventId, url: window.location.href, attribution: captureTouch() }) }).catch(() => undefined);
  }, [ads, allowed, adEventUrl, pageId]);
  useEffect(() => { fire("view"); }, [fire, pageId]);
  // Every form here sends its lead through sendLead, which announces the id the server-side event carries.
  useEffect(() => {
    const onLead = (e: Event) => fire("lead", (e as CustomEvent<string>).detail);
    window.addEventListener("cx:lead-sent", onLead);
    return () => window.removeEventListener("cx:lead-sent", onLead);
  }, [fire]);
  const tracking = doc.tracking;
  useEffect(() => { if (tracking && allowed) return injectTrackingCode(tracking); }, [tracking, allowed]);

  useEffect(() => { if (viewUrl) void fetch(viewUrl, { method: "POST", keepalive: true, credentials: "omit" }).catch(() => undefined); }, [viewUrl, pageId]);

  const page = doc.pages.find((p) => p.id === pageId) ?? doc.pages[0];
  const shownId = page?.id;
  // What each video's played parts add up to, for the "watched 50% / 90%" events. The server keeps its own count.
  const played = useRef(new Map<string, { parts: string; sent: number }>());
  const report = useCallback((nodeId: string, duration: number, ranges: Range[]) => {
    const key = `${shownId}|${nodeId}`;
    const was = played.current.get(key) ?? { parts: "", sent: 0 };
    const parts = mergeParts(was.parts, partsOf(ranges, duration));
    const percent = percentOf(parts);
    let sent = was.sent;
    for (const mark of [50, 90] as const) if (percent >= mark && sent < mark) { fire(mark === 50 ? "demo50" : "demo90"); sent = mark; }
    played.current.set(key, { parts, sent });
    if (watchUrl) void fetch(watchUrl, { method: "POST", keepalive: true, headers: { "content-type": "application/json" }, body: JSON.stringify({ pageId: shownId, nodeId, duration, ranges, ref: leadRef.current || undefined }) }).catch(() => undefined);
  }, [watchUrl, shownId, fire]);
  const clicked = useRef(new Set<string>());
  const click = useCallback((nodeId: string) => {
    const key = `${shownId}|${nodeId}`;
    if (!clicked.current.has(key)) { clicked.current.add(key); fire("offer"); }
    if (watchUrl) void fetch(watchUrl, { method: "POST", keepalive: true, headers: { "content-type": "application/json" }, body: JSON.stringify({ pageId: shownId, nodeId, click: true, ref: leadRef.current || undefined }) }).catch(() => undefined);
  }, [watchUrl, shownId, fire]);
  const follows = !!watchUrl || !!(ads && (ads.events.demo || ads.events.offer) && (ads.pixelId || ads.googleTagId));
  const watch = useMemo(() => (follows ? { report, click, recorded: !!watchUrl } : null), [follows, report, click, watchUrl]);
  // This page's own code, added on top of the site's and taken away when the visitor moves on.
  const code = page?.code;
  useEffect(() => { if (code && allowed) return injectTrackingCode(code); }, [code, allowed]);
  if (!page) return null;
  const go = (pid: string) => {
    const t = doc.pages.find((p) => p.id === pid);
    if (!t) return;
    router.push(t.id === doc.startPageId ? navBase || "/" : `${navBase}/${t.slug}`);
  };
  return (
    <VideoWatchContext.Provider value={watch}>
      <DocRenderer tree={page.tree} global={doc.global} mode="live" pipelineId={doc.pipelineId} onNavigate={go} />
      <PopupHost popups={page.popups} global={doc.global} mode="live" pipelineId={doc.pipelineId} />
      {consentKey && answer === "ask" ? (
        <div role="dialog" aria-label="Cookie choice" style={{ position: "fixed", left: 12, right: 12, bottom: 12, zIndex: 2147483000, maxWidth: 560, margin: "0 auto", padding: "0.9rem 1rem", borderRadius: 12, background: "#111827", color: "#F9FAFB", boxShadow: "0 10px 30px rgba(0,0,0,0.35)", display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center", fontSize: "0.85rem" }}>
          <span style={{ flex: "1 1 240px" }}>May we use cookies from our advertising partners to measure which ads brought you here?</span>
          <button type="button" onClick={() => decide("no")} style={{ padding: "0.45rem 0.9rem", borderRadius: 8, border: "1px solid #6B7280", background: "transparent", color: "inherit", cursor: "pointer", font: "inherit" }}>Decline</button>
          <button type="button" onClick={() => decide("yes")} style={{ padding: "0.45rem 0.9rem", borderRadius: 8, border: 0, background: "#F9FAFB", color: "#111827", cursor: "pointer", font: "inherit", fontWeight: 700 }}>Accept</button>
        </div>
      ) : null}
    </VideoWatchContext.Provider>
  );
}
