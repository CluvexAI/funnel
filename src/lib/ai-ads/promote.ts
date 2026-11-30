// AI Ads — "What Will This Ad Promote?" helper: the Claude AI Employee writes (or sharpens) ad offers for the Instant Ad Builder.
// Claude when ANTHROPIC_API_KEY is set (same convention as lib/ai-audit/narrative.ts); otherwise the built-in idea pool, so
// the builder always works. The key is read server-side only. The model's output is treated as plain text (clamped).
// Imported by browser components: keep server-only code in promote-server.ts.


export type Engine = "claude" | "builtin";

export interface PromoteContext {
  niche: string;
  /** "10% off", "Free trial" … or "" for none. */
  discount: string;
  businessName?: string;
  city?: string;
  website?: string;
}

export const clean = (v: unknown, n: number): string =>
  typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, n) : "";

/** Built-in offer ideas for a niche: five at a time from a pool of proven angles (also the fallback when Claude is unavailable). */
export function builtinOffers(niche: string, discount: string, round = 0): string[] {
  const n = niche || "your business";
  const base = discount && discount !== "none" ? `${discount[0].toUpperCase()}${discount.slice(1)} — ${n}` : `20% Off Your First ${n} Visit`;
  const pool = [
    `${base} 🚀`,
    `Free ${n} Consultation — Book Today 📞`,
    `New Customer Special for ${n} 🎁`,
    `Satisfaction Guaranteed ${n} Service ✅`,
    `Limited-Time ${n} Offer — This Week Only ⏰`,
    `Get Eye-Catching ${n} Results That Convert! 🎯`,
    `Top-Rated ${n} Near You ⭐`,
    `Same-Day ${n} Appointments Available 📅`,
    `Bring a Friend, Both Save on ${n} 🤝`,
    `Upfront Pricing, No Surprises — ${n} 💬`,
    `Seasonal ${n} Special — Spots Filling Fast 🔥`,
    `Meet Your Local ${n} Experts 👋`,
  ];
  const start = (round * 5) % pool.length;
  return Array.from({ length: 5 }, (_, i) => pool[(start + i) % pool.length]);
}
