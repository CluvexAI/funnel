"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { installMetaPixels, applyParentContext, beaconOutbox, captureTouch, flushOutbox, inIframe } from "@/lib/tracking/client";

/** Mounted once in the root layout. Records the visitor's ad click / UTMs on every page (so they survive page hops) and re-sends
 *  any lead a previous page could not deliver. Renders nothing; runs after hydration, so it can't affect the first render. */
export function TouchCapture() {
  const pathname = usePathname();
  useEffect(() => {
    captureTouch(/^\/(f|p|embed)(\/|$)/.test(pathname));
    if (pathname.startsWith("/f/")) void installMetaPixels();
    void flushOutbox();
    const online = () => void flushOutbox();
    window.addEventListener("online", online);
    window.addEventListener("pagehide", beaconOutbox);
    // Embedded form: ask the parent page (public/t/embed.js) for its URL / UTMs / click ids, and report our height so it can resize the frame.
    const onMessage = (e: MessageEvent) => {
      if (e.source !== window.parent || !e.data || e.data.type !== "cx:init") return;
      applyParentContext(e.data.ctx);
    };
    let ro: ResizeObserver | undefined;
    if (inIframe()) {
      window.addEventListener("message", onMessage);
      window.parent.postMessage({ type: "cx:ready" }, "*");
      ro = new ResizeObserver(() => window.parent.postMessage({ type: "cx:height", height: Math.ceil(document.documentElement.scrollHeight) }, "*"));
      ro.observe(document.documentElement);
    }
    return () => {
      window.removeEventListener("message", onMessage);
      ro?.disconnect(); window.removeEventListener("online", online); window.removeEventListener("pagehide", beaconOutbox); };
  }, [pathname]);
  return null;
}
