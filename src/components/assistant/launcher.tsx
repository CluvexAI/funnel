"use client";

// A small button on every console page that opens the assistant. Hidden on the assistant page itself and on the dashboard,
// which already has the chat at the top. Signed-in admins and resellers only.

import { usePathname } from "next/navigation";
import { useMe } from "@/components/auth/use-me";

export function AssistantLauncher() {
  const path = usePathname();
  const me = useMe();
  if (!me || (me.kind !== "reseller" && me.kind !== "admin")) return null;
  if (path === "/" || path.startsWith("/assistant") || path.startsWith("/control")) return null;
  return (
    <a href="/assistant" aria-label="Open Cluvex AI Assistant" style={{ position: "fixed", right: 18, bottom: 18, zIndex: 50, display: "flex", alignItems: "center", gap: 8, padding: "10px 16px", borderRadius: 999, background: "var(--accent)", color: "#fff", fontSize: 13, fontWeight: 600, textDecoration: "none", boxShadow: "0 6px 20px rgba(0,0,0,0.25)" }}>
      <span aria-hidden>✨</span> Ask the assistant
    </a>
  );
}
