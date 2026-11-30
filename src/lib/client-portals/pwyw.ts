// "Pay what you want" on a product (Store Studio → Products): the buyer picks their own price inside a range the seller sets.
// Pure rules used by the Studio form, the public shop and the order that charges it, so all three agree. The server re-checks every amount:
// what the browser sends is never trusted.

export interface Pwyw { enabled: boolean; min: number; max: number }

/** The range a buyer may pick from, or null when the product is not pay-what-you-want (switched off, or the range is not usable). */
export function pwywRange(p: Pwyw | null | undefined): { min: number; max: number } | null {
  if (!p || p.enabled !== true) return null;
  const min = Number(p.min);
  const max = Number(p.max);
  return Number.isFinite(min) && Number.isFinite(max) && min >= 1 && max > min ? { min, max } : null;
}

/** Why a range can't be saved, or "" when it can. Switched off is always fine. */
export function pwywError(p: Pwyw | null | undefined): string {
  if (!p || p.enabled !== true) return "";
  const min = Number(p.min);
  const max = Number(p.max);
  if (!(min >= 1)) return "Pay what you want needs a minimum of at least ₹1.";
  if (!(max > min)) return "The maximum must be higher than the minimum.";
  return "";
}

/**
 * What one unit of a product costs on an order. An ordinary product costs its price. A pay-what-you-want product costs the amount the buyer
 * chose, which must be inside the range; when none was sent, its normal price if that is inside the range, else the minimum.
 */
export function pwywPrice(p: Pwyw | null | undefined, price: number, asked: unknown, name = "this item"): { ok: true; price: number } | { ok: false; error: string } {
  const range = pwywRange(p);
  if (!range) return { ok: true, price };
  const wanted = typeof asked === "number" ? asked : asked === undefined || asked === null ? (price >= range.min && price <= range.max ? price : range.min) : Number(asked);
  if (!Number.isFinite(wanted) || wanted < range.min || wanted > range.max) {
    return { ok: false, error: `Choose an amount between ₹${range.min} and ₹${range.max} for ${name}.` };
  }
  return { ok: true, price: Math.round(wanted * 100) / 100 };
}
