"use client";

// Pipelines > Publish: which pipelines have a live public page, shared by the pipeline cards and the board header so they always agree. Empty until loaded (the first client render
// never depends on it, so there is no hydration mismatch).

import { useCallback, useEffect, useSyncExternalStore } from "react";

export interface PublishedForm { pipelineId: string; slug: string; published: boolean; submissions: number }

let state: Record<string, PublishedForm> = {};
let loaded = false;
const listeners = new Set<() => void>();
const emit = () => { for (const l of listeners) l(); };

export async function refreshPublished(): Promise<void> {
  try {
    const res = await fetch("/api/crm/forms", { cache: "no-store" });
    const j = (await res.json().catch(() => null)) as { ok?: boolean; forms?: PublishedForm[] } | null;
    if (!res.ok || !j?.ok || !Array.isArray(j.forms)) return;
    state = Object.fromEntries(j.forms.map((f) => [f.pipelineId, f]));
    loaded = true;
    emit();
  } catch { /* the badge stays as it was */ }
}

/** The public pages by pipeline id. Loads once, then follows refreshPublished(). */
export function usePublished(): { forms: Record<string, PublishedForm>; refresh: () => Promise<void> } {
  const forms = useSyncExternalStore(
    useCallback((cb: () => void) => { listeners.add(cb); return () => { listeners.delete(cb); }; }, []),
    () => state,
    () => state,
  );
  useEffect(() => { if (!loaded) void refreshPublished(); }, []);
  return { forms, refresh: refreshPublished };
}
