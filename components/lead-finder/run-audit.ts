import { AUDITS_CHANGED_EVENT } from "@/components/nav/use-unlock-facts";
import type { FoundBusiness } from "@/lib/lead-finder/search";

export const SAVED_CHANGED_EVENT = "cluvex:saved-leads-changed";

type Auditable = Pick<FoundBusiness, "name" | "website" | "phone" | "rating" | "reviews"> & { city?: string; category?: string; thumbnail?: string };

/** Audit a business right now: no form in between. Returns the new audit's id, or the reason it failed. */
export async function auditBusiness(b: Auditable, leadId?: string | null, savedId?: string, depth: "quick" | "deep" = "quick"): Promise<{ id: string; code?: string } | { error: string; code?: string }> {
  const res = await fetch("/api/ai-audit", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ name: b.name, website: b.website, city: b.city ?? "", category: b.category ?? "", thumbnail: b.thumbnail ?? "", phone: b.phone, rating: b.rating, reviews: b.reviews, leadId: leadId ?? null, savedId, depth }),
  });
  const r = (await res.json().catch(() => ({ ok: false, error: "Something went wrong." }))) as { ok: boolean; id?: string; error?: string; code?: string };
  if (!r.ok || !r.id) return { error: String(r.error ?? "The audit failed."), code: r.code };
  window.dispatchEvent(new Event(AUDITS_CHANGED_EVENT));
  if (savedId) window.dispatchEvent(new Event(SAVED_CHANGED_EVENT));
  return { id: r.id };
}

/** Save found businesses to audit later. Says what happened in one sentence. */
export async function saveForAudit(list: FoundBusiness[]): Promise<{ ok: boolean; message: string }> {
  const res = await fetch("/api/ai-audit/saved", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ businesses: list }) });
  const r = (await res.json().catch(() => null)) as { ok: boolean; error?: string; added?: number; existing?: number; skipped?: number } | null;
  if (!r?.ok) return { ok: false, message: r?.error ?? "Could not save the leads." };
  window.dispatchEvent(new Event(SAVED_CHANGED_EVENT));
  const parts = [`${r.added ?? 0} saved for AI Audit`];
  if (r.existing) parts.push(`${r.existing} already saved`);
  if (r.skipped) parts.push(`${r.skipped} not saved (list is full)`);
  return { ok: true, message: parts.join(", ") + "." };
}
