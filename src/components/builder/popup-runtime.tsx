"use client";

/**
 * Popup runtime — trigger engine + overlay rendering, shared by the builder
 * preview and the published page (plan: editor/runtime parity).
 *
 * Priority: the popup list order decides the z-index hierarchy when two popups
 * would show at the same time (first = highest priority).
 */
import { useEffect, useState, type ReactNode } from "react";
import { type GlobalStyles, type PopupDoc } from "./model";
import { popupWidthCss } from "./popups";
import { DocRenderer } from "./renderer";

/**
 * Wire up popup triggers for a page. Returns a cleanup that removes every
 * listener and pending timer. Each popup fires at most once per wiring.
 */
export function attachPopupTriggers(popups: PopupDoc[], onOpen: (id: string) => void): () => void {
  if (typeof document === "undefined" || typeof window === "undefined") return () => {};
  const cleanups: Array<() => void> = [];

  for (const popup of popups) {
    if (popup.disabled) continue;
    let fired = false;
    const fire = () => {
      if (fired) return;
      fired = true;
      onOpen(popup.id);
    };

    if (popup.trigger === "load") {
      const timer = window.setTimeout(fire, 0);
      cleanups.push(() => window.clearTimeout(timer));
    } else if (popup.trigger === "delay") {
      const timer = window.setTimeout(fire, Math.max(0, popup.delaySeconds) * 1000);
      cleanups.push(() => window.clearTimeout(timer));
    } else if (popup.trigger === "exit") {
      // Exit intent: the pointer leaves the document.
      const onLeave = () => fire();
      document.addEventListener("mouseleave", onLeave);
      cleanups.push(() => document.removeEventListener("mouseleave", onLeave));
    } else if (popup.trigger === "scroll") {
      const onScroll = () => {
        const root = document.documentElement;
        const total = root.scrollHeight - window.innerHeight;
        const depth = total <= 0 ? 100 : (window.scrollY / total) * 100;
        if (depth >= popup.scrollPercent) fire();
      };
      window.addEventListener("scroll", onScroll, { passive: true });
      cleanups.push(() => window.removeEventListener("scroll", onScroll));
    } else if (popup.trigger === "click") {
      const onClick = (event: MouseEvent) => {
        const target = event.target instanceof HTMLElement ? event.target : null;
        const hit = target?.closest?.(`a[href="#popup-${popup.id}"], [data-open-popup="${popup.id}"]`);
        if (hit) {
          event.preventDefault();
          fire();
        }
      };
      document.addEventListener("click", onClick);
      cleanups.push(() => document.removeEventListener("click", onClick));
    }
  }

  return () => {
    for (const cleanup of cleanups) cleanup();
  };
}

/**
 * The popup chrome: dimmed backdrop, centred box with the close button and an
 * optional settings button above the box (editor only).
 */
export function PopupFrame({
  popup,
  zIndex,
  position = "fixed",
  onClose,
  settingsButton,
  children,
}: {
  popup: PopupDoc;
  zIndex?: number;
  /** "absolute" inside a positioned canvas wrapper, "fixed" on live pages. */
  position?: "absolute" | "fixed";
  onClose(): void;
  /** Editor-only "⚙ Popup Settings" pill shown above the box. */
  settingsButton?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={popup.name}
      style={{
        position,
        inset: 0,
        zIndex: zIndex ?? 9000,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 16,
        boxSizing: "border-box",
      }}
    >
      <div
        aria-hidden="true"
        onClick={() => {
          if (popup.closeOnOutside) onClose();
        }}
        style={{
          position: "absolute",
          inset: 0,
          background: popup.overlayColor,
          opacity: popup.overlayOpacity,
          cursor: popup.closeOnOutside ? "pointer" : "default",
        }}
      />
      <div style={{ position: "relative", display: "flex", flexDirection: "column", alignItems: "center", gap: 10, width: popupWidthCss(popup.width), maxWidth: "100%" }}>
        {settingsButton}
        <div
          style={{
            position: "relative",
            width: "100%",
            maxHeight: "82%",
            overflow: "auto",
            background: popup.background,
            padding: popup.padding,
            borderRadius: popup.borderRadius,
            boxShadow: popup.shadow ? "0 30px 80px rgba(0,0,0,0.45)" : "none",
            boxSizing: "border-box",
          }}
        >
          <button
            type="button"
            aria-label={`Close ${popup.name}`}
            onClick={onClose}
            style={{
              position: "absolute",
              top: -12,
              right: -12,
              width: 30,
              height: 30,
              borderRadius: "50%",
              border: "2px solid #fff",
              background: "#16171C",
              color: "#fff",
              fontSize: "0.85rem",
              lineHeight: 1,
              cursor: "pointer",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              zIndex: 2,
            }}
          >
            ✕
          </button>
          {children}
        </div>
      </div>
    </div>
  );
}

/**
 * Renders a page's popups on the published page / builder preview: opens them
 * per their triggers, stacks by priority order, closes per the popup settings.
 */
export function PopupHost({
  popups,
  global,
  mode,
  pipelineId,
  position = "fixed",
}: {
  popups: PopupDoc[];
  global: GlobalStyles;
  mode: "preview" | "live";
  pipelineId?: string | null;
  position?: "absolute" | "fixed";
}) {
  const [opened, setOpened] = useState<{ source: PopupDoc[]; ids: string[] }>({ source: popups, ids: [] });
  // Open popups per their triggers. A new popup list (page switch) starts fresh —
  // derived, so no state reset is needed inside the effect.
  const openIds = opened.source === popups ? opened.ids : [];

  useEffect(() => {
    return attachPopupTriggers(popups, (id) =>
      setOpened((current) => {
        const ids = current.source === popups ? current.ids : [];
        return ids.includes(id) ? current : { source: popups, ids: [...ids, id] };
      }),
    );
  }, [popups]);

  const open = openIds
    .map((id) => popups.find((p) => p.id === id))
    .filter((p): p is PopupDoc => !!p && !p.disabled);
  if (!open.length) return null;

  return (
    <>
      {open.map((popup) => {
        const index = popups.findIndex((p) => p.id === popup.id);
        return (
          <PopupFrame
            key={popup.id}
            popup={popup}
            zIndex={9000 + (popups.length - index)}
            position={position}
            onClose={() => setOpened((current) => ({ source: current.source, ids: current.ids.filter((x) => x !== popup.id) }))}
          >
            <DocRenderer
              tree={popup.tree}
              global={global}
              mode={mode}
              pipelineId={pipelineId}
              canvasBackground={popup.background}
            />
          </PopupFrame>
        );
      })}
    </>
  );
}
