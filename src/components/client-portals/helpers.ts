// Client Portals — shared client helpers: render-safe clock, badges, formatters.

import { useEffect, useState } from "react";

/**
 * Render-safe clock (Cache Components forbids current-time reads during render —
 * see components/reselling/store.ts). Returns null on the prerender pass; feed it
 * into countdown formatting only.
 */
export function useNow(): number | null {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const sample = () => setNow(Date.now());
    const first = window.setTimeout(sample, 0);
    const timer = window.setInterval(sample, 60_000);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(timer);
    };
  }, []);
  return now;
}

export function initialsOf(businessName: string, fallback = "?"): string {
  const parts = (businessName || "").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return fallback;
  return `${parts[0]?.charAt(0) ?? ""}${parts[1]?.charAt(0) ?? ""}`.toUpperCase() || fallback;
}

export interface BadgeSpec {
  label: string;
  className: string;
  title?: string;
}

/** §5.2 badges: DUE · Nd LEFT (amber), FROZEN (red), PAUSED (outline), ACTIVE, ARCHIVED. */
export function badgeFor(displayState: string): BadgeSpec {
  if (displayState.startsWith("due")) {
    const days = displayState.split(":")[1] ?? "0";
    return { label: `DUE · ${days}D LEFT`, className: "badge badge-warning", title: "Payment due — service continues during grace" };
  }
  switch (displayState) {
    case "frozen":
      return { label: "FROZEN", className: "badge badge-danger", title: "Frozen for non-payment — Pay restores instantly" };
    case "paused":
      return { label: "PAUSED", className: "badge badge-warning", title: "Shop shows a maintenance notice" };
    case "archived":
      return { label: "ARCHIVED", className: "badge badge-neutral" };
    case "deleted":
      return { label: "DELETED", className: "badge badge-danger" };
    default:
      return { label: "ACTIVE", className: "badge badge-success" };
  }
}

export function fmtCredits(n: number): string {
  return `${n.toLocaleString("en-IN")} credits`;
}

export function fmtDate(ms: number | null | undefined): string {
  if (ms == null) return "—";
  return new Date(ms).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}

export function fmtDateTime(ms: number | null | undefined): string {
  if (ms == null) return "—";
  return new Date(ms).toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function daysBetween(from: number, to: number): number {
  return Math.ceil((to - from) / 86_400_000);
}

export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

export function statusColor(status: string): string {
  switch (status) {
    case "delivered":
    case "approved":
    case "paid":
      return "#10B981";
    case "queued":
    case "pending":
    case "sent":
      return "#F59E0B";
    case "failed":
    case "rejected":
      return "#F43F5E";
    default:
      return "#6366F1";
  }
}
