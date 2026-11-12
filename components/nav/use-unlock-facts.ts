"use client";

import { useEffect, useState } from "react";
import { usePipelineLeads } from "@/components/pipeline/store";
import type { UnlockFacts } from "@/lib/nav/registry";

export const AUDITS_CHANGED_EVENT = "cluvex:audits-changed";

/** What the agency-track unlock rules are checked against: CRM leads (this browser) and saved AI audits (server). */
export function useUnlockFacts(): UnlockFacts {
  const leads = usePipelineLeads().length;
  const [audits, setAudits] = useState(0);

  useEffect(() => {
    let alive = true;
    const load = () =>
      fetch("/api/ai-audit?count=1", { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then((d: { count?: number } | null) => { if (alive && d && typeof d.count === "number") setAudits(d.count); })
        .catch(() => { /* keep the last known count */ });
    void load();
    window.addEventListener(AUDITS_CHANGED_EVENT, load);
    return () => { alive = false; window.removeEventListener(AUDITS_CHANGED_EVENT, load); };
  }, []);

  return { leads, audits };
}
