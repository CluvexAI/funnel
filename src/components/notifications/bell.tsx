"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { useMe } from "@/components/auth/use-me";

export const NOTIFICATIONS_CHANGED_EVENT = "cluvex:notifications-changed";
const POLL_MS = 30_000;

/** The bell in the top bar. Resellers: opens their notifications, with the unread count. Admins: opens the send page. */
export function NotificationBell({ icon }: { icon: ReactNode }) {
  const me = useMe();
  const [unread, setUnread] = useState(0);
  const isReseller = me?.kind === "reseller";

  const refresh = useCallback(async () => {
    try {
      const r = await fetch("/api/notifications?count=1", { cache: "no-store" });
      const d = (await r.json()) as { ok?: boolean; unread?: number };
      if (d.ok) setUnread(d.unread ?? 0);
    } catch { /* keep the last count */ }
  }, []);

  useEffect(() => {
    if (!isReseller) return;
    void refresh();
    const id = setInterval(() => { if (document.visibilityState === "visible") void refresh(); }, POLL_MS);
    window.addEventListener(NOTIFICATIONS_CHANGED_EVENT, refresh);
    return () => { clearInterval(id); window.removeEventListener(NOTIFICATIONS_CHANGED_EVENT, refresh); };
  }, [isReseller, refresh]);

  const href = me?.kind === "admin" ? "/control/notifications" : "/notifications";
  const label = unread > 0 ? `Notifications, ${unread} unread` : "Notifications";
  return (
    <Link href={href} className="btn-ghost" style={{ padding: "0.375rem", position: "relative", display: "inline-flex" }} aria-label={label} title={label} id="notifications-btn">
      {icon}
      {unread > 0 ? (
        <span aria-hidden="true" style={{ position: "absolute", top: "-2px", right: "-2px", minWidth: "15px", height: "15px", padding: "0 4px", borderRadius: "99px", background: "var(--accent)", color: "#fff", fontSize: "0.6rem", fontWeight: 700, display: "flex", alignItems: "center", justifyContent: "center" }}>
          {unread > 9 ? "9+" : unread}
        </span>
      ) : null}
    </Link>
  );
}
