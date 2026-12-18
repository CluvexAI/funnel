"use client";

import { useEffect } from "react";
import { toast } from "@/components/pipeline/ui";

// While an admin has the console open, a small pop-up for each new agent notification at or above the priority they chose (My preferences). Polls every 30 seconds
// while the tab is visible. A notification pops up once per browser (its id is remembered), and stays in the list either way.
const SEEN = "cluvex:agent-popups-seen";
const EVERY_MS = 30_000;

export function AttentionPopups() {
  useEffect(() => {
    let stopped = false;
    const seen = (): string[] => { try { return JSON.parse(localStorage.getItem(SEEN) ?? "[]") as string[]; } catch { return []; } };
    const poll = async () => {
      if (stopped || document.visibilityState !== "visible" || !window.location.pathname.startsWith("/control")) return; // only the admin console, and only while the tab is in view
      try {
        const r = await fetch("/api/control/agent-notifications?popups=1", { cache: "no-store" });
        if (!r.ok) return;
        const j = (await r.json()) as { ok?: boolean; items?: { id: string; agent: string; priority: string; title: string; body: string }[] };
        const known = seen();
        const fresh = (j.items ?? []).filter((n) => !known.includes(n.id));
        for (const n of fresh) toast(`${n.priority === "urgent" ? "Urgent: " : ""}${n.title}${n.body ? ` — ${n.body.slice(0, 120)}` : ""}`, n.priority === "urgent" || n.priority === "high" ? "error" : "info");
        if (fresh.length) localStorage.setItem(SEEN, JSON.stringify([...known, ...fresh.map((n) => n.id)].slice(-200)));
      } catch { /* offline or signed out: try again next time */ }
    };
    void poll();
    const t = setInterval(() => void poll(), EVERY_MS);
    return () => { stopped = true; clearInterval(t); };
  }, []);
  return null;
}
