// Store Studio → Live Preview bridge. The Live Preview is the REAL customer shop (/shop/<slug>) in an iframe,
// so it can never drift from what buyers see. Edits the owner hasn't published yet are sent to the iframe
// as a "draft" and laid over the saved catalogue — the shop then renders exactly as it will after Publish.
// Client-safe: type-only imports, no server code.

import type { ShopCatalog, ShopInquiryForm, ShopItem } from "./shop";
import type { ShopLook } from "./shop-look";

export const STUDIO_DRAFT_MSG = "cluvex-studio-draft";
export const STUDIO_READY_MSG = "cluvex-studio-ready";

/** The parts of the shop the studio can change before publishing. */
export interface StudioDraft {
  businessName: string;
  tagline: string;
  theme: ShopCatalog["theme"];
  /** The Appearance look when the owner is using it; undefined = the shop's standard design. */
  look?: ShopLook;
  contact: Partial<ShopCatalog["contact"]>;
  delivery: Partial<ShopCatalog["delivery"]>;
  payments: Partial<ShopCatalog["payments"]>;
  ordering: ShopCatalog["ordering"];
  about: ShopCatalog["about"];
  inquiry: ShopInquiryForm;
  categories: ShopCatalog["categories"];
  /** Only items that will be live (drafts stay hidden from buyers, exactly like the real shop). */
  items: ShopItem[];
  /** The owner's "Open for orders" switch. */
  openForOrders: boolean;
}

/** Lays an unpublished draft over the saved catalogue. */
export function applyStudioDraft(base: ShopCatalog, d: StudioDraft): ShopCatalog {
  // A shop that is archived / frozen stays unavailable no matter what the owner toggles.
  const availability = base.availability === "unavailable" ? "unavailable" : d.openForOrders ? "open" : "temporarily_closed";
  return {
    ...base,
    businessName: d.businessName,
    tagline: d.tagline,
    theme: d.theme,
    look: d.look,
    contact: { ...base.contact, ...d.contact },
    delivery: { ...base.delivery, ...d.delivery },
    payments: { ...base.payments, ...d.payments },
    ordering: d.ordering,
    about: d.about,
    inquiry: d.inquiry,
    categories: d.categories,
    items: d.items,
    availability,
    open: availability === "open",
  };
}

/** Narrow check for an incoming postMessage payload. */
export function isStudioDraftMessage(data: unknown): data is { type: typeof STUDIO_DRAFT_MSG; draft: StudioDraft } {
  if (!data || typeof data !== "object") return false;
  const m = data as { type?: unknown; draft?: unknown };
  return m.type === STUDIO_DRAFT_MSG && !!m.draft && typeof m.draft === "object" && Array.isArray((m.draft as StudioDraft).items);
}
