"use client";

// Store Studio — visual storefront & WhatsApp store designer for Owner Dashboard.
// Features:
// - One source of truth for Products panel and Live Preview.
// - AI Product Agent with structured generation, validation, and review drawer.
// - Manual Add/Edit Product form with WhatsApp order link integration.
// - ProductCard matching Target (Image 1): stacked Bestseller & % OFF badges, share button,
//   REGULAR PRICE boxed container, strike-through, serif category headings, warm gradient background.
// - No mojibake encoding bugs (sanitizes corrupted strings).
// - No stray letter prefixes on category chips.
// - Fully responsive phone frame with clean overflow and spacing.

import { useEffect, useMemo, useRef, useState } from "react";
import { confirmDialog, toast } from "@/components/pipeline/ui";
import { IMAGE_ACCEPT, uploadMedia } from "@/components/builder/media";
import {
  backgroundAnimation,
  backgroundMotionCss,
  CUSTOM_BACKGROUND_PREFIX,
  makeCustomBackground,
  resolveStoreBackground,
  STORE_BACKGROUNDS,
  TEMPLATE_BACKGROUND,
} from "@/lib/client-portals/backgrounds";
import {
  APPEARANCE_SCHEMA_VERSION,
  DEFAULT_APPEARANCE,
  FINISHES,
  FONTS,
  googleFontsHref,
  LAYOUTS,
  PALETTES,
  resolveAppearance,
  surpriseLook,
  type StoreAppearance,
} from "@/lib/client-portals/appearance";
import { patchWorkspace, fetchGoogleReviews, googleReviewsAction, appApkUrl, createShopPaymentLink, type BusinessMatch, type GoogleReviewItem, type GoogleReviewsState, type WorkspaceResponse } from "./api";
import { AiContentAgentModal, type AiContentResult } from "./ai-content-modal";
import { MobileAppPanel } from "./mobile-app-panel";
import { GoogleReviewFlow } from "./google-review-flow";
import { InstallGuide, promptInstall, useInstallState } from "./pwa-install";
import {
  classifyIndustry,
  describeProduct,
  generateCatalogFromPrompt,
  imageForProduct,
  inferProductType,
  INDUSTRY_LABEL,
  type AiGeneratedProduct,
  type IndustryId,
} from "@/lib/client-portals/ai-products";
import {
  STORE_TEMPLATES,
  STORE_TEMPLATE_CATEGORIES,
  storeHeadingFontStack,
  storeTemplateById,
  type StoreTemplate,
} from "@/lib/client-portals/store-templates";
import type { PortalProduct, PortalCategory, InquiryField } from "@/lib/client-portals/types";
import type { AppearanceLayout, AppearancePalette } from "@/lib/client-portals/appearance";

type Workspace = WorkspaceResponse["workspace"];

/** A row in the AI draft review drawer (AI Product Agent output, plan §3). */
type AiDraftItem = {
  id: string;
  name: string;
  description: string;
  categoryName: string;
  type: "menu_item" | "service" | "digital" | "physical";
  price: number;
  compareAtPrice: number | null;
  badges: string[];
  imageUrl: string;
  suggested: boolean;
  confidence?: number;
  approved: boolean;
};

export type AccordionKey =
  | "storefront"
  | "products"
  | "sell"
  | "appearance"
  | "marketing"
  | "checkout"
  | "payment"
  | "insights"
  | "ai";

const ACCENTS = [
  { name: "Orange", color: "#F97316" },
  { name: "Amber", color: "#F59E0B" },
  { name: "Purple", color: "#8B5CF6" },
  { name: "Pink", color: "#EC4899" },
  { name: "Red", color: "#EF4444" },
  { name: "Green", color: "#22C55E" },
  { name: "Teal", color: "#14B8A6" },
  { name: "Blue", color: "#3B82F6" },
  { name: "Violet", color: "#A855F7" },
  { name: "Dark", color: "#18181B" },
];

// Template looks come from the generated gallery in
// lib/client-portals/store-templates.ts (105 curated gradient looks).
const TEMPLATES = STORE_TEMPLATES;

// Human labels for the suggestion chips in the Add Product popup.
const TYPE_LABEL: Record<AiGeneratedProduct["type"], string> = {
  menu_item: "Food item",
  service: "Service",
  physical: "Product",
  digital: "Digital",
};

// Default enquiry-form fields (Sell / Inquiry → Form fields). The product name
// is always included automatically and is not part of this list.
const DEFAULT_INQUIRY_FIELDS: InquiryField[] = [
  { id: "name", label: "Name", type: "name", required: true, enabled: true },
  { id: "phone", label: "Phone", type: "phone", required: true, enabled: true },
  { id: "email", label: "Email", type: "email", required: false, enabled: true },
  { id: "date", label: "Preferred date", type: "date", required: false, enabled: true },
];

// Small hints under each Form-fields row (Sell / Inquiry).
const INQUIRY_FIELD_HINT: Record<InquiryField["type"], string> = {
  name: "Name",
  phone: "Phone",
  email: "Email",
  date: "Preferred date",
  text: "Short text",
  textarea: "Long text",
};

// Glyphs for the Form-fields rows.
const INQUIRY_FIELD_ICON: Record<InquiryField["type"], string> = {
  name: "👤",
  phone: "📞",
  email: "✉️",
  date: "📅",
  text: "🔤",
  textarea: "📝",
};

// Clean encoding utility to remove UTF-8 mojibake
function cleanText(str?: string | null): string {
  if (!str) return "";
  return str
    .replace(/â€”/g, " · ")
    .replace(/â€“/g, " - ")
    .replace(/â€\x9d/g, '"')
    .replace(/â€\x9c/g, '"')
    .replace(/â€™/g, "'")
    .replace(/Â/g, "")
    .trim();
}

/** Compare category names loosely ("Growth Packages" ≈ "growth packages"). */
function normaliseCategory(s: string): string {
  return s.trim().toLowerCase().replace(/[^a-z0-9]+/g, "");
}

/**
 * Second-chance category match, by product type: a `service` item belongs in a
 * portal category literally named "Services"/"Packages" etc. Only applies when
 * no name match exists, and only to full category names — so "Audits &
 * Strategy" lands in an existing "Services" instead of minting a new category
 * per package, while food keeps its own starter/dessert groupings.
 */
const TYPE_CATEGORY_HINT: Partial<Record<AiGeneratedProduct["type"], RegExp>> = {
  service: /^(services?|consulting|consult|packages?|solutions|offers?|plans?|memberships?)$/i,
  physical: /^(products?|goods?|items?|shop|store|collections?|catalogue|catalog)$/i,
  digital: /^(digital|downloads?|ebooks?|courses?|licenses?|gift ?cards?)$/i,
};

export function StoreStudio({
  workspace,
  onBack,
  onChanged,
}: {
  workspace: Workspace;
  onBack: () => void;
  onChanged: (next: Workspace | null) => void;
}) {
  const [openSection, setOpenSection] = useState<AccordionKey>("storefront");
  const [busy, setBusy] = useState(false);

  // Storefront settings state
  // Store name is editable in the Storefront panel and drives every preview label.
  const [storeName, setStoreName] = useState(
    cleanText(workspace.portal.businessName) || "Tadka Family"
  );
  const businessName = cleanText(storeName) || "Tadka Family";
  const [tagline, setTagline] = useState(
    cleanText(workspace.settings?.branding.tagline) ||
      "Homestyle Flavours, Kalyan's Heart"
  );
  const [aboutStory, setAboutStory] = useState(
    workspace.settings?.content?.story ||
      `${businessName} brings homely flavours with recipes passed down through generations. We source fresh ingredients and serve hearty portions perfect for family gatherings.`
  );
  // AI Content Agent media & chips (settings.content): generated by the agent,
  // editable in the studio, persisted with the rest of the store.
  const [contentHighlights, setContentHighlights] = useState<string[]>(
    workspace.settings?.content?.highlights ?? [],
  );
  const [coverImageUrl, setCoverImageUrl] = useState(
    workspace.settings?.content?.coverImageUrl || "",
  );
  const [videoUrl, setVideoUrl] = useState(workspace.settings?.content?.videoUrl || "");
  const [aiContentOpen, setAiContentOpen] = useState(false);
  const [phone, setPhone] = useState(
    workspace.portal.contact?.phone || "+91 98765 43210"
  );
  const [city, setCity] = useState(
    workspace.portal.address?.city || "Kalyan"
  );
  const [address, setAddress] = useState(
    workspace.portal.address?.address || "Main Market Street"
  );

  // ── Storefront panel state (Brand Setup, Hero, Catalogue, Status, Slug, Policies)
  const [logoUrl, setLogoUrl] = useState(workspace.settings?.branding.logoUrl ?? "");
  const [logoUploading, setLogoUploading] = useState(false);
  const [coverUploading, setCoverUploading] = useState(false);
  const storefrontSettings = workspace.settings?.storefront;
  const [heroHeading, setHeroHeading] = useState(
    storefrontSettings?.heroHeading || "Shop Our Digital Products"
  );
  const [heroSubheading, setHeroSubheading] = useState(
    storefrontSettings?.heroSubheading ||
      "Simple digital tools, templates, and software, ready to deploy."
  );
  const [catalogueImages, setCatalogueImages] = useState<string[]>(
    storefrontSettings?.catalogueImages ?? [],
  );
  const [catalogueIndex, setCatalogueIndex] = useState(0);
  const [catalogueUploading, setCatalogueUploading] = useState(false);
  const [openForOrders, setOpenForOrders] = useState(
    storefrontSettings?.openForOrders ?? true,
  );
  const [whatsappNumber, setWhatsappNumber] = useState(
    storefrontSettings?.whatsapp || workspace.whatsapp?.waNumber || "",
  );
  const [email, setEmail] = useState(workspace.portal.contact?.email || "");
  const [refundPolicy, setRefundPolicy] = useState(storefrontSettings?.policies?.refund || "");
  const [termsPolicy, setTermsPolicy] = useState(storefrontSettings?.policies?.terms || "");
  const [privacyPolicy, setPrivacyPolicy] = useState(storefrontSettings?.policies?.privacy || "");
  const [slugValue, setSlugValue] = useState(workspace.portal.slug);
  // Live preview device (plan §6): Laptop ≈ 1280px, Mobile ≈ 390px, scaled to fit.
  const [previewDevice, setPreviewDevice] = useState<"mobile" | "laptop">("mobile");

  // Appearance state — one design-token object drives the preview (plan §2).
  const [appearance, setAppearance] = useState<StoreAppearance>(
    () =>
      workspace.settings?.appearance ?? {
        ...DEFAULT_APPEARANCE,
        // Stores saved before the appearance system keep their branding choices.
        accent: workspace.settings?.branding.primary ?? "template",
        background: workspace.settings?.branding.background ?? "template",
      },
  );
  // Selected template look (persisted in settings.branding.templateKey).
  const [selectedTemplate, setSelectedTemplate] = useState(
    workspace.settings?.branding.templateKey || STORE_TEMPLATES[0].id
  );
  // Effective accent colour: "template" follows the selected store template.
  const accentColor =
    appearance.accent === "template"
      ? storeTemplateById(selectedTemplate)?.primary ?? "#F97316"
      : appearance.accent;
  const setAccent = (hex: string) => setAppearance((a) => ({ ...a, accent: hex }));
  // Autosave, revert and undo for the Appearance panel (plan §4).
  const [appearanceStatus, setAppearanceStatus] = useState<"saved" | "saving" | "unsaved">("saved");
  const lastSavedAppearance = useRef<StoreAppearance>(appearance);
  const [undoAppearance, setUndoAppearance] = useState<StoreAppearance | null>(null);
  // Palette group disclosure (lazy-render the big grids — plan §4).
  const [openPalettes, setOpenPalettes] = useState<Record<string, boolean>>({ preset: true });

  // ── Appearance gallery controls (Store Studio appearance plan §5) ───────
  // Hover a template card: temporarily preview it in the live preview
  // (debounced 150 ms) without committing the selection.
  const [hoveredTemplate, setHoveredTemplate] = useState<string | null>(null);
  const [hoverTimer, setHoverTimer] = useState<ReturnType<typeof setTimeout> | null>(null);
  // Gallery filters: tone (light/dark) + niche category.
  const [templateTone, setTemplateTone] = useState<"all" | "light" | "dark">("all");
  const [templateCategory, setTemplateCategory] = useState<string>("all");
  // Surprise me: per-choice locks + recent look history (anti-repeat).
  const [lockTemplate, setLockTemplate] = useState(false);
  const [lockColor, setLockColor] = useState(false);
  const [lockBackground, setLockBackground] = useState(false);
  const [lookHistory, setLookHistory] = useState<string[]>([]);
  // Exact accent colour: "+ Custom" panel + hex entry + recent palette.
  const [customAccentOpen, setCustomAccentOpen] = useState(false);
  const [customAccentHex, setCustomAccentHex] = useState("#7C3AED");
  const [recentAccents, setRecentAccents] = useState<string[]>([]);

  // Marketing state
  const [slidingOfferEnabled, setSlidingOfferEnabled] = useState(true);
  const [slidingOfferText, setSlidingOfferText] = useState(
    "20% OFF on Special Dishes"
  );
  const [popupEnabled, setPopupEnabled] = useState(false);
  const [popupHeading, setPopupHeading] = useState("Flat ₹100 OFF First Order");

  // Sell & Checkout state — ordering mode persists (settings.ordering), so the
  // studio preview and the public shop stay in lockstep after Save & Publish.
  const [sellMode, setSellMode] = useState<"instant" | "inquiry">(
    workspace.settings?.ordering?.mode ?? "instant",
  );
  const [whatsappOrderEnabled, setWhatsappOrderEnabled] = useState(
    workspace.settings?.ordering?.whatsappOneTap ?? true,
  );
  // Sell / Inquiry — enquiry form designer (settings.inquiry).
  const inquiryCfg = workspace.settings?.inquiry;
  const [inqButtonLabel, setInqButtonLabel] = useState(inquiryCfg?.buttonLabel || "Inquire");
  const [inqFormTitle, setInqFormTitle] = useState(inquiryCfg?.formTitle || "Send an enquiry");
  const [inqFormSubtitle, setInqFormSubtitle] = useState(
    inquiryCfg?.formSubtitle || "Fill in your details and we'll get back to you shortly.",
  );
  const [inqSubmitLabel, setInqSubmitLabel] = useState(inquiryCfg?.submitLabel || "Send enquiry");
  const [inqSuccessMessage, setInqSuccessMessage] = useState(
    inquiryCfg?.successMessage || "Thanks! We've received your enquiry and will be in touch soon.",
  );
  const [inqFields, setInqFields] = useState<InquiryField[]>(
    inquiryCfg?.fields ?? DEFAULT_INQUIRY_FIELDS,
  );
  const [editingFieldId, setEditingFieldId] = useState<string | null>(null);
  // Preview enquiry form (Inquiry mode → "Inquire" on a product card).
  const [inquiryProduct, setInquiryProduct] = useState<PortalProduct | null>(null);
  const [inquiryValues, setInquiryValues] = useState<Record<string, string>>({});
  const [inquirySent, setInquirySent] = useState(false);
  const [deliveryFee, setDeliveryFee] = useState(
    String(workspace.settings?.delivery.fee ?? 40)
  );
  const [minOrder, setMinOrder] = useState(
    String(workspace.settings?.delivery.minOrder ?? 199)
  );
  // Payment state (Store Studio → Payment): methods + gateway setup.
  const [upiEnabled, setUpiEnabled] = useState(workspace.settings?.payments.upi ?? true);
  const [upiId, setUpiId] = useState(workspace.settings?.payments.upiId || "");
  const [cardEnabled, setCardEnabled] = useState(workspace.settings?.payments.card ?? false);
  const [payLinksEnabled, setPayLinksEnabled] = useState(
    workspace.settings?.payments.links ?? true,
  );
  const [codEnabled, setCodEnabled] = useState(
    workspace.settings?.payments.cod ?? true
  );
  const [payGateway, setPayGateway] = useState<"none" | "razorpay" | "stripe">(
    workspace.settings?.payments.gateway ?? "none",
  );
  const [razorpayKeyId, setRazorpayKeyId] = useState(
    workspace.settings?.payments.razorpayKeyId || "",
  );
  const [razorpayKeySecret, setRazorpayKeySecret] = useState(
    workspace.settings?.payments.razorpayKeySecret || "",
  );
  const [stripePublishableKey, setStripePublishableKey] = useState(
    workspace.settings?.payments.stripePublishableKey || "",
  );
  const [stripeSecretKey, setStripeSecretKey] = useState(
    workspace.settings?.payments.stripeSecretKey || "",
  );

  // Reviews state
  const [googleReviewsEnabled, setGoogleReviewsEnabled] = useState(true);
  const [ratingScore, setRatingScore] = useState("4.9");
  const [reviewCount, setReviewCount] = useState("128");
  // ── Google Business Profile connection (Reviews → Connect) ────────────────
  // Google has no API that posts reviews; the connection READS the listing's
  // reviews and the widget keeps only the 5-star ones. "Write a review" opens
  // Google's own review dialog for the connected Place ID.
  const [gbState, setGbState] = useState<GoogleReviewsState | null>(
    workspace.settings?.googleBusiness
      ? { ok: true, connected: true, business: workspace.settings.googleBusiness, writeReviewUrl: null }
      : null,
  );
  const [gbDialogOpen, setGbDialogOpen] = useState(false);
  const [reviewFlowOpen, setReviewFlowOpen] = useState(false);
  const [installGuideOpen, setInstallGuideOpen] = useState(false);
  const installState = useInstallState();

  async function onInstallApp() {
    // Install funnel analytics (plan §4) — fire and forget.
    void fetch("/api/app-events", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ slug: workspace.portal.slug, event: "install_click", source: "preview" }),
    }).catch(() => undefined);
    if (installState.installed) {
      toast("The app is already installed on this device.", "info");
      return;
    }
    // Browser's own "Install app" dialog (laptop + Android); otherwise a guide.
    const result = await promptInstall();
    if (result === "accepted") toast("Installing app…", "success");
    else if (result === "unavailable") setInstallGuideOpen(true);
  }
  const [gbLoading, setGbLoading] = useState(false);

  // Load the connected listing's 5-star reviews once on mount (and whenever a
  // connection appears from a fresh workspace).
  useEffect(() => {
    if (!workspace.settings?.googleBusiness) return;
    let cancelled = false;
    setGbLoading(true);
    fetchGoogleReviews(workspace.portal.slug)
      .then((state) => {
        if (!cancelled) setGbState(state);
      })
      .catch(() => {
        /* keep the cached business; the card falls back to manual rating */
      })
      .finally(() => {
        if (!cancelled) setGbLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- run once per connection
  }, [workspace.portal.slug, Boolean(workspace.settings?.googleBusiness)]);

  // SEO state
  const [seoTitle, setSeoTitle] = useState(`${businessName} — Order Online`);
  const [seoDescription, setSeoDescription] = useState(
    `Order directly from ${businessName}. Fresh, authentic dishes delivered fast.`
  );

  // ── Real Products & Categories State (Single Source of Truth) ─────────────
  const [products, setProducts] = useState<PortalProduct[]>(workspace.products);
  const [categories, setCategories] = useState<PortalCategory[]>(workspace.categories);
  const [selectedCategory, setSelectedCategory] = useState<string>("All");

  // Modals & Drawers state
  const [manualAddOpen, setManualAddOpen] = useState(false);
  // Add Product ▸ suggested products/services popup (open for new items only).
  const [suggestOpen, setSuggestOpen] = useState(true);
  const [editingProductId, setEditingProductId] = useState<string | null>(null);
  const [aiModalOpen, setAiModalOpen] = useState(false);
  const [aiDrafts, setAiDrafts] = useState<AiDraftItem[]>([]);
  const [aiDrawerOpen, setAiDrawerOpen] = useState(false);

  // ── Preview Cart (WhatsApp order: item list, qty, total + buyer contact)
  // The buyer gives their name, WhatsApp number and phone at order time (§4).
  const [previewCart, setPreviewCart] = useState<Record<string, number>>({});
  const [cartSheetOpen, setCartSheetOpen] = useState(false);
  const [customerName, setCustomerName] = useState("");
  const [customerWhatsApp, setCustomerWhatsApp] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");

  // Manual Form State
  const [formName, setFormName] = useState("");
  const [formDesc, setFormDesc] = useState("");
  const [formCatId, setFormCatId] = useState("");
  const [newCatName, setNewCatName] = useState("");
  const [formPrice, setFormPrice] = useState("");
  const [formComparePrice, setFormComparePrice] = useState("");
  const [formType, setFormType] = useState<"menu_item" | "service" | "digital" | "physical">("menu_item");
  const [formBadge, setFormBadge] = useState<string>("bestseller");
  // Photo: starts as a type-appropriate placeholder and then follows the typed
  // product name (imageForProduct) until the owner sets one deliberately —
  // upload, direct edit or picking a suggestion all mark it "touched".
  const [formImageTouched, setFormImageTouched] = useState(false);
  const [formImageUrl, setFormImageUrl] = useState(() => imageForProduct("", "menu_item"));
  const [formAvailable, setFormAvailable] = useState(true);
  const [formUploading, setFormUploading] = useState(false);
  const [formUploadPct, setFormUploadPct] = useState(0);
  // Inline product editor extras: extra photos, YouTube video and
  // "Pay what you want" pricing (Store Studio → Products → editor card).
  const [formImages, setFormImages] = useState<string[]>([]);
  const [formVideoUrl, setFormVideoUrl] = useState("");
  const [formVideoInput, setFormVideoInput] = useState("");
  const [formPayWhatYouWant, setFormPayWhatYouWant] = useState(false);
  const [formPwYWMin, setFormPwYWMin] = useState("");
  const [formPwYWMax, setFormPwYWMax] = useState("");
  // Categories manager (Store Studio → Products → Categories).
  const [editingCatId, setEditingCatId] = useState<string | null>(null);
  const [editingCatName, setEditingCatName] = useState("");
  const [dragCatId, setDragCatId] = useState<string | null>(null);

  // Keep panel & preview in lockstep with the workspace (single source of truth).
  // Adjust state during render when the workspace prop changes — the sanctioned
  // alternative to a synchronous setState inside an effect.
  const [syncedWorkspace, setSyncedWorkspace] = useState(workspace);
  if (syncedWorkspace !== workspace) {
    setSyncedWorkspace(workspace);
    setProducts(workspace.products);
    setCategories(workspace.categories);
  }

  // Preview chrome (cover, headings, empty state) follows what the store actually sells:
  // restaurants get menu copy, agencies/services get package copy, retail gets products copy.
  const previewKind = useMemo<"restaurant" | "services" | "retail">(() => {
    if (products.length > 0) {
      // Template-seeded products predate the `type` column — infer from the
      // name so a store of "Monthly Retainer"-style services is not mistaken
      // for a restaurant just because the type was never saved.
      const tally: Record<string, number> = {};
      for (const p of products) {
        const t: string = p.type ?? inferProductType(p.name);
        tally[t] = (tally[t] ?? 0) + 1;
      }
      const dominant = Object.entries(tally).sort((a, b) => b[1] - a[1])[0]?.[0];
      if (dominant === "menu_item") return "restaurant";
      if (dominant === "service") return "services";
      return "retail";
    }
    const niche = (workspace.portal.niche || "").toLowerCase();
    return /restaurant|food|cafe|bakery|kitchen|dhaba|bistro|eatery/.test(niche)
      ? "restaurant"
      : "services";
  }, [products, workspace.portal.niche]);

  // ── Preview cart helpers (WhatsApp one-tap order message) ────────────────
  function linesFromCart(cart: Record<string, number>) {
    const lines: { product: PortalProduct; qty: number }[] = [];
    for (const [id, qty] of Object.entries(cart)) {
      const product = products.find((p) => p.id === id);
      if (product && qty > 0) lines.push({ product, qty });
    }
    return lines;
  }

  const cartLines = linesFromCart(previewCart);
  const cartCount = cartLines.reduce((n, l) => n + l.qty, 0);
  const cartTotal = cartLines.reduce((sum, l) => sum + l.product.price * l.qty, 0);

  /**
   * Buyer contact block for the pre-filled wa.me body: name, WhatsApp number
   * and phone. The two numbers are only appended once entered, so a partially
   * filled form never sends blank "WhatsApp:" lines.
   */
  function customerDetails(): string[] {
    return [
      `Name: ${customerName.trim() || "Guest"}`,
      customerWhatsApp.trim() ? `WhatsApp: ${customerWhatsApp.trim()}` : "",
      customerPhone.trim() ? `Phone: ${customerPhone.trim()}` : "",
    ].filter(Boolean);
  }

  /** Minimum contact info before we can hand an order to the business. */
  function hasCustomerDetails(): boolean {
    return customerName.trim().length > 0 && customerPhone.trim().length > 0;
  }

  /**
   * Checkout payment link for the pre-filled WhatsApp message (Store Studio →
   * Payment): hosted gateway link when configured, else the UPI deep link.
   * Returns null when the store has neither (or the lookup fails).
   */
  async function fetchPreviewPaymentLink(total: number): Promise<string | null> {
    if (total <= 0) return null;
    try {
      const link = await createShopPaymentLink(workspace.portal.slug, {
        amount: total,
        note: `${businessName} order`,
      });
      return link.method === "shop" ? null : link.url;
    } catch {
      return null;
    }
  }

  /**
   * Pre-filled wa.me body: item list, quantities, total and buyer contact (plan §4).
   * WhatsApp Inquiry sends an enquiry; Instant Cart sends an order and — when
   * payment links are on — carries the checkout payment link ("Pay ₹X here:").
   */
  function buildOrderMessage(
    lines: { product: PortalProduct; qty: number }[],
    paymentLink?: string,
  ): string {
    const items = lines.map(
      (l, i) => `${i + 1}. ${l.qty}x ${l.product.name} — ₹${l.product.price * l.qty}`,
    );
    const total = lines.reduce((sum, l) => sum + l.product.price * l.qty, 0);
    return [
      `Hi ${businessName}! I'd like to ${sellMode === "inquiry" ? "enquire about" : "place an order"}:`,
      "",
      ...items,
      "",
      `Total: ₹${total}`,
      ...(paymentLink ? ["", `Pay ₹${total} here: ${paymentLink}`] : []),
      ...customerDetails(),
    ].join("\n");
  }

  function openWhatsApp(message: string) {
    if (!phone) return;
    window.open(
      `https://wa.me/${phone.replace(/\D/g, "")}?text=${encodeURIComponent(message)}`,
      "_blank",
    );
  }

  /**
   * Send the cart on WhatsApp — Instant Cart appends the payment link first so
   * the buyer can pay straight from the message (Payment → WhatsApp links).
   */
  async function sendOrderOnWhatsApp(
    lines: { product: PortalProduct; qty: number }[],
  ): Promise<void> {
    const total = lines.reduce((sum, l) => sum + l.product.price * l.qty, 0);
    const paymentLink =
      sellMode === "instant" && payLinksEnabled ? await fetchPreviewPaymentLink(total) : null;
    openWhatsApp(buildOrderMessage(lines, paymentLink ?? undefined));
  }

  /** "Tap to add" on a preview card: bump qty, then WhatsApp order or local bag. */
  function addToPreviewCart(product: PortalProduct) {
    const next = { ...previewCart, [product.id]: (previewCart[product.id] ?? 0) + 1 };
    setPreviewCart(next);
    if (whatsappOrderEnabled && phone) {
      // Order-time details first: the one-tap wa.me shortcut only fires once the
      // buyer has given us their name and phone. Until then open the cart sheet,
      // which is where they enter name / WhatsApp number / phone before sending.
      if (!hasCustomerDetails()) {
        setCartSheetOpen(true);
        return;
      }
      void sendOrderOnWhatsApp(linesFromCart(next));
    } else {
      toast(`Added 1x ${product.name} to bag!`, "success");
    }
  }


  // Toggle accordion
  function toggle(key: AccordionKey) {
    setOpenSection((cur) => (cur === key ? ("" as AccordionKey) : key));
  }

  // ── Storefront panel handlers ─────────────────────────────────────────────
  // Logo upload (Storefront ▸ Profile) — staged locally, persisted with Publish.
  async function handleLogoUpload(file: File | undefined) {
    if (!file) return;
    setLogoUploading(true);
    try {
      const result = await uploadMedia("image", file);
      if (result.ok) {
        setLogoUrl(result.url);
        toast("Logo uploaded — hit Publish to save it.", "success");
      } else {
        toast(result.error, "error");
      }
    } finally {
      setLogoUploading(false);
    }
  }

  // Cover image upload (Storefront ▸ Profile) — the banner behind the store name.
  async function handleCoverUpload(file: File | undefined) {
    if (!file) return;
    setCoverUploading(true);
    try {
      const result = await uploadMedia("image", file);
      if (result.ok) {
        setCoverImageUrl(result.url);
        toast("Cover image updated — hit Publish to save it.", "success");
      } else {
        toast(result.error, "error");
      }
    } finally {
      setCoverUploading(false);
    }
  }

  // Shoppable Catalogue photos — multiple uploads append to the carousel.
  async function handleCatalogueUpload(files: FileList | null) {
    if (!files || files.length === 0) return;
    setCatalogueUploading(true);
    try {
      const urls = [...catalogueImages];
      for (const file of Array.from(files)) {
        const result = await uploadMedia("image", file);
        if (result.ok) urls.push(result.url);
        else toast(result.error, "error");
      }
      setCatalogueImages(urls);
      if (urls.length > catalogueImages.length) {
        setCatalogueIndex(urls.length - 1);
        toast("Photo(s) added to your catalogue.", "success");
      }
    } finally {
      setCatalogueUploading(false);
    }
  }

  // Surprise me — one click → a coherent new look (plan §6): palette mode
  // matches the background, fonts come from curated pairs, the result differs
  // in ≥ 2 dimensions, avoids the last 10 looks, and never touches content or
  // text/heading sizes. ↩ Undo restores the previous look exactly.
  function surpriseMe() {
    const result = surpriseLook(appearance, {
      recent: lookHistory.slice(0, 10),
      productCount: products.filter((p) => p.isAvailable).length,
    });
    if (!result) {
      toast("No new looks available — try again in a moment.", "warn");
      return;
    }
    setUndoAppearance(appearance);
    setLookHistory((h) => [result.fingerprint, ...h].slice(0, 10));
    setAppearance(result.appearance);
    toast(`New look applied: ${result.label} — tap ↩ Undo to revert.`, "success");
  }

  // Appearance autosave (plan §4): debounced save with a status indicator and
  // a Revert button; Publish still saves everything at once.
  const appearanceDirty =
    JSON.stringify(appearance) !== JSON.stringify(lastSavedAppearance.current);
  useEffect(() => {
    if (!appearanceDirty) return;
    setAppearanceStatus("unsaved");
    const timer = setTimeout(async () => {
      setAppearanceStatus("saving");
      try {
        const res = await patchWorkspace(workspace.portal.slug, {
          section: "settings",
          settings: {
            ...workspace.settings,
            googleBusiness: undefined,
            appearance,
            branding: {
              ...workspace.settings?.branding,
              primary: accentColor,
              background: appearance.background,
              templateKey: selectedTemplate,
            },
          },
        });
        lastSavedAppearance.current = appearance;
        setAppearanceStatus("saved");
        if (res.workspace) onChanged(res.workspace);
      } catch (e) {
        setAppearanceStatus("unsaved");
        toast(e instanceof Error ? e.message : "Appearance autosave failed", "error");
      }
    }, 1200);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- autosave on appearance edits
  }, [appearance]);

  // Open manual add product
  function openAddModal(p?: PortalProduct) {
    // New items open with the suggestion popup; editing an existing product
    // keeps it out of the way so the owner edits what is already there.
    setSuggestOpen(!p);
    if (p) {
      setEditingProductId(p.id);
      setFormName(p.name);
      setFormDesc(p.description);
      setFormCatId(p.categoryId || "");
      setFormPrice(String(p.price));
      setFormComparePrice(p.compareAtPrice ? String(p.compareAtPrice) : "");
      const inferredType = p.type ?? inferProductType(p.name, industry);
      setFormType(inferredType);
      setFormBadge(p.badges?.[0] || "");
      setFormImageUrl(p.imageUrl || imageForProduct(p.name, inferredType));
      // Keep the product's own photo; typing must not swap it out.
      setFormImageTouched(true);
      setFormAvailable(p.isAvailable);
      setFormImages(p.images ?? []);
      setFormVideoUrl(p.videoUrl || "");
      setFormVideoInput("");
      setFormPayWhatYouWant(Boolean(p.payWhatYouWant?.enabled));
      setFormPwYWMin(p.payWhatYouWant?.min ? String(p.payWhatYouWant.min) : "");
      setFormPwYWMax(p.payWhatYouWant?.max ? String(p.payWhatYouWant.max) : "");
    } else {
      // Start from the product type this business sells, so a services portal
      // does not open on "Menu Item (Food/Beverage)" and the first photo fits.
      const defaultType: PortalProduct["type"] =
        businessType === "restaurant" ? "menu_item" : businessType === "retail" ? "physical" : "service";
      setEditingProductId(null);
      setFormName("");
      setFormDesc("");
      setFormCatId(categories[0]?.id || "");
      setFormPrice("249");
      setFormComparePrice("299");
      setFormType(defaultType ?? "menu_item");
      setFormBadge("bestseller");
      setFormImageUrl(imageForProduct("", defaultType ?? "menu_item"));
      setFormImageTouched(false);
      setFormAvailable(true);
      setFormImages([]);
      setFormVideoUrl("");
      setFormVideoInput("");
      setFormPayWhatYouWant(false);
      setFormPwYWMin("");
      setFormPwYWMax("");
    }
    setManualAddOpen(true);
  }

  /** Fill the Add Product form from a suggested item (popup list). */
  function applySuggestion(item: AiGeneratedProduct) {
    const target = resolveCategory(item.categoryName, item.type);
    setFormName(item.name);
    setFormDesc(item.description);
    // Land it in the store's own category when one matches, otherwise pre-fill
    // "create category" so saving makes it — the two fields are exclusive.
    setFormCatId(target.id ?? "");
    setNewCatName(target.id ? "" : target.name);
    setFormPrice(String(item.price));
    setFormComparePrice(item.compareAtPrice != null ? String(item.compareAtPrice) : "");
    setFormType(item.type);
    setFormBadge(item.badges[0] ?? "");
    setFormImageUrl(item.imageUrl);
    // The suggestion's photo is the product's photo — don't overwrite it while typing.
    setFormImageTouched(true);
    setFormImages([]);
    setFormVideoUrl("");
    setFormVideoInput("");
    setFormPayWhatYouWant(false);
    setFormPwYWMin("");
    setFormPwYWMax("");
    setFormAvailable(true);
    setSuggestOpen(false);
    toast(`Loaded “${item.name}” — check the details, then Add to Store.`, "success");
  }

  // Save Product (Manual Form)
  async function submitProductForm() {
    if (!formName.trim() || !formPrice) {
      toast("Product name and price are required.", "warn");
      return;
    }

    setBusy(true);
    try {
      let activeCatId = formCatId;
      // Create new category if user typed one
      if (newCatName.trim()) {
        const catRes = await patchWorkspace(workspace.portal.slug, {
          section: "categories",
          category: { name: newCatName.trim() },
        });
        if (catRes.workspace) {
          setCategories(catRes.workspace.categories);
          const found = catRes.workspace.categories.find((c) => c.name.toLowerCase() === newCatName.trim().toLowerCase());
          if (found) activeCatId = found.id;
        }
        setNewCatName("");
      }

      const existing = editingProductId
        ? products.find((p) => p.id === editingProductId)
        : undefined;

      const productPayload = {
        id: editingProductId || undefined,
        categoryId: activeCatId || null,
        name: formName.trim(),
        description: formDesc.trim(),
        price: Number(formPrice),
        compareAtPrice: formComparePrice ? Number(formComparePrice) : null,
        type: formType,
        badges: formBadge ? [formBadge] : [],
        imageUrl: formImageUrl.trim(),
        images: formImages,
        videoUrl: formVideoUrl.trim(),
        payWhatYouWant: {
          enabled: formPayWhatYouWant,
          min: Number(formPwYWMin) || 0,
          max: Number(formPwYWMax) || 0,
        },
        isAvailable: formAvailable,
        source: (existing?.source ?? "manual") as PortalProduct["source"],
        // Manual items go live at once; editing a draft must NOT publish it —
        // only "Save & Publish" flips drafts to live (plan §3 step 6).
        status: (existing?.status ?? "live") as PortalProduct["status"],
      };

      const res = await patchWorkspace(workspace.portal.slug, {
        section: "products",
        product: productPayload,
      });

      if (res.workspace) {
        setProducts(res.workspace.products);
        onChanged(res.workspace);
      }
      setManualAddOpen(false);
      toast(editingProductId ? "Product updated!" : "Product added to menu!", "success");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Failed to save product", "error");
    } finally {
      setBusy(false);
    }
  }

  // Delete product
  async function deleteProduct(productId: string) {
    const ok = await confirmDialog("Are you sure you want to remove this item?", {
      title: "Remove item?",
      confirmLabel: "Remove",
      danger: true,
    });
    if (!ok) return;
    setBusy(true);
    try {
      const res = await patchWorkspace(workspace.portal.slug, {
        section: "products",
        productId,
      });
      if (res.workspace) {
        setProducts(res.workspace.products);
        onChanged(res.workspace);
      }
      toast("Item removed.", "success");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Failed to remove", "error");
    } finally {
      setBusy(false);
    }
  }

  // Toggle availability
  async function toggleAvailability(p: PortalProduct) {
    try {
      const res = await patchWorkspace(workspace.portal.slug, {
        section: "products",
        product: {
          ...p,
          isAvailable: !p.isAvailable,
        },
      });
      if (res.workspace) {
        setProducts(res.workspace.products);
        onChanged(res.workspace);
      }
    } catch (e) {
      toast(e instanceof Error ? e.message : "Failed to update", "error");
    }
  }

  // AI Content Agent → Apply: stage the story/tagline/highlights/media into the
  // studio AND persist them immediately (plus product copy & photos), so the
  // makeover survives a refresh even before Save & Publish is pressed.
  async function applyAiContent(result: AiContentResult) {
    setBusy(true);
    try {
      setTagline(result.tagline);
      setAboutStory(result.story);
      setContentHighlights(result.highlights);
      setCoverImageUrl(result.coverImageUrl);
      setVideoUrl(result.videoUrl);

      // Product copy & photos go through the same products patch as the manual
      // editor, so status (draft/live) and availability are preserved.
      for (const p of result.products) {
        const existing = products.find((x) => x.id === p.productId);
        if (!existing) continue;
        await patchWorkspace(workspace.portal.slug, {
          section: "products",
          product: {
            ...existing,
            description: p.description,
            imageUrl: p.imageUrl || existing.imageUrl,
            badges: p.badges.length > 0 ? p.badges : existing.badges,
          },
        });
      }

      const res = await patchWorkspace(workspace.portal.slug, {
        section: "settings",
        settings: {
          ...workspace.settings,
          // Never re-send the Google Business connection (see saveAll).
          googleBusiness: undefined,
          branding: {
            ...workspace.settings?.branding,
            tagline: cleanText(result.tagline),
            logoUrl: logoUrl || null,
          },
          content: {
            ...workspace.settings?.content,
            tagline: cleanText(result.tagline),
            story: result.story,
            highlights: result.highlights,
            coverImageUrl: result.coverImageUrl,
            videoUrl: result.videoUrl,
            engine: result.engine,
            generatedAt: Date.now(),
          },
        },
      });

      const fresh = res.workspace;
      if (fresh) {
        setProducts(fresh.products);
        onChanged(fresh);
      }
      setAiContentOpen(false);
      toast("AI makeover applied — hit Save & Publish to make it live!", "success");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not apply the makeover.", "error");
    } finally {
      setBusy(false);
    }
  }

  // Save all studio settings & appearance. "Save & Publish" also promotes AI
  // drafts to live so buyers see them (plan §3 step 6).
  async function saveAll() {
    setBusy(true);
    try {
      const draftCount = products.filter((p) => p.status === "draft").length;

      const res = await patchWorkspace(workspace.portal.slug, {
        section: "settings",
        settings: {
          ...workspace.settings,
          // The Google Business connection is owned exclusively by the Reviews
          // connect/disconnect dialog — never re-sent here, or a stale copy
          // would silently re-connect a listing the owner just disconnected.
          googleBusiness: undefined,
          appearance,
          branding: {
            ...workspace.settings?.branding,
            primary: accentColor,
            tagline: cleanText(tagline),
            logoUrl: logoUrl || null,
            background: appearance.background,
            templateKey: selectedTemplate,
          },
          delivery: {
            ...(workspace.settings?.delivery ?? {
              enabled: true,
              fee: 40,
              radiusKm: 8,
              freeAbove: null,
            }),
            fee: Number(deliveryFee) || 0,
            minOrder: Number(minOrder) || 0,
          },
          payments: {
            ...(workspace.settings?.payments ?? {
              cod: true,
              upi: true,
              upiId: "",
              links: true,
            }),
            cod: codEnabled,
            upi: upiEnabled,
            upiId,
            links: payLinksEnabled,
            card: cardEnabled,
            gateway: payGateway,
            razorpayKeyId,
            razorpayKeySecret,
            stripePublishableKey,
            stripeSecretKey,
          },
          ordering: {
            mode: sellMode,
            whatsappOneTap: whatsappOrderEnabled,
          },
          inquiry: {
            buttonLabel: cleanText(inqButtonLabel) || "Inquire",
            formTitle: cleanText(inqFormTitle) || "Send an enquiry",
            formSubtitle: cleanText(inqFormSubtitle),
            submitLabel: cleanText(inqSubmitLabel) || "Send enquiry",
            successMessage: cleanText(inqSuccessMessage),
            fields: inqFields,
          },
          storefront: {
            heroHeading: cleanText(heroHeading),
            heroSubheading: cleanText(heroSubheading),
            catalogueImages,
            openForOrders,
            whatsapp: whatsappNumber.trim(),
            policies: {
              refund: refundPolicy,
              terms: termsPolicy,
              privacy: privacyPolicy,
            },
          },
          content: {
            ...(workspace.settings?.content ?? {
              engine: "builtin",
              generatedAt: 0,
            }),
            tagline: cleanText(tagline),
            story: aboutStory,
            highlights: contentHighlights,
            coverImageUrl,
            videoUrl,
          },
        },
      });

      await patchWorkspace(workspace.portal.slug, {
        section: "profile",
        profile: {
          businessName: storeName.trim() || businessName,
          email,
          phone,
          city,
          address,
        },
      });

      // Owner-side link rename (Store Studio → Your Slug). The old link keeps
      // redirecting for 90 days — after the rename the studio reloads at the
      // new slug, so the rest of the save flow continues from there.
      const nextSlug = slugValue.trim().toLowerCase();
      if (nextSlug && nextSlug !== workspace.portal.slug) {
        await patchWorkspace(workspace.portal.slug, {
          section: "slug",
          slug: nextSlug,
        });
        toast("Link name updated — reloading the studio at the new link…", "success");
        window.location.assign(`/p/${nextSlug}`);
        return;
      }

      // Promote drafts → live, then refresh products so the panel/preview agree.
      // publishRes is fetched last, so it reflects settings + profile + publish.
      const publishRes = await patchWorkspace(workspace.portal.slug, { section: "publish" });
      if (publishRes.workspace) {
        setProducts(publishRes.workspace.products);
        onChanged(publishRes.workspace);
      } else if (res.workspace) {
        onChanged(res.workspace);
      }

      toast(
        draftCount > 0
          ? `Store saved — ${draftCount} draft item(s) are now live!`
          : "Store design and settings saved successfully!",
        "success",
      );
    } catch (e) {
      toast(e instanceof Error ? e.message : "Save failed", "error");
    } finally {
      setBusy(false);
    }
  }

  // ── Categories manager (Products ▸ Categories) ────────────────────────────
  async function addCategory() {
    const name = newCatName.trim();
    if (!name) return;
    setBusy(true);
    try {
      const res = await patchWorkspace(workspace.portal.slug, {
        section: "categories",
        category: { name },
      });
      if (res.workspace) {
        setCategories(res.workspace.categories);
        onChanged(res.workspace);
      }
      setNewCatName("");
      toast(`Category “${name}” added.`, "success");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not add the category", "error");
    } finally {
      setBusy(false);
    }
  }

  async function renameCategory(id: string) {
    const name = editingCatName.trim();
    setEditingCatId(null);
    if (!name) return;
    try {
      const res = await patchWorkspace(workspace.portal.slug, {
        section: "categories",
        category: { id, name },
      });
      if (res.workspace) {
        setCategories(res.workspace.categories);
        onChanged(res.workspace);
      }
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not rename the category", "error");
    }
  }

  async function deleteCategory(id: string) {
    const count = products.filter((p) => p.categoryId === id).length;
    const ok = await confirmDialog(
      count > 0
        ? `This removes the category and its ${count} product(s) from your store.`
        : "Remove this category from your store?",
      { title: "Remove category?", confirmLabel: "Remove", danger: true },
    );
    if (!ok) return;
    try {
      const res = await patchWorkspace(workspace.portal.slug, {
        section: "categories",
        categoryId: id,
      });
      if (res.workspace) {
        setCategories(res.workspace.categories);
        setProducts(res.workspace.products);
        onChanged(res.workspace);
      }
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not remove the category", "error");
    }
  }

  /** Drag-to-reorder (Products ▸ Categories): drop a row at another row's index. */
  async function moveCategory(id: string, position: number) {
    const cat = categories.find((c) => c.id === id);
    if (!cat) return;
    try {
      const res = await patchWorkspace(workspace.portal.slug, {
        section: "categories",
        category: { id, name: cat.name, position },
      });
      if (res.workspace) {
        setCategories(res.workspace.categories);
        onChanged(res.workspace);
      }
    } catch (e) {
      toast(e instanceof Error ? e.message : "Could not reorder the categories", "error");
    }
  }

  // ── Product editor: photos & videos (the first photo is the main photo) ───
  async function uploadProductPhoto(file: File | undefined) {
    if (!file) return;
    setFormUploading(true);
    setFormUploadPct(0);
    const result = await uploadMedia("image", file, setFormUploadPct);
    setFormUploading(false);
    if (result.ok) {
      setFormImages((imgs) => [...imgs, result.url]);
      toast("Photo added — the first photo is the main photo.", "success");
    } else {
      toast(result.error, "error");
    }
  }

  function removeProductPhoto(url: string) {
    if (url === formImageUrl) {
      // Removing the main photo promotes the next one.
      setFormImageUrl(formImages[0] ?? "");
      setFormImages((imgs) => imgs.slice(1));
    } else {
      setFormImages((imgs) => imgs.filter((u) => u !== url));
    }
    setFormImageTouched(true);
  }

  function addProductVideo() {
    const url = formVideoInput.trim();
    if (!url) return;
    setFormVideoUrl(url);
    setFormVideoInput("");
    toast("Video attached — it shows with the product.", "success");
  }

  // ── Sell / Inquiry — enquiry form designer ────────────────────────────────
  function addInquiryField() {
    const id = `f_${Date.now().toString(36)}`;
    setInqFields((fs) => [...fs, { id, label: "New field", type: "text", required: false, enabled: true }]);
    setEditingFieldId(id);
  }

  function updateInquiryField(id: string, patch: Partial<InquiryField>) {
    setInqFields((fs) => fs.map((f) => (f.id === id ? { ...f, ...patch } : f)));
  }

  function removeInquiryField(id: string) {
    setInqFields((fs) => fs.filter((f) => f.id !== id));
    setEditingFieldId(null);
  }

  /** "Inquire" on a preview product card (Inquiry mode) — open the designed form. */
  function openInquiryForm(product: PortalProduct) {
    setInquiryProduct(product);
    setInquiryValues({});
    setInquirySent(false);
  }

  function submitInquiryForm() {
    // Every enabled required field must be filled before the success message.
    for (const f of inqFields.filter((x) => x.enabled && x.required)) {
      if (!(inquiryValues[f.id] ?? "").trim()) {
        toast(`“${f.label}” is required.`, "warn");
        return;
      }
    }
    setInquirySent(true);
  }

  // Filtered products for preview
  const filteredProducts = useMemo(() => {
    if (selectedCategory === "All") return products;
    const cat = categories.find((c) => c.name === selectedCategory);
    if (!cat) return products;
    return products.filter((p) => p.categoryId === cat.id);
  }, [products, categories, selectedCategory]);

  // ── Add Product popup: suggested products & services ──────────────────────
  // The AI Product Agent decides the business type — from the portal niche,
  // the business name and what the store already sells — using the SAME
  // classifier the agent itself uses (ai-products.ts ▸ classifyIndustry),
  // so the studio never second-guesses it with its own rules.
  const industry = useMemo<IndustryId | null>(
    () =>
      classifyIndustry({
        prompt: [businessName, ...products.slice(0, 5).map((p) => p.name)].join(" "),
        portalNiche: workspace.portal.niche || "",
        categoryHint: previewKind,
        productCategory: selectedCategory !== "All" ? selectedCategory : undefined,
      }),
    [businessName, products, workspace.portal.niche, previewKind, selectedCategory],
  );

  // Weak signal (nothing matched) → fall back to what the store actually sells.
  const businessType: IndustryId =
    industry ??
    (previewKind === "restaurant" ? "restaurant" : previewKind === "retail" ? "retail" : "agency");

  // Deterministic industry catalog (no API key) for this business type. Only
  // built while the popup is up — it is pure computation but not free.
  const suggestions = useMemo<AiGeneratedProduct[]>(() => {
    if (!manualAddOpen || editingProductId) return [];
    const catalog = generateCatalogFromPrompt({
      // What the store already sells is the strongest signal of its business
      // type (e.g. "Digital Audit" ⇒ agency), so it leads the prompt.
      prompt: [
        workspace.portal.niche,
        businessName,
        ...products.slice(0, 5).map((p) => p.name),
      ].join(" "),
      portalNiche: workspace.portal.niche || "",
      businessName,
      categoryHint: previewKind,
      productCategory: selectedCategory !== "All" ? selectedCategory : undefined,
      explicitType:
        businessType === "retail"
          ? "physical"
          : businessType === "restaurant"
            ? "menu_item"
            : "service",
    });
    return catalog.products;
  }, [
    manualAddOpen,
    editingProductId,
    workspace.portal.niche,
    businessName,
    products,
    previewKind,
    selectedCategory,
    businessType,
  ]);

  /**
   * Which of the store's categories a suggestion lands in: an exact or near
   * name match wins, then a type hint ("service" → a category named
   * "Services"), otherwise the suggestion carries its own category (created on
   * save). Drives both the popup's grouping and what the form gets.
   */
  function resolveCategory(
    catName: string,
    type?: AiGeneratedProduct["type"],
  ): { id: string | null; name: string } {
    const n = normaliseCategory(catName);
    const exact = n ? categories.find((c) => normaliseCategory(c.name) === n) : undefined;
    if (exact) return { id: exact.id, name: exact.name };
    const near = n
      ? categories.find((c) => {
          const cn = normaliseCategory(c.name);
          return cn.length > 3 && (n.includes(cn) || cn.includes(n));
        })
      : undefined;
    if (near) return { id: near.id, name: near.name };
    const hint = type ? TYPE_CATEGORY_HINT[type] : undefined;
    const byType = hint ? categories.find((c) => hint.test(c.name.trim())) : undefined;
    if (byType) return { id: byType.id, name: byType.name };
    return { id: null, name: catName.trim() || "Uncategorised" };
  }

  // Grouped under the category each suggestion will be saved to (existing or
  // new), with items already on the menu flagged so they are not added twice.
  // The category the owner has open in the Products panel sorts first.
  const suggestionGroups = useMemo(() => {
    const taken = new Set(products.map((p) => p.name.trim().toLowerCase()));
    const groups: {
      name: string;
      categoryId: string | null;
      isNew: boolean;
      items: (AiGeneratedProduct & { already: boolean })[];
    }[] = [];
    for (const item of suggestions) {
      const target = resolveCategory(item.categoryName, item.type);
      let group = groups.find((g) => g.name === target.name);
      if (!group) {
        group = { name: target.name, categoryId: target.id, isNew: target.id === null, items: [] };
        groups.push(group);
      }
      group.items.push({ ...item, already: taken.has(item.name.trim().toLowerCase()) });
    }
    const selectedCat = categories.find((c) => c.name === selectedCategory);
    return groups.sort((a, b) => {
      if (!selectedCat) return 0;
      const aSel = a.categoryId === selectedCat.id || a.name === selectedCategory;
      const bSel = b.categoryId === selectedCat.id || b.name === selectedCategory;
      return aSel === bSel ? 0 : aSel ? -1 : 1;
    });
    // resolveCategory is stable per render and closes over `categories` only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [suggestions, products, categories, selectedCategory]);

  // Committed template look. Hovering a gallery card previews a different
  // one in the live preview without committing the selection (plan §5.3).
  const currentTemplate = storeTemplateById(selectedTemplate);
  const previewTemplate =
    hoveredTemplate !== null ? storeTemplateById(hoveredTemplate) : currentTemplate;

  // Section refs for the "Jump to" chips (plan §4.2) — scroll the panel
  // region straight to a heading without any second scrollbar.
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const templateSecRef = useRef<HTMLDivElement | null>(null);
  const colorSecRef = useRef<HTMLDivElement | null>(null);
  const backgroundSecRef = useRef<HTMLDivElement | null>(null);
  function jumpTo(ref: React.RefObject<HTMLDivElement | null>) {
    if (ref.current && scrollRef.current) {
      ref.current.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }

  // Hover preview: debounce 150 ms before swapping the preview template;
  // leaving restores the committed look instantly.
  function scheduleHoverPreview(templateId: string | null) {
    if (hoverTimer) clearTimeout(hoverTimer);
    if (templateId === null) {
      setHoverTimer(null);
      setHoveredTemplate(null);
      return;
    }
    setHoverTimer(setTimeout(() => setHoveredTemplate(templateId), 150));
  }

  /** Normalise hex input ("f97316", "#F97", "F97316") to "#RRGGBB", or null. */
  function normaliseHex(raw: string): string | null {
    let v = raw.trim().replace(/^#/, "");
    if (/^[0-9a-f]{3}$/i.test(v)) v = v.split("").map((c) => c + c).join("");
    if (!/^[0-9a-f]{6}$/i.test(v)) return null;
    return `#${v.toUpperCase()}`;
  }

  /** WCAG contrast ratio between two hex colours (0–21). */
  function contrastRatio(hexA: string, hexB: string): number {
    const lum = (hex: string) => {
      const m = /^#([0-9a-f]{6})$/i.exec(hex);
      if (!m) return 0;
      const n = parseInt(m[1], 16);
      const lin = (c: number) => {
        const s = c / 255;
        return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
      };
      return 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
    };
    const a = lum(hexA);
    const b = lum(hexB);
    const hi = Math.max(a, b);
    const lo = Math.min(a, b);
    return hi === 0 ? 0 : (hi + 0.05) / (lo + 0.05);
  }

  /**
   * Blend a custom accent toward white (dark canvas) or black (light canvas)
   * until on-accent text meets WCAG AA — the plan's "fix automatically" (§5.4).
   */
  function autoFixAccent(hex: string): string {
    const on = canvas.mode === "light" ? "#000000" : "#FFFFFF";
    const m = /^#([0-9a-f]{6})$/i.exec(hex);
    if (!m) return hex;
    let blended = hex;
    const target = parseInt(m[1], 16);
    const toward = parseInt(on === "#FFFFFF" ? "ffffff" : "000000", 16);
    for (let t = 0.1; t <= 0.9; t += 0.1) {
      const mix = (c1: number, c2: number) => Math.round(c1 + (c2 - c1) * t);
      blended = `#${[
        mix((target >> 16) & 255, (toward >> 16) & 255),
        mix((target >> 8) & 255, (toward >> 8) & 255),
        mix(target & 255, toward & 255),
      ]
        .map((c) => c.toString(16).padStart(2, "0"))
        .join("")
        .toUpperCase()}`;
      if (contrastRatio(blended, on) >= 4.5) break;
    }
    return blended;
  }

  // Owner's canvas: an explicit appearance background overrides the template's.
  const canvas = useMemo(
    () =>
      resolveStoreBackground(
        appearance.background,
        appearance.background === "template" ? previewTemplate.bg : undefined,
      ),
    [appearance.background, previewTemplate.bg],
  );

  // Design tokens (plan §3): palette + finish resolve to one token set that the
  // preview chrome maps onto every storefront surface.
  const resolved = useMemo(
    () =>
      resolveAppearance(appearance, {
        templateAccent: previewTemplate.primary,
        templateLight: canvas.mode === "light",
        templateHeadingStack: storeHeadingFontStack(previewTemplate.font),
      }),
    [appearance, previewTemplate, canvas.mode],
  );

  // Preview chrome — palette tokens colour text and surfaces; the finish
  // layers glass / gradient / marble / neon / silk styling over the cards.
  const chrome = useMemo(() => {
    const t = resolved.tokens;
    const f = resolved.finish;
    return {
      heading: t.text,
      subtext: t.muted,
      body: t.text,
      chip: t.surface2,
      chipText: t.text,
      card: t.surface2,
      cardBorder: t.border,
      cardSolid: f.surface,
      cardSolidBorder: f.border,
      cardShadow: f.shadow,
      sheet: t.bg.length === 7 ? `${t.bg}F7` : t.bg,
      input: t.surface2,
      inputBorder: t.border,
      frame: t.mode === "light" ? "#E2E8F0" : t.surface,
    };
  }, [resolved]);

  // Typography tokens: the chosen heading/body fonts (plan §3), falling back
  // to the template's own heading face.
  const headingFont = resolved.headingStack;
  const bodyFont = resolved.bodyStack;

  // Load the chosen Google fonts on demand (plan §3 — only the selected ones).
  useEffect(() => {
    const href = googleFontsHref(
      [appearance.fonts.heading, appearance.fonts.body].filter((f) => f !== "template"),
    );
    if (!href) return;
    const id = "store-preview-fonts";
    let link = document.getElementById(id) as HTMLLinkElement | null;
    if (!link) {
      link = document.createElement("link");
      link.id = id;
      link.rel = "stylesheet";
      document.head.appendChild(link);
    }
    if (link.href !== href) link.href = href;
  }, [appearance.fonts.heading, appearance.fonts.body]);

  // Preview device frame width (Laptop / Mobile switch in the header).
  const previewWidth = previewDevice === "mobile" ? 420 : 1080;

  // Hero banner background (Image 4): a photo sits BEHIND the store header —
  // catalogue photo → cover image → per-kind default photography → accent
  // gradient — always behind a dark scrim so the header stays readable.
  const heroScrim =
    "linear-gradient(180deg, rgba(0,0,0,0.15) 0%, rgba(0,0,0,0.5) 55%, rgba(0,0,0,0.9) 100%)";
  const heroPhoto =
    catalogueImages[catalogueIndex] ||
    coverImageUrl ||
    (previewKind === "restaurant"
      ? "https://images.unsplash.com/photo-1517248135467-4c7edcad34c4?w=800&auto=format&fit=crop&q=80"
      : previewKind === "services"
        ? "https://images.unsplash.com/photo-1517336714731-489689fd1ca8?w=800&auto=format&fit=crop&q=80"
        : "https://images.unsplash.com/photo-1441986300917-64674bd600d8?w=800&auto=format&fit=crop&q=80");
  const heroBackground = heroPhoto
    ? `${heroScrim}, url('${heroPhoto}') center/cover no-repeat`
    : `linear-gradient(135deg, ${accentColor}55 0%, rgba(13,14,23,0.92) 65%), radial-gradient(ellipse at bottom left, ${accentColor}33 0%, transparent 70%)`;

  // Shared field styling for the cart sheet's order-time contact inputs.
  const cartFieldStyle: React.CSSProperties = {
    background: chrome.input,
    border: `1px solid ${chrome.inputBorder}`,
    borderRadius: 8,
    padding: "0.5rem 0.7rem",
    fontSize: "0.75rem",
    color: chrome.heading,
    width: "100%",
    boxSizing: "border-box",
  };

  // Contrast guardrail: on-accent text ratio for the accent picker badge (§5.4).
  const accentContrast = contrastRatio(
    accentColor,
    canvas.mode === "light" ? "#FFFFFF" : "#111318",
  );

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 100,
        background: "#0C0D14",
        color: "#F1F5F9",
        display: "flex",
        flexDirection: "column",
        fontFamily:
          '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
      }}
    >
      {/* ── Top Bar ───────────────────────────────────────────────────────────── */}
      <header
        style={{
          height: 60,
          background: "#11121C",
          borderBottom: "1px solid rgba(255,255,255,0.08)",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          padding: "0 1.5rem",
          flexShrink: 0,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "1rem" }}>
          <button
            type="button"
            onClick={onBack}
            style={{
              background: "rgba(255,255,255,0.06)",
              color: "#E2E8F0",
              border: "1px solid rgba(255,255,255,0.1)",
              borderRadius: 8,
              padding: "0.4rem 0.85rem",
              fontSize: "0.78rem",
              fontWeight: 600,
              cursor: "pointer",
              display: "flex",
              alignItems: "center",
              gap: 6,
            }}
          >
            ← Back
          </button>
          <div>
            <div style={{ fontSize: "1rem", fontWeight: 700, color: "#FFFFFF" }}>
              Store Studio
            </div>
            <div style={{ fontSize: "0.68rem", color: "#94A3B8" }}>
              {businessName}
            </div>
          </div>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: "0.75rem" }}>
          <a
            href={workspace.links.shopUrl}
            target="_blank"
            rel="noreferrer"
            style={{
              background: "rgba(255,255,255,0.06)",
              color: "#E2E8F0",
              border: "1px solid rgba(255,255,255,0.12)",
              borderRadius: 8,
              padding: "0.45rem 0.9rem",
              fontSize: "0.76rem",
              fontWeight: 600,
              textDecoration: "none",
              display: "inline-flex",
              alignItems: "center",
              gap: 6,
            }}
          >
            View store ↗
          </a>
          <button
            type="button"
            disabled={busy}
            onClick={saveAll}
            style={{
              background: "#2563EB",
              color: "#FFFFFF",
              border: "none",
              borderRadius: 8,
              padding: "0.45rem 1.25rem",
              fontSize: "0.78rem",
              fontWeight: 600,
              cursor: "pointer",
              boxShadow: "0 2px 8px rgba(37,99,235,0.3)",
            }}
          >
            {busy ? "Publishing…" : "Publish"}
          </button>
        </div>
      </header>

      {/* ── Studio Split View (Left Options + Right Live Preview) ─────────────── */}
      <div style={{ flex: 1, display: "flex", minHeight: 0 }}>
        {/* ── Left Accordion Options Panel ─────────────────────────────────── */}
        {/* Single scroll region (appearance plan §10.1): the whole panel
            scrolls, sections expand to natural height, visible scrollbar. */}
        <div
          ref={scrollRef}
          className="studio-panel"
          tabIndex={0}
          aria-label="Store Studio options"
          style={{
            width: 380,
            flexShrink: 0,
            background: "#0D0E17",
            borderRight: "1px solid rgba(255,255,255,0.08)",
            overflowY: "auto",
            padding: "1rem",
            display: "flex",
            flexDirection: "column",
            gap: "0.5rem",
          }}
        >
          {/* ── Storefront — Brand, store info, hero, catalogue, status, contact, policies ── */}
          <div style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
            {/* Panel header */}
            <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "0.25rem 0.25rem 0.5rem" }}>
              <div
                style={{
                  width: 36,
                  height: 36,
                  borderRadius: 10,
                  background: "linear-gradient(135deg, #6366F1, #A855F7)",
                  display: "grid",
                  placeItems: "center",
                  color: "#FFFFFF",
                  flexShrink: 0,
                }}
              >
                <StorefrontIcon />
              </div>
              <div>
                <div style={{ fontSize: "0.92rem", fontWeight: 800, color: "#FFFFFF" }}>Store Studio</div>
                <div style={{ fontSize: "0.68rem", color: "#94A3B8" }}>Your Store</div>
              </div>
            </div>

            {/* Storefront — collapsible like the other sections (chevron toggles
                the whole panel open/closed). Contains Profile, Brand Setup,
                Hero Messaging, Shoppable Catalogue, Status, Contact, Slug and
                Footer & policies. */}
            <AccordionItem
              title="Storefront"
              icon={<StorefrontIcon />}
              isOpen={openSection === "storefront"}
              onClick={() => toggle("storefront")}
            >
            <div style={{ display: "flex", flexDirection: "column", gap: "0.85rem" }}>
            {/* Profile — store logo, cover image, name & description */}
            <StoreSection title="Profile" icon={<span>🏪</span>}>
              <div>
                <label style={labelStyle}>STORE LOGO</label>
                <div style={{ fontSize: "0.66rem", color: "#94A3B8", lineHeight: 1.45, marginBottom: "0.5rem" }}>
                  Shown as your store&apos;s profile badge.
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: "0.6rem" }}>
                  <div
                    style={{
                      width: 56,
                      height: 56,
                      borderRadius: 10,
                      background: "rgba(255,255,255,0.05)",
                      border: "1px solid rgba(255,255,255,0.12)",
                      overflow: "hidden",
                      display: "grid",
                      placeItems: "center",
                      flexShrink: 0,
                    }}
                  >
                    {logoUrl ? (
                      <img src={logoUrl} alt="Store logo" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
                    ) : (
                      <span style={{ color: "#64748B", fontSize: "0.58rem", fontWeight: 700 }}>LOGO</span>
                    )}
                  </div>
                  <label
                    style={{
                      background: logoUploading ? "rgba(37,99,235,0.3)" : "rgba(255,255,255,0.08)",
                      color: "#FFFFFF",
                      border: "1px solid rgba(255,255,255,0.12)",
                      borderRadius: 8,
                      padding: "0.45rem 0.85rem",
                      fontSize: "0.72rem",
                      fontWeight: 700,
                      cursor: logoUploading ? "wait" : "pointer",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {logoUploading ? "Uploading…" : "Upload"}
                    <input
                      type="file"
                      accept={IMAGE_ACCEPT}
                      disabled={logoUploading}
                      style={{ display: "none" }}
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        e.target.value = "";
                        void handleLogoUpload(file);
                      }}
                    />
                  </label>
                  {logoUrl ? (
                    <button
                      type="button"
                      onClick={() => setLogoUrl("")}
                      style={{
                        background: "rgba(239,68,68,0.15)",
                        color: "#F87171",
                        border: "none",
                        borderRadius: 8,
                        padding: "0.45rem 0.85rem",
                        fontSize: "0.72rem",
                        fontWeight: 700,
                        cursor: "pointer",
                        whiteSpace: "nowrap",
                      }}
                    >
                      Remove
                    </button>
                  ) : null}
                </div>
              </div>
              <div>
                <label style={labelStyle}>COVER IMAGE</label>
                <div style={{ fontSize: "0.66rem", color: "#94A3B8", lineHeight: 1.45, marginBottom: "0.5rem" }}>
                  The banner photo behind your store name.
                </div>
                <div
                  style={{
                    height: 110,
                    borderRadius: 10,
                    overflow: "hidden",
                    border: "1px solid rgba(255,255,255,0.12)",
                    background: coverImageUrl
                      ? `url('${coverImageUrl}') center/cover no-repeat`
                      : "repeating-linear-gradient(45deg, rgba(255,255,255,0.04) 0 10px, rgba(255,255,255,0.08) 10px 20px)",
                  }}
                />
                <div style={{ display: "flex", gap: "0.5rem", marginTop: "0.55rem", flexWrap: "wrap" }}>
                  <label
                    style={{
                      background: coverUploading ? "rgba(37,99,235,0.3)" : "rgba(255,255,255,0.08)",
                      color: "#E2E8F0",
                      border: "1px solid rgba(255,255,255,0.12)",
                      borderRadius: 8,
                      padding: "0.45rem 0.85rem",
                      fontSize: "0.72rem",
                      fontWeight: 700,
                      cursor: coverUploading ? "wait" : "pointer",
                      whiteSpace: "nowrap",
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 6,
                    }}
                  >
                    <span>🖼️</span> {coverUploading ? "Uploading…" : "Replace"}
                    <input
                      type="file"
                      accept={IMAGE_ACCEPT}
                      disabled={coverUploading}
                      style={{ display: "none" }}
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        e.target.value = "";
                        void handleCoverUpload(file);
                      }}
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => setAiContentOpen(true)}
                    style={{
                      background: "linear-gradient(135deg, #6366F1, #8B5CF6)",
                      color: "#FFFFFF",
                      border: "none",
                      borderRadius: 8,
                      padding: "0.45rem 0.85rem",
                      fontSize: "0.72rem",
                      fontWeight: 700,
                      cursor: "pointer",
                      whiteSpace: "nowrap",
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 6,
                    }}
                  >
                    <span>✨</span> Generate with AI
                  </button>
                  <button
                    type="button"
                    onClick={() => setCoverImageUrl("")}
                    style={{
                      background: "rgba(255,255,255,0.06)",
                      color: "#CBD5E1",
                      border: "1px solid rgba(255,255,255,0.12)",
                      borderRadius: 8,
                      padding: "0.45rem 0.85rem",
                      fontSize: "0.72rem",
                      fontWeight: 700,
                      cursor: "pointer",
                      whiteSpace: "nowrap",
                    }}
                  >
                    Remove
                  </button>
                </div>
              </div>
              <div>
                <label style={labelStyle}>STORE NAME</label>
                <input
                  value={storeName}
                  onChange={(e) => setStoreName(e.target.value)}
                  style={inputStyle}
                  placeholder="e.g. Smart Digital Solutions for Growth"
                />
              </div>
              <div>
                <label style={labelStyle}>DESCRIPTION</label>
                <textarea
                  rows={2}
                  value={tagline}
                  onChange={(e) => setTagline(e.target.value)}
                  style={{ ...inputStyle, resize: "vertical" }}
                  placeholder="One line that describes what you sell"
                />
              </div>
            </StoreSection>

            {/* Brand Setup */}
            <StoreSection title="Brand Setup" hint="Select brand and theme colours">
              <div>
                <label style={labelStyle}>BRAND COLOUR</label>
                <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                  <label
                    style={{
                      width: 34,
                      height: 34,
                      borderRadius: 8,
                      overflow: "hidden",
                      border: "1px solid rgba(255,255,255,0.18)",
                      cursor: "pointer",
                      background: normaliseHex(accentColor) ?? "#F97316",
                      flexShrink: 0,
                    }}
                  >
                    <input
                      type="color"
                      value={normaliseHex(accentColor) ?? "#F97316"}
                      onChange={(e) => setAccent(e.target.value.toUpperCase())}
                      style={{ opacity: 0, width: "100%", height: "100%", cursor: "pointer" }}
                    />
                  </label>
                  <input
                    value={accentColor}
                    onChange={(e) => setAccent(e.target.value)}
                    onBlur={() => {
                      const hex = normaliseHex(accentColor);
                      setAccent(hex ?? workspace.settings?.branding.primary ?? "#F97316");
                    }}
                    style={inputStyle}
                    placeholder="#F97316"
                  />
                </div>
              </div>
              <div>
                <label style={labelStyle}>THEME COLOURS</label>
                <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
                  {[currentTemplate.primary, currentTemplate.bg].map((c, i) => (
                    <button
                      key={`${c}-${i}`}
                      type="button"
                      title={i === 0 ? "Template accent" : "Canvas"}
                      onClick={() => setAccent(c)}
                      style={{
                        width: 30,
                        height: 30,
                        borderRadius: 8,
                        background: c,
                        border: "1px solid rgba(255,255,255,0.18)",
                        cursor: "pointer",
                        flexShrink: 0,
                      }}
                    />
                  ))}
                  <button
                    type="button"
                    onClick={() => toggle("appearance")}
                    style={{
                      background: "rgba(99,102,241,0.12)",
                      color: "#A5B4FC",
                      border: "1px solid rgba(129,140,248,0.3)",
                      borderRadius: 8,
                      padding: "0.4rem 0.75rem",
                      fontSize: "0.68rem",
                      fontWeight: 700,
                      cursor: "pointer",
                      whiteSpace: "nowrap",
                    }}
                  >
                    Customise in Appearance →
                  </button>
                </div>
              </div>
            </StoreSection>

            {/* Hero Messaging */}
            <StoreSection title="Hero Messaging" hint="Headline and subheading">
              <div>
                <label style={labelStyle}>HEADING</label>
                <input
                  value={heroHeading}
                  onChange={(e) => setHeroHeading(e.target.value)}
                  style={inputStyle}
                  placeholder="Shop Our Digital Products"
                />
              </div>
              <div>
                <label style={labelStyle}>SUBHEADING</label>
                <textarea
                  rows={2}
                  value={heroSubheading}
                  onChange={(e) => setHeroSubheading(e.target.value)}
                  style={{ ...inputStyle, resize: "vertical" }}
                  placeholder="Simple digital tools, templates, and software, ready to deploy."
                />
              </div>
              <div>
                <label style={labelStyle}>ABOUT / STORY</label>
                <textarea
                  rows={3}
                  value={aboutStory}
                  onChange={(e) => setAboutStory(e.target.value)}
                  style={{ ...inputStyle, resize: "vertical" }}
                  placeholder="Tell customers what makes your store special…"
                />
              </div>
            </StoreSection>

            {/* Shoppable Catalogue */}
            <StoreSection title="Shoppable Catalogue" hint="Drop photos of what you sell">
              <div style={{ fontSize: "0.68rem", color: "#94A3B8", lineHeight: 1.5 }}>
                Add photos to your catalogue and tag products on top.
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: "0.45rem" }}>
                <button
                  type="button"
                  aria-label="Previous photo"
                  onClick={() => setCatalogueIndex((i) => Math.max(0, i - 1))}
                  disabled={catalogueImages.length === 0}
                  style={arrowBtnStyle}
                >
                  ‹
                </button>
                <div
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    void handleCatalogueUpload(e.dataTransfer.files);
                  }}
                  style={{
                    flex: 1,
                    display: "flex",
                    gap: 6,
                    overflowX: "auto",
                    minHeight: 58,
                    alignItems: "center",
                    background: "rgba(0,0,0,0.2)",
                    border: "1px dashed rgba(255,255,255,0.15)",
                    borderRadius: 10,
                    padding: 6,
                  }}
                >
                  {catalogueImages.length === 0 ? (
                    <div style={{ fontSize: "0.66rem", color: "#64748B", padding: "0.35rem 0.5rem" }}>
                      Drop photos here or click + ADD
                    </div>
                  ) : (
                    catalogueImages.map((img, i) => (
                      <div
                        key={`${img}-${i}`}
                        onClick={() => setCatalogueIndex(i)}
                        style={{ position: "relative", flexShrink: 0, lineHeight: 0 }}
                      >
                        <img
                          src={img}
                          alt={`Catalogue ${i + 1}`}
                          style={{
                            width: 52,
                            height: 52,
                            objectFit: "cover",
                            borderRadius: 8,
                            border: `2px solid ${i === catalogueIndex ? accentColor : "transparent"}`,
                            cursor: "pointer",
                          }}
                        />
                        <button
                          type="button"
                          aria-label="Remove photo"
                          onClick={(e) => {
                            e.stopPropagation();
                            setCatalogueImages((imgs) => imgs.filter((_, idx) => idx !== i));
                            setCatalogueIndex((idx) => Math.max(0, Math.min(idx, catalogueImages.length - 2)));
                          }}
                          style={{
                            position: "absolute",
                            top: -6,
                            right: -6,
                            width: 16,
                            height: 16,
                            borderRadius: "50%",
                            background: "rgba(0,0,0,0.75)",
                            color: "#FFFFFF",
                            border: "none",
                            fontSize: 10,
                            lineHeight: "16px",
                            cursor: "pointer",
                            padding: 0,
                          }}
                        >
                          ×
                        </button>
                      </div>
                    ))
                  )}
                </div>
                <button
                  type="button"
                  aria-label="Next photo"
                  onClick={() =>
                    setCatalogueIndex((i) => Math.min(Math.max(catalogueImages.length - 1, 0), i + 1))
                  }
                  disabled={catalogueImages.length === 0}
                  style={arrowBtnStyle}
                >
                  ›
                </button>
                <label
                  style={{
                    background: catalogueUploading ? "rgba(37,99,235,0.3)" : "rgba(255,255,255,0.08)",
                    color: "#FFFFFF",
                    border: "1px solid rgba(255,255,255,0.12)",
                    borderRadius: 8,
                    padding: "0.45rem 0.75rem",
                    fontSize: "0.72rem",
                    fontWeight: 700,
                    cursor: catalogueUploading ? "wait" : "pointer",
                    whiteSpace: "nowrap",
                  }}
                >
                  {catalogueUploading ? "Uploading…" : "+ ADD"}
                  <input
                    type="file"
                    accept={IMAGE_ACCEPT}
                    multiple
                    disabled={catalogueUploading}
                    style={{ display: "none" }}
                    onChange={(e) => {
                      const files = e.target.files;
                      e.target.value = "";
                      void handleCatalogueUpload(files);
                    }}
                  />
                </label>
              </div>
            </StoreSection>

            {/* Store status */}
            <StoreSection title="Store status" hint="Turn this on to accept new orders">
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                <div>
                  <div style={{ fontSize: "0.78rem", fontWeight: 600, color: "#FFFFFF" }}>Open for orders</div>
                  <div style={{ fontSize: "0.66rem", color: "#94A3B8", marginTop: 2 }}>
                    Buyers can browse and place orders from your shop.
                  </div>
                </div>
                <ToggleSwitch checked={openForOrders} onChange={setOpenForOrders} />
              </div>
            </StoreSection>

            {/* Contact */}
            <StoreSection title="Contact" hint="How customers can reach you">
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.5rem" }}>
                <div>
                  <label style={labelStyle}>EMAIL</label>
                  <input
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    style={inputStyle}
                    placeholder="you@business.com"
                  />
                </div>
                <div>
                  <label style={labelStyle}>WHATSAPP</label>
                  <input
                    value={whatsappNumber}
                    onChange={(e) => setWhatsappNumber(e.target.value)}
                    style={inputStyle}
                    placeholder="+91 98765 43210"
                  />
                </div>
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.5rem" }}>
                <div>
                  <label style={labelStyle}>PHONE</label>
                  <input value={phone} onChange={(e) => setPhone(e.target.value)} style={inputStyle} />
                </div>
                <div>
                  <label style={labelStyle}>CITY</label>
                  <input value={city} onChange={(e) => setCity(e.target.value)} style={inputStyle} />
                </div>
              </div>
              <div>
                <label style={labelStyle}>ADDRESS</label>
                <input value={address} onChange={(e) => setAddress(e.target.value)} style={inputStyle} />
              </div>
            </StoreSection>

            {/* Your Slug */}
            <StoreSection title="Your Slug" hint="Your shop link — the old link redirects for 90 days after a change">
              <div>
                <label style={labelStyle}>YOUR SLUG</label>
                <input
                  value={slugValue}
                  onChange={(e) => setSlugValue(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ""))}
                  style={inputStyle}
                  placeholder="my-store"
                />
              </div>
              <div style={{ fontSize: "0.66rem", color: "#64748B", lineHeight: 1.5, wordBreak: "break-all" }}>
                {workspace.links.shopUrl.replace(workspace.portal.slug, slugValue || workspace.portal.slug)}
              </div>
            </StoreSection>

            {/* Footer & policies */}
            <StoreSection title="Footer & policies" hint="Set clear expectations and build trust with your customers">
              <div>
                <label style={labelStyle}>REFUND POLICY</label>
                <textarea
                  rows={3}
                  value={refundPolicy}
                  onChange={(e) => setRefundPolicy(e.target.value)}
                  style={{ ...inputStyle, resize: "vertical" }}
                  placeholder="Clearly explain how refunds and cancellations work…"
                />
              </div>
              <div>
                <label style={labelStyle}>TERMS &amp; CONDITIONS</label>
                <textarea
                  rows={3}
                  value={termsPolicy}
                  onChange={(e) => setTermsPolicy(e.target.value)}
                  style={{ ...inputStyle, resize: "vertical" }}
                  placeholder="Set the rules for purchases, downloads, and service use…"
                />
              </div>
              <div>
                <label style={labelStyle}>PRIVACY POLICY</label>
                <textarea
                  rows={3}
                  value={privacyPolicy}
                  onChange={(e) => setPrivacyPolicy(e.target.value)}
                  style={{ ...inputStyle, resize: "vertical" }}
                  placeholder="Explain what customer information you collect and how you use it…"
                />
              </div>
            </StoreSection>
            </div>
          </AccordionItem>
          </div>

          {/* 2. Products (Categories + inline product editor) */}
          <AccordionItem
            title="Products"
            icon={<ProductBoxIcon />}
            isOpen={openSection === "products"}
            onClick={() => toggle("products")}
          >
            <div style={{ display: "flex", flexDirection: "column", gap: "1.15rem" }}>
              {/* ── Categories ─────────────────────────────────────────────── */}
              <div>
                <div style={{ fontSize: "0.85rem", fontWeight: 700, color: "#FFFFFF" }}>
                  Categories
                </div>
                <div style={{ fontSize: "0.68rem", color: "#64748B", marginTop: 2, lineHeight: 1.45 }}>
                  Group your products (e.g. Starters, Mains, Drinks). Customers see these as a menu.
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: "0.45rem", marginTop: "0.65rem" }}>
                  {categories.length === 0 ? (
                    <div style={{ fontSize: "0.7rem", color: "#64748B", padding: "0.35rem 0" }}>
                      No categories yet — add your first one below.
                    </div>
                  ) : (
                    categories.map((c, idx) => {
                      const count = products.filter((p) => p.categoryId === c.id).length;
                      return (
                        <div
                          key={c.id}
                          draggable={editingCatId !== c.id}
                          onDragStart={() => setDragCatId(c.id)}
                          onDragEnd={() => setDragCatId(null)}
                          onDragOver={(e) => e.preventDefault()}
                          onDrop={() => {
                            if (dragCatId && dragCatId !== c.id) {
                              void moveCategory(dragCatId, idx);
                              setDragCatId(null);
                            }
                          }}
                          style={{
                            display: "flex",
                            alignItems: "center",
                            gap: 8,
                            background:
                              dragCatId === c.id ? "rgba(99,102,241,0.12)" : "rgba(255,255,255,0.03)",
                            border: "1px solid rgba(255,255,255,0.07)",
                            borderRadius: 10,
                            padding: "0.5rem 0.65rem",
                          }}
                        >
                          <span
                            title="Drag to reorder"
                            style={{
                              color: "#475569",
                              cursor: "grab",
                              fontSize: "0.85rem",
                              lineHeight: 1,
                              flexShrink: 0,
                            }}
                          >
                            ⣿
                          </span>
                          <div
                            style={{
                              width: 30,
                              height: 30,
                              borderRadius: 8,
                              background: "rgba(99,102,241,0.15)",
                              border: "1px solid rgba(129,140,248,0.3)",
                              display: "grid",
                              placeItems: "center",
                              color: "#A5B4FC",
                              fontSize: "0.75rem",
                              fontWeight: 800,
                              flexShrink: 0,
                            }}
                          >
                            {c.name.charAt(0).toUpperCase()}
                          </div>
                          {editingCatId === c.id ? (
                            <input
                              value={editingCatName}
                              onChange={(e) => setEditingCatName(e.target.value)}
                              onBlur={() => void renameCategory(c.id)}
                              onKeyDown={(e) => {
                                if (e.key === "Enter") void renameCategory(c.id);
                                if (e.key === "Escape") setEditingCatId(null);
                              }}
                              autoFocus
                              style={{ ...inputStyle, padding: "0.35rem 0.55rem", fontSize: "0.73rem" }}
                            />
                          ) : (
                            <div style={{ flex: 1, minWidth: 0 }}>
                              <div
                                style={{
                                  fontSize: "0.75rem",
                                  fontWeight: 600,
                                  color: "#FFFFFF",
                                  whiteSpace: "nowrap",
                                  overflow: "hidden",
                                  textOverflow: "ellipsis",
                                }}
                              >
                                {c.name}
                              </div>
                              <div style={{ fontSize: "0.63rem", color: "#94A3B8", marginTop: 1 }}>
                                {count} item{count === 1 ? "" : "s"}
                              </div>
                            </div>
                          )}
                          <button
                            type="button"
                            aria-label={`Rename ${c.name}`}
                            title="Rename"
                            onClick={() => {
                              setEditingCatId(c.id);
                              setEditingCatName(c.name);
                            }}
                            style={smallIconBtnStyle}
                          >
                            ✎
                          </button>
                          <button
                            type="button"
                            aria-label={`Delete ${c.name}`}
                            title="Delete"
                            onClick={() => void deleteCategory(c.id)}
                            style={{ ...smallIconBtnStyle, color: "#F87171" }}
                          >
                            🗑
                          </button>
                        </div>
                      );
                    })
                  )}
                </div>
                <div style={{ display: "flex", gap: "0.5rem", marginTop: "0.65rem" }}>
                  <input
                    value={newCatName}
                    onChange={(e) => setNewCatName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") void addCategory();
                    }}
                    style={inputStyle}
                    placeholder="New category (e.g. Desserts)"
                  />
                  <button
                    type="button"
                    onClick={() => void addCategory()}
                    style={{
                      background: "rgba(255,255,255,0.08)",
                      color: "#FFFFFF",
                      border: "1px solid rgba(255,255,255,0.12)",
                      borderRadius: 8,
                      padding: "0.5rem 0.9rem",
                      fontSize: "0.72rem",
                      fontWeight: 700,
                      cursor: "pointer",
                      whiteSpace: "nowrap",
                    }}
                  >
                    + Add
                  </button>
                </div>
              </div>

              {/* ── Products ────────────────────────────────────────────────── */}
              <div>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                  <div style={{ fontSize: "0.85rem", fontWeight: 700, color: "#FFFFFF" }}>
                    Products ({products.length}/100)
                  </div>
                  <div style={{ display: "flex", gap: "0.45rem" }}>
                    <button
                      type="button"
                      onClick={() => setAiModalOpen(true)}
                      title="Generate products with AI"
                      style={{
                        background: "linear-gradient(135deg, rgba(236,72,153,0.2) 0%, rgba(139,92,246,0.2) 100%)",
                        color: "#E9D5FF",
                        border: "1px solid rgba(139,92,246,0.4)",
                        borderRadius: 8,
                        padding: "0.45rem 0.75rem",
                        fontSize: "0.72rem",
                        fontWeight: 700,
                        cursor: "pointer",
                        whiteSpace: "nowrap",
                      }}
                    >
                      ✨ AI
                    </button>
                    <button
                      type="button"
                      onClick={() => openAddModal()}
                      style={{
                        background: "#2563EB",
                        color: "#FFFFFF",
                        border: "none",
                        borderRadius: 8,
                        padding: "0.45rem 0.85rem",
                        fontSize: "0.72rem",
                        fontWeight: 700,
                        cursor: "pointer",
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 5,
                        whiteSpace: "nowrap",
                      }}
                    >
                      <span>+</span> Add
                    </button>
                  </div>
                </div>

                <div style={{ display: "flex", flexDirection: "column", gap: "0.55rem", marginTop: "0.65rem" }}>
                  {/* ── Inline product editor (Add / Edit) ──────────────────── */}
                  {manualAddOpen && (
                    <div
                      style={{
                        background: "rgba(99,102,241,0.08)",
                        border: "1px solid rgba(129,140,248,0.45)",
                        borderRadius: 12,
                        padding: "0.85rem",
                        display: "flex",
                        flexDirection: "column",
                        gap: "0.85rem",
                      }}
                    >
                      {/* Card header: thumbnail, name, type, close */}
                      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                        <img
                          src={formImageUrl || imageForProduct(formName, formType)}
                          alt=""
                          style={{ width: 34, height: 34, borderRadius: 8, objectFit: "cover", flexShrink: 0 }}
                        />
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div
                            style={{
                              fontSize: "0.78rem",
                              fontWeight: 700,
                              color: "#FFFFFF",
                              whiteSpace: "nowrap",
                              overflow: "hidden",
                              textOverflow: "ellipsis",
                            }}
                          >
                            {formName.trim() || "New product"}
                          </div>
                          <div style={{ fontSize: "0.62rem", color: "#A5B4FC" }}>{TYPE_LABEL[formType]}</div>
                        </div>
                        <button
                          type="button"
                          aria-label="Close editor"
                          onClick={() => {
                            setManualAddOpen(false);
                            setEditingProductId(null);
                          }}
                          style={smallIconBtnStyle}
                        >
                          ✕
                        </button>
                      </div>

                      {/* Suggested products & services (new items only) */}
                      {!editingProductId && suggestionGroups.length > 0 && (
                        <div>
                          <button
                            type="button"
                            onClick={() => setSuggestOpen((v) => !v)}
                            aria-expanded={suggestOpen}
                            style={{
                              width: "100%",
                              display: "flex",
                              alignItems: "center",
                              justifyContent: "space-between",
                              gap: 8,
                              background:
                                "linear-gradient(135deg, rgba(139,92,246,0.18) 0%, rgba(236,72,153,0.12) 100%)",
                              border: "1px solid rgba(139,92,246,0.45)",
                              borderRadius: 10,
                              padding: "0.55rem 0.75rem",
                              color: "#E9D5FF",
                              fontSize: "0.72rem",
                              fontWeight: 700,
                              cursor: "pointer",
                              textAlign: "left",
                            }}
                          >
                            <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                              ✨ Suggested for {INDUSTRY_LABEL[businessType]}
                            </span>
                            <span style={{ fontSize: "0.62rem", color: "#C4B5FD", flexShrink: 0 }}>
                              {suggestOpen
                                ? "Hide ▲"
                                : `${suggestionGroups.reduce((n, g) => n + g.items.length, 0)} ideas ▼`}
                            </span>
                          </button>
                          {suggestOpen && (
                            <div
                              className="product-list-scroll"
                              style={{
                                maxHeight: 190,
                                overflowY: "auto",
                                marginTop: "0.5rem",
                                display: "flex",
                                flexWrap: "wrap",
                                gap: 6,
                                paddingRight: 2,
                              }}
                            >
                              {suggestionGroups.map((group) =>
                                group.items.map((item) => (
                                  <button
                                    key={`${group.name}-${item.name}`}
                                    type="button"
                                    onClick={() => applySuggestion(item)}
                                    disabled={item.already}
                                    title={`${item.name} · ₹${item.price} — ${group.name}`}
                                    style={{
                                      background: item.already
                                        ? "rgba(255,255,255,0.02)"
                                        : "rgba(255,255,255,0.05)",
                                      border: "1px solid rgba(255,255,255,0.1)",
                                      borderRadius: 8,
                                      padding: "0.35rem 0.6rem",
                                      fontSize: "0.68rem",
                                      fontWeight: 600,
                                      color: "#E2E8F0",
                                      cursor: item.already ? "default" : "pointer",
                                      opacity: item.already ? 0.5 : 1,
                                    }}
                                  >
                                    {item.name} · ₹{item.price}
                                  </button>
                                )),
                              )}
                            </div>
                          )}
                        </div>
                      )}

                      {/* PHOTOS & VIDEOS */}
                      <div>
                        <label style={labelStyle}>PHOTOS &amp; VIDEOS</label>
                        <div style={{ fontSize: "0.66rem", color: "#94A3B8", lineHeight: 1.45, marginBottom: "0.5rem" }}>
                          Upload images or paste YouTube videos. The first photo is the main photo.
                        </div>
                        <div style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem", alignItems: "center" }}>
                          {[formImageUrl, ...formImages].filter(Boolean).map((img, i) => (
                            <div key={`${img}-${i}`} style={{ position: "relative", lineHeight: 0 }}>
                              <img
                                src={img}
                                alt={`Product ${i + 1}`}
                                style={{
                                  width: 54,
                                  height: 54,
                                  objectFit: "cover",
                                  borderRadius: 8,
                                  border:
                                    i === 0
                                      ? "2px solid rgba(129,140,248,0.6)"
                                      : "1px solid rgba(255,255,255,0.12)",
                                }}
                              />
                              {i === 0 && (
                                <span
                                  style={{
                                    position: "absolute",
                                    bottom: 3,
                                    left: 3,
                                    fontSize: "0.5rem",
                                    fontWeight: 800,
                                    letterSpacing: "0.06em",
                                    background: "rgba(0,0,0,0.65)",
                                    color: "#FFFFFF",
                                    borderRadius: 3,
                                    padding: "1px 4px",
                                    lineHeight: 1.3,
                                  }}
                                >
                                  MAIN
                                </span>
                              )}
                              <button
                                type="button"
                                aria-label="Remove photo"
                                onClick={() => removeProductPhoto(img)}
                                style={{
                                  position: "absolute",
                                  top: -6,
                                  right: -6,
                                  width: 16,
                                  height: 16,
                                  borderRadius: "50%",
                                  background: "#EF4444",
                                  color: "#FFFFFF",
                                  border: "none",
                                  fontSize: 10,
                                  lineHeight: "16px",
                                  cursor: "pointer",
                                  padding: 0,
                                }}
                              >
                                ×
                              </button>
                            </div>
                          ))}
                          <label
                            style={{
                              width: 54,
                              height: 54,
                              borderRadius: 8,
                              border: "1px dashed rgba(255,255,255,0.25)",
                              display: "grid",
                              placeItems: "center",
                              color: "#94A3B8",
                              fontSize: "0.56rem",
                              fontWeight: 700,
                              textAlign: "center",
                              cursor: formUploading ? "wait" : "pointer",
                              lineHeight: 1.3,
                              padding: 4,
                              flexShrink: 0,
                            }}
                          >
                            {formUploading ? `${formUploadPct}%` : "+ Add photo"}
                            <input
                              type="file"
                              accept={IMAGE_ACCEPT}
                              disabled={formUploading}
                              style={{ display: "none" }}
                              onChange={(e) => {
                                const file = e.target.files?.[0];
                                e.target.value = "";
                                void uploadProductPhoto(file);
                              }}
                            />
                          </label>
                        </div>
                        <div style={{ display: "flex", gap: "0.5rem", marginTop: "0.55rem" }}>
                          <input
                            value={formVideoInput}
                            onChange={(e) => setFormVideoInput(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                e.preventDefault();
                                addProductVideo();
                              }
                            }}
                            style={{ ...inputStyle, flex: 1 }}
                            placeholder="▶ Paste a YouTube link…"
                          />
                          <button
                            type="button"
                            onClick={addProductVideo}
                            style={{
                              background: "rgba(255,255,255,0.08)",
                              color: "#FFFFFF",
                              border: "1px solid rgba(255,255,255,0.12)",
                              borderRadius: 8,
                              padding: "0.5rem 0.85rem",
                              fontSize: "0.72rem",
                              fontWeight: 700,
                              cursor: "pointer",
                              whiteSpace: "nowrap",
                            }}
                          >
                            Add video
                          </button>
                        </div>
                        {formVideoUrl ? (
                          <div
                            style={{
                              fontSize: "0.63rem",
                              color: "#34D399",
                              marginTop: "0.45rem",
                              display: "flex",
                              alignItems: "center",
                              gap: 6,
                            }}
                          >
                            <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                              🎬 {formVideoUrl}
                            </span>
                            <button
                              type="button"
                              aria-label="Remove video"
                              onClick={() => setFormVideoUrl("")}
                              style={{ ...smallIconBtnStyle, color: "#F87171" }}
                            >
                              ✕
                            </button>
                          </div>
                        ) : null}
                      </div>

                      {/* NAME */}
                      <div>
                        <label style={labelStyle}>NAME</label>
                        <input
                          value={formName}
                          onChange={(e) => {
                            setFormName(e.target.value);
                            // The photo follows the product until the owner picks one.
                            if (!formImageTouched) setFormImageUrl(imageForProduct(e.target.value, formType));
                          }}
                          style={inputStyle}
                          placeholder="e.g. Brand Lift Blueprint"
                        />
                      </div>

                      {/* DESCRIPTION */}
                      <div>
                        <label style={labelStyle}>DESCRIPTION</label>
                        <textarea
                          rows={3}
                          value={formDesc}
                          onChange={(e) => setFormDesc(e.target.value)}
                          style={{ ...inputStyle, resize: "vertical" }}
                          placeholder="What does the customer get?"
                        />
                      </div>

                      {/* PRICE / COMPARE-AT */}
                      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.55rem" }}>
                        <div>
                          <label style={labelStyle}>PRICE (₹)</label>
                          <input
                            inputMode="numeric"
                            value={formPrice}
                            onChange={(e) => setFormPrice(e.target.value.replace(/\D/g, ""))}
                            style={inputStyle}
                            placeholder="24999"
                          />
                        </div>
                        <div>
                          <label style={labelStyle}>COMPARE-AT (MRP)</label>
                          <input
                            inputMode="numeric"
                            value={formComparePrice}
                            onChange={(e) => setFormComparePrice(e.target.value.replace(/\D/g, ""))}
                            style={inputStyle}
                            placeholder="Optional"
                          />
                        </div>
                      </div>

                      {/* Pay what you want */}
                      <div
                        style={{
                          background: "rgba(16,185,129,0.08)",
                          border: "1px solid rgba(16,185,129,0.25)",
                          borderRadius: 10,
                          padding: "0.65rem 0.75rem",
                          display: "flex",
                          flexDirection: "column",
                          gap: "0.55rem",
                        }}
                      >
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                          <div>
                            <div style={{ fontSize: "0.75rem", fontWeight: 700, color: "#FFFFFF" }}>
                              Pay what you want
                            </div>
                            <div style={{ fontSize: "0.63rem", color: "#94A3B8", marginTop: 2, lineHeight: 1.4 }}>
                              Let customers pay their own price in a range.
                            </div>
                          </div>
                          <ToggleSwitch checked={formPayWhatYouWant} onChange={setFormPayWhatYouWant} />
                        </div>
                        {formPayWhatYouWant ? (
                          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.55rem" }}>
                            <div>
                              <label style={labelStyle}>MIN (₹)</label>
                              <input
                                inputMode="numeric"
                                value={formPwYWMin}
                                onChange={(e) => setFormPwYWMin(e.target.value.replace(/\D/g, ""))}
                                style={inputStyle}
                                placeholder="1999"
                              />
                            </div>
                            <div>
                              <label style={labelStyle}>MAX (₹)</label>
                              <input
                                inputMode="numeric"
                                value={formPwYWMax}
                                onChange={(e) => setFormPwYWMax(e.target.value.replace(/\D/g, ""))}
                                style={inputStyle}
                                placeholder="24999"
                              />
                            </div>
                          </div>
                        ) : null}
                      </div>

                      {/* CATEGORY */}
                      <div>
                        <label style={labelStyle}>CATEGORY</label>
                        <select
                          value={formCatId}
                          onChange={(e) => setFormCatId(e.target.value)}
                          style={inputStyle}
                        >
                          <option value="">No category</option>
                          {categories.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name}
                            </option>
                          ))}
                        </select>
                        {newCatName.trim() ? (
                          <div style={{ fontSize: "0.62rem", color: "#FCD34D", marginTop: 4 }}>
                            Saving will also create the category “{newCatName.trim()}”.
                          </div>
                        ) : null}
                      </div>

                      {/* PRODUCT TYPE / BADGE */}
                      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.55rem" }}>
                        <div>
                          <label style={labelStyle}>PRODUCT TYPE</label>
                          <select
                            value={formType}
                            onChange={(e) => {
                              const next = e.target.value as typeof formType;
                              setFormType(next);
                              if (!formImageTouched) setFormImageUrl(imageForProduct(formName, next));
                            }}
                            style={inputStyle}
                          >
                            <option value="menu_item">Menu Item (Food/Beverage)</option>
                            <option value="service">Service (Consulting/Salon)</option>
                            <option value="physical">Physical Goods</option>
                            <option value="digital">Digital Product</option>
                          </select>
                        </div>
                        <div>
                          <label style={labelStyle}>BADGE</label>
                          <select
                            value={formBadge}
                            onChange={(e) => setFormBadge(e.target.value)}
                            style={inputStyle}
                          >
                            <option value="">No badge</option>
                            <option value="bestseller">Bestseller (Orange)</option>
                            <option value="chefs_pick">Chef&apos;s pick</option>
                            <option value="new">New Item</option>
                          </select>
                        </div>
                      </div>

                      {/* Availability */}
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                        <div style={{ fontSize: "0.75rem", fontWeight: 600, color: "#FFFFFF" }}>
                          Available to customers
                        </div>
                        <ToggleSwitch checked={formAvailable} onChange={setFormAvailable} />
                      </div>

                      {/* Actions */}
                      <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, alignItems: "center" }}>
                        {editingProductId ? (
                          <button
                            type="button"
                            onClick={() => void deleteProduct(editingProductId)}
                            style={{
                              background: "rgba(239,68,68,0.15)",
                              color: "#F87171",
                              border: "none",
                              borderRadius: 8,
                              padding: "0.5rem 0.9rem",
                              fontSize: "0.73rem",
                              fontWeight: 700,
                              cursor: "pointer",
                              marginRight: "auto",
                            }}
                          >
                            Delete
                          </button>
                        ) : null}
                        <button
                          type="button"
                          onClick={() => {
                            setManualAddOpen(false);
                            setEditingProductId(null);
                          }}
                          style={cancelBtnStyle}
                        >
                          Cancel
                        </button>
                        <button type="button" disabled={busy} onClick={submitProductForm} style={saveBtnStyle}>
                          {busy ? "Saving…" : editingProductId ? "Save Changes" : "Add to Store"}
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Product rows */}
                  {products.length === 0 && !manualAddOpen ? (
                    <div style={{ fontSize: "0.72rem", color: "#64748B", textAlign: "center", padding: "1.25rem 0" }}>
                      No products yet — click “+ Add” or “✨ AI” to stock your store.
                    </div>
                  ) : (
                    products
                      .filter((p) => !(manualAddOpen && editingProductId === p.id))
                      .map((p) => {
                        const catName = categories.find((c) => c.id === p.categoryId)?.name || "Uncategorized";
                        return (
                          <div
                            key={p.id}
                            style={{
                              background: "rgba(255,255,255,0.03)",
                              border: "1px solid rgba(255,255,255,0.06)",
                              borderRadius: 10,
                              padding: "0.6rem 0.75rem",
                              display: "flex",
                              alignItems: "center",
                              justifyContent: "space-between",
                              gap: 8,
                              fontSize: "0.75rem",
                            }}
                          >
                            <div style={{ flex: 1, overflow: "hidden" }}>
                              <div style={{ display: "flex", alignItems: "center", gap: 6, overflow: "hidden" }}>
                                <div style={{ fontWeight: 700, color: "#FFFFFF", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                                  {p.name}
                                </div>
                                {p.status === "draft" && (
                                  <span
                                    style={{
                                      fontSize: "0.58rem",
                                      fontWeight: 800,
                                      letterSpacing: "0.06em",
                                      textTransform: "uppercase",
                                      background: "rgba(245,158,11,0.15)",
                                      color: "#F59E0B",
                                      border: "1px solid rgba(245,158,11,0.35)",
                                      borderRadius: 4,
                                      padding: "1px 5px",
                                      flexShrink: 0,
                                    }}
                                    title="Draft — hidden from buyers until you click Publish"
                                  >
                                    Draft
                                  </span>
                                )}
                              </div>
                              <div style={{ fontSize: "0.68rem", color: "#94A3B8", marginTop: 2 }}>
                                ₹{p.price}
                                {p.payWhatYouWant?.enabled ? (
                                  <span style={{ color: "#34D399" }}> · Pay what you want</span>
                                ) : null}{" "}
                                · <span style={{ color: "#818CF8" }}>{catName}</span>
                              </div>
                            </div>

                            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                              <button
                                type="button"
                                onClick={() => toggleAvailability(p)}
                                style={{
                                  fontSize: "0.65rem",
                                  padding: "2px 6px",
                                  borderRadius: 4,
                                  background: p.isAvailable ? "rgba(16,185,129,0.15)" : "rgba(239,68,68,0.15)",
                                  color: p.isAvailable ? "#34D399" : "#F87171",
                                  border: "none",
                                  cursor: "pointer",
                                }}
                              >
                                {p.isAvailable ? "Available" : "Hidden"}
                              </button>
                              <button
                                type="button"
                                onClick={() => openAddModal(p)}
                                style={{
                                  background: "rgba(255,255,255,0.08)",
                                  color: "#FFFFFF",
                                  border: "none",
                                  borderRadius: 4,
                                  padding: "2px 6px",
                                  fontSize: "0.65rem",
                                  cursor: "pointer",
                                }}
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                onClick={() => void deleteProduct(p.id)}
                                style={{
                                  background: "none",
                                  color: "#EF4444",
                                  border: "none",
                                  fontSize: "0.7rem",
                                  cursor: "pointer",
                                  padding: "2px",
                                }}
                              >
                                ✕
                              </button>
                            </div>
                          </div>
                        );
                      })
                  )}
                </div>
              </div>
            </div>
          </AccordionItem>

          {/* 3. Sell / Inquiry (Store mode + enquiry form designer) */}
          <AccordionItem
            title="Sell / Inquiry"
            icon={<SellInquiryIcon />}
            isOpen={openSection === "sell"}
            onClick={() => toggle("sell")}
          >
            <div style={{ display: "flex", flexDirection: "column", gap: "0.85rem" }}>
              {/* ── Store mode ─────────────────────────────────────────────── */}
              <StoreSection
                title="Store mode"
                icon={<span>🛍️</span>}
                hint="Choose how customers act on your products."
              >
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.55rem" }}>
                  {(
                    [
                      {
                        mode: "instant",
                        icon: "🛒",
                        title: "Sell",
                        desc: "Cart & checkout. Customers add products and place an order.",
                      },
                      {
                        mode: "inquiry",
                        icon: "💬",
                        title: "Inquiry",
                        desc: "No checkout. Opening a product opens a form you design.",
                      },
                    ] as const
                  ).map((opt) => {
                    const selected = sellMode === opt.mode;
                    return (
                      <button
                        key={opt.mode}
                        type="button"
                        onClick={() => setSellMode(opt.mode)}
                        style={{
                          position: "relative",
                          textAlign: "left",
                          padding: "0.75rem",
                          borderRadius: 12,
                          background: selected ? "rgba(99,102,241,0.14)" : "rgba(255,255,255,0.03)",
                          border: selected
                            ? "1px solid rgba(129,140,248,0.7)"
                            : "1px solid rgba(255,255,255,0.08)",
                          cursor: "pointer",
                          display: "flex",
                          flexDirection: "column",
                          gap: 6,
                        }}
                      >
                        {selected ? (
                          <span
                            style={{
                              position: "absolute",
                              top: 8,
                              right: 8,
                              color: "#A5B4FC",
                              fontSize: "0.8rem",
                              fontWeight: 800,
                              lineHeight: 1,
                            }}
                          >
                            ✓
                          </span>
                        ) : null}
                        <span style={{ fontSize: "1rem", lineHeight: 1 }}>{opt.icon}</span>
                        <span style={{ fontSize: "0.78rem", fontWeight: 700, color: "#FFFFFF" }}>
                          {opt.title}
                        </span>
                        <span style={{ fontSize: "0.62rem", color: "#94A3B8", lineHeight: 1.45 }}>
                          {opt.desc}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {/* WhatsApp One-Tap Order applies to Sell (checkout) orders. */}
                {sellMode === "instant" ? (
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      padding: "0.6rem 0.75rem",
                      background: "rgba(16,185,129,0.08)",
                      borderRadius: 8,
                      border: "1px solid rgba(16,185,129,0.2)",
                    }}
                  >
                    <div>
                      <div style={{ fontSize: "0.75rem", fontWeight: 700, color: "#34D399" }}>
                        WhatsApp One-Tap Order
                      </div>
                      <div style={{ fontSize: "0.66rem", color: "#94A3B8" }}>
                        Pre-fills items &amp; total in WhatsApp message
                      </div>
                    </div>
                    <ToggleSwitch checked={whatsappOrderEnabled} onChange={setWhatsappOrderEnabled} />
                  </div>
                ) : null}
              </StoreSection>

              {/* ── Inquiry form text ──────────────────────────────────────── */}
              <StoreSection title="Inquiry form text" icon={<span>✉️</span>}>
                <div>
                  <label style={labelStyle}>ACTION BUTTON LABEL</label>
                  <input
                    value={inqButtonLabel}
                    onChange={(e) => setInqButtonLabel(e.target.value)}
                    style={inputStyle}
                    placeholder="Inquire"
                  />
                </div>
                <div>
                  <label style={labelStyle}>FORM TITLE</label>
                  <input
                    value={inqFormTitle}
                    onChange={(e) => setInqFormTitle(e.target.value)}
                    style={inputStyle}
                    placeholder="Send an enquiry"
                  />
                </div>
                <div>
                  <label style={labelStyle}>FORM SUBTITLE</label>
                  <textarea
                    rows={2}
                    value={inqFormSubtitle}
                    onChange={(e) => setInqFormSubtitle(e.target.value)}
                    style={{ ...inputStyle, resize: "vertical" }}
                    placeholder="Fill in your details and we'll get back to you shortly."
                  />
                </div>
                <div>
                  <label style={labelStyle}>SUBMIT BUTTON LABEL</label>
                  <input
                    value={inqSubmitLabel}
                    onChange={(e) => setInqSubmitLabel(e.target.value)}
                    style={inputStyle}
                    placeholder="Send enquiry"
                  />
                </div>
                <div>
                  <label style={labelStyle}>SUCCESS MESSAGE</label>
                  <textarea
                    rows={3}
                    value={inqSuccessMessage}
                    onChange={(e) => setInqSuccessMessage(e.target.value)}
                    style={{ ...inputStyle, resize: "vertical" }}
                    placeholder="Thanks! We've received your enquiry and will be in touch soon."
                  />
                </div>
              </StoreSection>

              {/* ── Form fields ────────────────────────────────────────────── */}
              <StoreSection
                title="Form fields"
                icon={<span>⚙️</span>}
                hint="Turn fields on or off, mark them required, and add your own. The product name is always included automatically."
                action={
                  <button
                    type="button"
                    onClick={addInquiryField}
                    style={{
                      background: "#2563EB",
                      color: "#FFFFFF",
                      border: "none",
                      borderRadius: 8,
                      padding: "0.45rem 0.85rem",
                      fontSize: "0.72rem",
                      fontWeight: 700,
                      cursor: "pointer",
                      whiteSpace: "nowrap",
                    }}
                  >
                    + Add field
                  </button>
                }
              >
                <div style={{ display: "flex", flexDirection: "column", gap: "0.45rem" }}>
                  {inqFields.map((f) => (
                    <div key={f.id}>
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: 8,
                          background: "rgba(255,255,255,0.03)",
                          border: "1px solid rgba(255,255,255,0.07)",
                          borderRadius: 10,
                          padding: "0.5rem 0.65rem",
                        }}
                      >
                        <ToggleSwitch
                          checked={f.enabled}
                          onChange={(c) => updateInquiryField(f.id, { enabled: c })}
                        />
                        <div
                          style={{
                            width: 28,
                            height: 28,
                            borderRadius: 8,
                            background: "rgba(99,102,241,0.15)",
                            border: "1px solid rgba(129,140,248,0.3)",
                            display: "grid",
                            placeItems: "center",
                            fontSize: "0.72rem",
                            flexShrink: 0,
                          }}
                        >
                          {INQUIRY_FIELD_ICON[f.type]}
                        </div>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ fontSize: "0.75rem", fontWeight: 600, color: "#FFFFFF" }}>
                            {f.label}
                            {f.required ? <span style={{ color: "#F87171" }}> *</span> : null}
                          </div>
                          <div style={{ fontSize: "0.62rem", color: "#94A3B8", marginTop: 1 }}>
                            {INQUIRY_FIELD_HINT[f.type]}
                          </div>
                        </div>
                        <button
                          type="button"
                          aria-label={`Edit ${f.label}`}
                          title="Edit field"
                          onClick={() => setEditingFieldId(editingFieldId === f.id ? null : f.id)}
                          style={smallIconBtnStyle}
                        >
                          ✎
                        </button>
                      </div>

                      {/* Inline field editor */}
                      {editingFieldId === f.id ? (
                        <div
                          style={{
                            marginTop: 4,
                            padding: "0.65rem 0.75rem",
                            background: "rgba(99,102,241,0.08)",
                            border: "1px solid rgba(129,140,248,0.35)",
                            borderRadius: 10,
                            display: "flex",
                            flexDirection: "column",
                            gap: "0.55rem",
                          }}
                        >
                          <div>
                            <label style={labelStyle}>FIELD LABEL</label>
                            <input
                              value={f.label}
                              onChange={(e) => updateInquiryField(f.id, { label: e.target.value })}
                              style={inputStyle}
                            />
                          </div>
                          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.55rem" }}>
                            <div>
                              <label style={labelStyle}>FIELD TYPE</label>
                              <select
                                value={f.type}
                                onChange={(e) =>
                                  updateInquiryField(f.id, { type: e.target.value as InquiryField["type"] })
                                }
                                style={inputStyle}
                              >
                                <option value="name">Name</option>
                                <option value="phone">Phone</option>
                                <option value="email">Email</option>
                                <option value="date">Date</option>
                                <option value="text">Short text</option>
                                <option value="textarea">Long text</option>
                              </select>
                            </div>
                            <div>
                              <label style={labelStyle}>REQUIRED</label>
                              <div style={{ display: "flex", alignItems: "center", gap: 8, height: 34 }}>
                                <ToggleSwitch
                                  checked={f.required}
                                  onChange={(c) => updateInquiryField(f.id, { required: c })}
                                />
                                <span style={{ fontSize: "0.68rem", color: "#94A3B8" }}>
                                  {f.required ? "Buyers must fill this" : "Optional"}
                                </span>
                              </div>
                            </div>
                          </div>
                          <div style={{ display: "flex", justifyContent: "flex-end" }}>
                            <button
                              type="button"
                              onClick={() => removeInquiryField(f.id)}
                              style={{
                                background: "rgba(239,68,68,0.15)",
                                color: "#F87171",
                                border: "none",
                                borderRadius: 8,
                                padding: "0.45rem 0.85rem",
                                fontSize: "0.72rem",
                                fontWeight: 700,
                                cursor: "pointer",
                              }}
                            >
                              Delete field
                            </button>
                          </div>
                        </div>
                      ) : null}
                    </div>
                  ))}
                </div>
              </StoreSection>
            </div>
          </AccordionItem>

          {/* 4. Appearance — design tokens (plan §3–§4) */}
          <AccordionItem
            title="Appearance"
            icon={<AppearanceIcon />}
            isOpen={openSection === "appearance"}
            onClick={() => toggle("appearance")}
          >
            <div
              className="appearance-scroll"
              tabIndex={0}
              aria-label="Appearance settings — scrollable"
              style={{
                maxHeight: "min(62vh, 660px)",
                overflowY: "auto",
                overscrollBehavior: "contain",
                display: "flex",
                flexDirection: "column",
                gap: "0.85rem",
              }}
            >
              {/* Surprise me + Undo + Revert + saved indicator */}
              <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <button
                  type="button"
                  onClick={surpriseMe}
                  style={{
                    flex: 1,
                    minWidth: 160,
                    background: "linear-gradient(135deg, #EC4899, #8B5CF6)",
                    color: "#FFFFFF",
                    border: "none",
                    borderRadius: 10,
                    padding: "0.7rem 1rem",
                    fontSize: "0.78rem",
                    fontWeight: 800,
                    cursor: "pointer",
                  }}
                >
                  ✨ Surprise me — new store look
                </button>
                {undoAppearance ? (
                  <button
                    type="button"
                    onClick={() => {
                      setAppearance(undoAppearance);
                      setUndoAppearance(null);
                    }}
                    style={ghostBtnStyle}
                  >
                    ↩ Undo
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={() => setAppearance(lastSavedAppearance.current)}
                  disabled={!appearanceDirty}
                  style={{ ...ghostBtnStyle, opacity: appearanceDirty ? 1 : 0.5 }}
                >
                  Revert
                </button>
                <span
                  style={{
                    fontSize: "0.66rem",
                    fontWeight: 700,
                    whiteSpace: "nowrap",
                    color:
                      appearanceStatus === "saved"
                        ? "#34D399"
                        : appearanceStatus === "saving"
                          ? "#FBBF24"
                          : "#94A3B8",
                  }}
                >
                  {appearanceStatus === "saved" ? "● Saved" : appearanceStatus === "saving" ? "● Saving…" : "● Unsaved"}
                </span>
              </div>

              {/* Intro copy (plan §1.1) */}
              <div
                style={{
                  background: "rgba(99,102,241,0.08)",
                  border: "1px solid rgba(129,140,248,0.25)",
                  borderRadius: 12,
                  padding: "0.85rem 1rem",
                  fontSize: "0.72rem",
                  color: "#CBD5E1",
                  lineHeight: 1.6,
                }}
              >
                Pick a <b style={{ color: "#FFFFFF" }}>color</b> and a{" "}
                <b style={{ color: "#FFFFFF" }}>template</b> below — each template gives
                your store its own layout, fonts, colors and animated background, so every
                store looks unique. Your store restyles instantly in the preview.
              </div>

              {/* ── Colour: accent row + preset palettes ───────────────────── */}
              <StoreSection title="Colour" hint="Accent colour for buttons and badges, plus preset palettes.">
                <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
                  <button
                    type="button"
                    onClick={() => setAppearance((a) => ({ ...a, accent: "template" }))}
                    style={{
                      background:
                        appearance.accent === "template"
                          ? "rgba(255,255,255,0.16)"
                          : "rgba(255,255,255,0.06)",
                      color: "#FFFFFF",
                      border:
                        appearance.accent === "template"
                          ? "1px solid rgba(129,140,248,0.6)"
                          : "1px solid rgba(255,255,255,0.1)",
                      borderRadius: 8,
                      padding: "0.45rem 0.8rem",
                      fontSize: "0.72rem",
                      fontWeight: 700,
                      cursor: "pointer",
                    }}
                  >
                    Template default{appearance.accent === "template" ? " ✓" : ""}
                  </button>
                  {ACCENTS.map((a) => (
                    <button
                      key={a.color}
                      type="button"
                      title={a.name}
                      onClick={() => setAccent(a.color)}
                      style={{
                        width: 28,
                        height: 28,
                        borderRadius: 8,
                        background: a.color,
                        border:
                          appearance.accent === a.color
                            ? "2px solid #FFFFFF"
                            : "1px solid rgba(255,255,255,0.15)",
                        cursor: "pointer",
                        padding: 0,
                      }}
                    />
                  ))}
                  <label
                    title="Custom accent colour"
                    style={{
                      width: 28,
                      height: 28,
                      borderRadius: 8,
                      overflow: "hidden",
                      border: "1px solid rgba(255,255,255,0.18)",
                      cursor: "pointer",
                      background: "conic-gradient(#f00, #ff0, #0f0, #0ff, #00f, #f0f, #f00)",
                    }}
                  >
                    <input
                      type="color"
                      value={normaliseHex(accentColor) ?? "#F97316"}
                      onChange={(e) => setAccent(e.target.value.toUpperCase())}
                      style={{ opacity: 0, width: "100%", height: "100%", cursor: "pointer" }}
                    />
                  </label>
                </div>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "1fr 1fr",
                    gap: "0.45rem",
                    marginTop: "0.35rem",
                  }}
                >
                  {PALETTES.filter((p) => p.group === "preset").map((p) => (
                    <PaletteChip
                      key={p.id}
                      palette={p}
                      selected={!resolved.usingTemplateTokens && appearance.palette.id === p.id}
                      onSelect={() =>
                        // Theme brings its own accent (plan §2.2): picking a
                        // palette clears the accent override.
                        setAppearance((a) => ({
                          ...a,
                          palette: { type: "preset", id: p.id },
                          accent: "template",
                        }))
                      }
                    />
                  ))}
                  <PaletteChip
                    palette={null}
                    name="Template default"
                    selected={resolved.usingTemplateTokens}
                    onSelect={() =>
                      setAppearance((a) => ({ ...a, palette: { type: "template", id: "template" } }))
                    }
                  />
                </div>
              </StoreSection>

              {/* ── Layout: 15 wireframe cards (plan §5) ───────────────────── */}
              <StoreSection title="Layout" hint="How product cards are arranged in your store.">
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.45rem" }}>
                  {LAYOUTS.map((l) => (
                    <LayoutCard
                      key={l.id}
                      layout={l}
                      selected={appearance.layout === l.id}
                      onSelect={() => setAppearance((a) => ({ ...a, layout: l.id }))}
                    />
                  ))}
                </div>
              </StoreSection>

              {/* ── Finish: surface styling over the palette ───────────────── */}
              <StoreSection title="Finish" hint="Surface styling layered over your palette — never changes colours.">
                <div style={{ display: "flex", flexDirection: "column", gap: "0.45rem" }}>
                  {FINISHES.map((f) => {
                    const selected = appearance.finish === f.id;
                    return (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setAppearance((a) => ({ ...a, finish: f.id }))}
                        style={{
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          gap: 8,
                          textAlign: "left",
                          background: selected ? "rgba(99,102,241,0.14)" : "rgba(255,255,255,0.03)",
                          border: selected
                            ? "1px solid rgba(129,140,248,0.6)"
                            : "1px solid rgba(255,255,255,0.07)",
                          borderRadius: 10,
                          padding: "0.6rem 0.75rem",
                          cursor: "pointer",
                        }}
                      >
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontSize: "0.75rem", fontWeight: 700, color: "#FFFFFF" }}>
                            {f.name}
                          </div>
                          <div style={{ fontSize: "0.62rem", color: "#94A3B8", marginTop: 2, lineHeight: 1.4 }}>
                            {f.desc}
                          </div>
                        </div>
                        {selected ? (
                          <span style={{ color: "#A5B4FC", fontWeight: 800, flexShrink: 0 }}>✓</span>
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              </StoreSection>

              {/* ── Background: canvas tiles with live mini previews ───────── */}
              <StoreSection title="Background" hint="Store canvas — gradients, patterns and animated looks.">
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "0.45rem" }}>
                  <BackgroundTile
                    name="Template default"
                    css={previewTemplate.bg}
                    selected={appearance.background === "template"}
                    onSelect={() => setAppearance((a) => ({ ...a, background: "template" }))}
                  />
                  {STORE_BACKGROUNDS.map((b) => (
                    <BackgroundTile
                      key={b.id}
                      name={b.name}
                      css={b.css}
                      selected={appearance.background === b.id}
                      onSelect={() => setAppearance((a) => ({ ...a, background: b.id }))}
                    />
                  ))}
                  <BackgroundTile
                    name="Custom"
                    css={
                      appearance.background.startsWith(CUSTOM_BACKGROUND_PREFIX)
                        ? appearance.background.slice(CUSTOM_BACKGROUND_PREFIX.length)
                        : "conic-gradient(#f00, #ff0, #0f0, #0ff, #00f, #f0f, #f00)"
                    }
                    selected={appearance.background.startsWith(CUSTOM_BACKGROUND_PREFIX)}
                    onSelect={() => undefined}
                  >
                    <input
                      type="color"
                      value={
                        appearance.background.startsWith(CUSTOM_BACKGROUND_PREFIX)
                          ? appearance.background.slice(CUSTOM_BACKGROUND_PREFIX.length)
                          : "#7C3AED"
                      }
                      onChange={(e) =>
                        setAppearance((a) => ({
                          ...a,
                          background: makeCustomBackground(e.target.value),
                        }))
                      }
                      style={{ opacity: 0, width: "100%", height: "100%", cursor: "pointer" }}
                    />
                  </BackgroundTile>
                </div>
              </StoreSection>

              {/* ── Premium palettes (lazy-rendered grid) ──────────────────── */}
              <StoreSection
                title="Premium palettes"
                hint="Named luxury themes — one click applies the full look."
                action={
                  <button
                    type="button"
                    onClick={() => setOpenPalettes((s) => ({ ...s, luxury: !s.luxury }))}
                    style={ghostBtnStyle}
                  >
                    {openPalettes.luxury ? "Hide ▲" : `${PALETTES.filter((p) => p.group === "luxury").length} palettes ▼`}
                  </button>
                }
              >
                {openPalettes.luxury ? (
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.45rem" }}>
                    {PALETTES.filter((p) => p.group === "luxury").map((p) => (
                      <PaletteChip
                        key={p.id}
                        palette={p}
                        selected={appearance.palette.id === p.id}
                        onSelect={() =>
                          setAppearance((a) => ({
                            ...a,
                            palette: { type: "luxury", id: p.id },
                            accent: "template",
                          }))
                        }
                      />
                    ))}
                  </div>
                ) : null}
              </StoreSection>

              {/* ── Classic themes (lazy-rendered grid) ────────────────────── */}
              <StoreSection
                title="Classic themes"
                hint="Evergreen named themes."
                action={
                  <button
                    type="button"
                    onClick={() => setOpenPalettes((s) => ({ ...s, classic: !s.classic }))}
                    style={ghostBtnStyle}
                  >
                    {openPalettes.classic ? "Hide ▲" : `${PALETTES.filter((p) => p.group === "classic").length} themes ▼`}
                  </button>
                }
              >
                {openPalettes.classic ? (
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.45rem" }}>
                    {PALETTES.filter((p) => p.group === "classic").map((p) => (
                      <PaletteChip
                        key={p.id}
                        palette={p}
                        selected={appearance.palette.id === p.id}
                        onSelect={() =>
                          setAppearance((a) => ({
                            ...a,
                            palette: { type: "classic", id: p.id },
                            accent: "template",
                          }))
                        }
                      />
                    ))}
                  </div>
                ) : null}
              </StoreSection>

              {/* ── Typography: fonts + sizes ──────────────────────────────── */}
              <StoreSection title="Typography" hint="Heading and body fonts plus text sizes.">
                <div>
                  <label style={labelStyle}>HEADING FONT</label>
                  <select
                    value={appearance.fonts.heading}
                    onChange={(e) =>
                      setAppearance((a) => ({ ...a, fonts: { ...a.fonts, heading: e.target.value } }))
                    }
                    style={inputStyle}
                  >
                    <option value="template">Template default</option>
                    {FONTS.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label style={labelStyle}>BODY FONT</label>
                  <select
                    value={appearance.fonts.body}
                    onChange={(e) =>
                      setAppearance((a) => ({ ...a, fonts: { ...a.fonts, body: e.target.value } }))
                    }
                    style={inputStyle}
                  >
                    {FONTS.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label style={labelStyle}>TEXT SIZE</label>
                  <Segmented
                    value={appearance.sizes.text}
                    onChange={(v) =>
                      setAppearance((a) => ({
                        ...a,
                        sizes: { ...a.sizes, text: v as StoreAppearance["sizes"]["text"] },
                      }))
                    }
                    options={[
                      { value: "small", label: "Small" },
                      { value: "default", label: "Default" },
                      { value: "large", label: "Large" },
                    ]}
                  />
                </div>
                <div>
                  <label style={labelStyle}>HEADING SIZE</label>
                  <Segmented
                    value={appearance.sizes.heading}
                    onChange={(v) =>
                      setAppearance((a) => ({
                        ...a,
                        sizes: { ...a.sizes, heading: v as StoreAppearance["sizes"]["heading"] },
                      }))
                    }
                    options={[
                      { value: "small", label: "Small" },
                      { value: "default", label: "Default" },
                      { value: "large", label: "Large" },
                    ]}
                  />
                </div>
              </StoreSection>
            </div>
          </AccordionItem>

          {/* 5. Marketing (Screenshot 2) */}
          <AccordionItem
            title="Marketing"
            icon={<MarketingIcon />}
            isOpen={openSection === "marketing"}
            onClick={() => toggle("marketing")}
          >
            <div style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
              {/* Sliding Offer Bar */}
              <div
                style={{
                  background: "rgba(255,255,255,0.03)",
                  border: "1px solid rgba(255,255,255,0.08)",
                  borderRadius: 12,
                  padding: "0.85rem",
                }}
              >
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <span style={{ color: "#F59E0B" }}>📢</span>
                    <span style={{ fontSize: "0.82rem", fontWeight: 700, color: "#FFFFFF" }}>
                      Sliding offer bar
                    </span>
                  </div>
                  <ToggleSwitch
                    checked={slidingOfferEnabled}
                    onChange={setSlidingOfferEnabled}
                  />
                </div>

                <div style={{ fontSize: "0.7rem", color: "#94A3B8", marginTop: 4 }}>
                  A scrolling ribbon across the very top of your store. Perfect for
                  promos like discounts or free delivery.
                </div>

                {slidingOfferEnabled && (
                  <div style={{ marginTop: "0.75rem" }}>
                    <label style={labelStyle}>OFFER TEXT</label>
                    <input
                      value={slidingOfferText}
                      onChange={(e) => setSlidingOfferText(e.target.value)}
                      style={inputStyle}
                      placeholder="e.g. 20% OFF on Special Dishes"
                    />
                  </div>
                )}
              </div>

              {/* Offer Popup */}
              <div
                style={{
                  background: "rgba(255,255,255,0.03)",
                  border: "1px solid rgba(255,255,255,0.08)",
                  borderRadius: 12,
                  padding: "0.85rem",
                }}
              >
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <span style={{ color: "#EC4899" }}>✨</span>
                    <span style={{ fontSize: "0.82rem", fontWeight: 700, color: "#FFFFFF" }}>
                      Offer popup
                    </span>
                  </div>
                  <ToggleSwitch
                    checked={popupEnabled}
                    onChange={setPopupEnabled}
                  />
                </div>

                <div style={{ fontSize: "0.7rem", color: "#94A3B8", marginTop: 4 }}>
                  A promo card that greets shoppers when they open your store.
                  Great for discounts and seasonal sales.
                </div>

                {popupEnabled && (
                  <div style={{ marginTop: "0.75rem" }}>
                    <label style={labelStyle}>POPUP HEADING</label>
                    <input
                      value={popupHeading}
                      onChange={(e) => setPopupHeading(e.target.value)}
                      style={inputStyle}
                    />
                  </div>
                )}
              </div>
            </div>
          </AccordionItem>

          {/* 6. Checkout */}
          <AccordionItem
            title="Checkout"
            icon={<CheckoutIcon />}
            isOpen={openSection === "checkout"}
            onClick={() => toggle("checkout")}
          >
            <div style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.5rem" }}>
                <div>
                  <label style={labelStyle}>DELIVERY FEE (₹)</label>
                  <input
                    value={deliveryFee}
                    onChange={(e) => setDeliveryFee(e.target.value.replace(/\D/g, ""))}
                    style={inputStyle}
                  />
                </div>
                <div>
                  <label style={labelStyle}>MIN ORDER (₹)</label>
                  <input
                    value={minOrder}
                    onChange={(e) => setMinOrder(e.target.value.replace(/\D/g, ""))}
                    style={inputStyle}
                  />
                </div>
              </div>

              <div style={{ fontSize: "0.66rem", color: "#94A3B8", lineHeight: 1.5 }}>
                Payment methods, UPI ID and gateways are configured under <strong>Payments</strong>.
              </div>
            </div>
          </AccordionItem>

          {/* 7. Payments (UPI / Card / Razorpay / Stripe) */}
          <AccordionItem
            title="Payments"
            icon={<PaymentIcon />}
            isOpen={openSection === "payment"}
            onClick={() => toggle("payment")}
          >
            <div style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
              <label style={labelStyle}>PAYMENT METHODS</label>

              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                <div>
                  <div style={{ fontSize: "0.75rem", color: "#E2E8F0" }}>UPI (GPay / PhonePe / Paytm)</div>
                  <div style={{ fontSize: "0.66rem", color: "#94A3B8" }}>Instant bank payments via your UPI ID</div>
                </div>
                <ToggleSwitch checked={upiEnabled} onChange={setUpiEnabled} />
              </div>
              {upiEnabled && (
                <div>
                  <label style={labelStyle}>UPI ID</label>
                  <input
                    value={upiId}
                    onChange={(e) => setUpiId(e.target.value)}
                    style={inputStyle}
                    placeholder="yourstore@upi"
                  />
                </div>
              )}

              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                <div>
                  <div style={{ fontSize: "0.75rem", color: "#E2E8F0" }}>Card / Netbanking</div>
                  <div style={{ fontSize: "0.66rem", color: "#94A3B8" }}>Accept cards through your payment gateway</div>
                </div>
                <ToggleSwitch checked={cardEnabled} onChange={setCardEnabled} />
              </div>

              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                <div>
                  <div style={{ fontSize: "0.75rem", color: "#E2E8F0" }}>WhatsApp payment link</div>
                  <div style={{ fontSize: "0.66rem", color: "#94A3B8" }}>Share a payment link with the order on WhatsApp</div>
                </div>
                <ToggleSwitch checked={payLinksEnabled} onChange={setPayLinksEnabled} />
              </div>

              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                <div>
                  <div style={{ fontSize: "0.75rem", color: "#E2E8F0" }}>Cash On Delivery (COD)</div>
                  <div style={{ fontSize: "0.66rem", color: "#94A3B8" }}>Collect cash when the order is delivered</div>
                </div>
                <ToggleSwitch checked={codEnabled} onChange={setCodEnabled} />
              </div>

              <label style={{ ...labelStyle, marginTop: 8 }}>PAYMENT GATEWAY</label>
              <div style={{ display: "flex", gap: "0.5rem" }}>
                {(
                  [
                    { key: "none", label: "None (UPI only)" },
                    { key: "razorpay", label: "Razorpay" },
                    { key: "stripe", label: "💳 Stripe" },
                  ] as { key: "none" | "razorpay" | "stripe"; label: string }[]
                ).map((g) => (
                  <button
                    key={g.key}
                    type="button"
                    onClick={() => setPayGateway(g.key)}
                    style={{
                      flex: 1,
                      padding: "0.55rem 0.4rem",
                      borderRadius: 8,
                      fontSize: "0.72rem",
                      fontWeight: 600,
                      background:
                        payGateway === g.key ? "rgba(37,99,235,0.2)" : "rgba(255,255,255,0.03)",
                      border:
                        payGateway === g.key
                          ? "1px solid #3B82F6"
                          : "1px solid rgba(255,255,255,0.08)",
                      color: payGateway === g.key ? "#60A5FA" : "#94A3B8",
                      cursor: "pointer",
                    }}
                  >
                    {g.label}
                  </button>
                ))}
              </div>

              {payGateway === "razorpay" && (
                <div>
                  <label style={labelStyle}>RAZORPAY KEY ID</label>
                  <input
                    value={razorpayKeyId}
                    onChange={(e) => setRazorpayKeyId(e.target.value)}
                    style={inputStyle}
                    placeholder="rzp_live_xxxxxxxxxxxx"
                  />
                  <label style={{ ...labelStyle, marginTop: 8 }}>RAZORPAY KEY SECRET</label>
                  <input
                    type="password"
                    value={razorpayKeySecret}
                    onChange={(e) => setRazorpayKeySecret(e.target.value)}
                    style={inputStyle}
                    placeholder="••••••••••••"
                  />
                </div>
              )}

              {payGateway === "stripe" && (
                <div>
                  <label style={labelStyle}>STRIPE PUBLISHABLE KEY</label>
                  <input
                    value={stripePublishableKey}
                    onChange={(e) => setStripePublishableKey(e.target.value)}
                    style={inputStyle}
                    placeholder="pk_live_xxxxxxxxxxxx"
                  />
                  <label style={{ ...labelStyle, marginTop: 8 }}>STRIPE SECRET KEY</label>
                  <input
                    type="password"
                    value={stripeSecretKey}
                    onChange={(e) => setStripeSecretKey(e.target.value)}
                    style={inputStyle}
                    placeholder="••••••••••••"
                  />
                </div>
              )}

              <div style={{ fontSize: "0.66rem", color: "#94A3B8", lineHeight: 1.5 }}>
                With a gateway configured, checkout creates a hosted payment link (Card / Netbanking).
                Without one, a UPI payment link is generated from your UPI ID and shared on WhatsApp.
                Keys are stored per store and never exposed on the shop.
              </div>
            </div>
          </AccordionItem>

          {/* 8. Insights — Google Reviews, SEO & Domain */}
          <AccordionItem
            title="Insights"
            icon={<InsightsIcon />}
            isOpen={openSection === "insights"}
            onClick={() => toggle("insights")}
          >
            <div style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
              <span style={labelStyle}>GOOGLE REVIEWS</span>
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                }}
              >
                <span style={{ fontSize: "0.78rem", fontWeight: 600, color: "#FFFFFF" }}>
                  Show Google Reviews Badge
                </span>
                <ToggleSwitch
                  checked={googleReviewsEnabled}
                  onChange={setGoogleReviewsEnabled}
                />
              </div>

              {/* ── Google Business Profile connection ─────────────────────── */}
              {/* Connect once: the badge reads your live listing and shows only
                  its 5-star reviews. Google has no API to post reviews — the
                  "Write a review" button opens Google's own review dialog. */}
              <div
                style={{
                  background: "rgba(255,255,255,0.04)",
                  border: `1px solid ${gbState?.connected ? "rgba(52,211,153,0.35)" : "rgba(255,255,255,0.08)"}`,
                  borderRadius: 12,
                  padding: "0.75rem",
                  display: "flex",
                  flexDirection: "column",
                  gap: "0.55rem",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <span style={{ fontSize: "0.95rem", fontWeight: 800, color: "#4285F4" }}>G</span>
                  <span style={{ fontSize: "0.76rem", fontWeight: 600, color: "#FFFFFF" }}>
                    Google Business Profile
                  </span>
                  <span
                    style={{
                      marginLeft: "auto",
                      fontSize: "0.62rem",
                      fontWeight: 700,
                      color: gbState?.connected ? "#34D399" : "#94A3B8",
                    }}
                  >
                    {gbState?.connected ? "● CONNECTED" : "○ NOT CONNECTED"}
                  </span>
                </div>

                {gbState?.connected && gbState.business ? (
                  <>
                    <div style={{ fontSize: "0.7rem", color: "#CBD5E1", lineHeight: 1.45 }}>
                      {gbState.business.name}
                      {gbState.business.address ? (
                        <span style={{ color: "#94A3B8" }}> · {gbState.business.address}</span>
                      ) : null}
                    </div>
                    <div style={{ fontSize: "0.64rem", color: "#94A3B8", lineHeight: 1.45 }}>
                      {gbLoading
                        ? "Loading 5-star reviews from Google…"
                        : `Showing ${(gbState.reviews ?? []).length} of ${(gbState.totalFetched ?? 0)} Google reviews — only 5-star are posted automatically.`}
                      {gbState.error ? (
                        <span style={{ color: "#F87171" }}> {gbState.error}</span>
                      ) : null}
                    </div>
                    <div style={{ display: "flex", gap: "0.5rem" }}>
                      <button
                        type="button"
                        onClick={() => setGbDialogOpen(true)}
                        style={{
                          flex: 1,
                          background: "rgba(255,255,255,0.08)",
                          color: "#FFFFFF",
                          border: "none",
                          borderRadius: 8,
                          padding: "0.45rem",
                          fontSize: "0.7rem",
                          fontWeight: 600,
                          cursor: "pointer",
                        }}
                      >
                        Change listing
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            const res = await googleReviewsAction(workspace.portal.slug, { action: "disconnect" });
                            setGbState(null);
                            toast(res.message || "Disconnected.", "success");
                          } catch (e) {
                            toast(e instanceof Error ? e.message : "Disconnect failed", "error");
                          }
                        }}
                        style={{
                          background: "rgba(239,68,68,0.15)",
                          color: "#F87171",
                          border: "none",
                          borderRadius: 8,
                          padding: "0.45rem",
                          fontSize: "0.7rem",
                          fontWeight: 600,
                          cursor: "pointer",
                        }}
                      >
                        Disconnect
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    <div style={{ fontSize: "0.66rem", color: "#94A3B8", lineHeight: 1.45 }}>
                      Connect your listing to pull real Google reviews and show only the
                      5-star ones on your store.
                    </div>
                    <button
                      type="button"
                      onClick={() => setGbDialogOpen(true)}
                      style={{
                        background: "#4285F4",
                        color: "#FFFFFF",
                        border: "none",
                        borderRadius: 8,
                        padding: "0.5rem",
                        fontSize: "0.72rem",
                        fontWeight: 700,
                        cursor: "pointer",
                      }}
                    >
                      Connect Google Business Profile
                    </button>
                  </>
                )}
              </div>

              {/* Manual rating/count — only for stores without a live connection. */}
              {!gbState?.connected && (
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.5rem" }}>
                  <div>
                    <label style={labelStyle}>RATING</label>
                    <input
                      value={ratingScore}
                      onChange={(e) => setRatingScore(e.target.value)}
                      style={inputStyle}
                    />
                  </div>
                  <div>
                    <label style={labelStyle}>REVIEW COUNT</label>
                    <input
                      value={reviewCount}
                      onChange={(e) => setReviewCount(e.target.value)}
                      style={inputStyle}
                    />
                  </div>
                </div>
              )}

              {/* ── Insights ▸ SEO ──────────────────────────────────────────── */}
              <div
                style={{
                  background: "rgba(255,255,255,0.03)",
                  border: "1px solid rgba(255,255,255,0.07)",
                  borderRadius: 12,
                  padding: "0.75rem",
                  display: "flex",
                  flexDirection: "column",
                  gap: "0.75rem",
                }}
              >
              <span style={labelStyle}>SEO</span>
              <div style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
              <div>
                <label style={labelStyle}>PAGE TITLE</label>
                <input
                  value={seoTitle}
                  onChange={(e) => setSeoTitle(e.target.value)}
                  style={inputStyle}
                />
              </div>
              <div>
                <label style={labelStyle}>META DESCRIPTION</label>
                <textarea
                  rows={2}
                  value={seoDescription}
                  onChange={(e) => setSeoDescription(e.target.value)}
                  style={{ ...inputStyle, resize: "vertical" }}
                />
              </div>
            </div>
              </div>

              {/* ── Insights ▸ Domain ──────────────────────────────────────── */}
              <div
                style={{
                  background: "rgba(255,255,255,0.03)",
                  border: "1px solid rgba(255,255,255,0.07)",
                  borderRadius: 12,
                  padding: "0.75rem",
                  display: "flex",
                  flexDirection: "column",
                  gap: "0.6rem",
                }}
              >
              <span style={labelStyle}>DOMAIN</span>
              <div style={{ display: "flex", flexDirection: "column", gap: "0.6rem" }}>
              <label style={labelStyle}>CUSTOMER SHOP LINK</label>
              <input
                readOnly
                value={workspace.links.shopUrl}
                style={{ ...inputStyle, background: "rgba(0,0,0,0.3)" }}
              />
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(workspace.links.shopUrl);
                  toast("Shop link copied to clipboard!", "success");
                }}
                style={{
                  background: "#2563EB",
                  color: "#FFFFFF",
                  border: "none",
                  borderRadius: 8,
                  padding: "0.45rem",
                  fontSize: "0.75rem",
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                Copy Link
              </button>
            </div>
              </div>
            </div>
          </AccordionItem>

          {/* 9. AI Tools — AI Content Agent & the store's Android app */}
          <AccordionItem
            title="AI Tools"
            icon={<AiToolsIcon />}
            isOpen={openSection === "ai"}
            onClick={() => toggle("ai")}
          >
            <div style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
              <button
                type="button"
                onClick={() => setAiContentOpen(true)}
                style={{
                  background: "linear-gradient(135deg, #EC4899, #8B5CF6)",
                  color: "#FFFFFF",
                  border: "none",
                  borderRadius: 10,
                  padding: "0.65rem 1rem",
                  fontSize: "0.78rem",
                  fontWeight: 800,
                  cursor: "pointer",
                }}
              >
                ✨ AI Content Agent — story, photos &amp; video
              </button>
              <div style={{ fontSize: "0.66rem", color: "#94A3B8", lineHeight: 1.5 }}>
                Writes your story, generates photos &amp; video and refreshes product
                copy — applied instantly, published with Publish.
              </div>
            </div>
            <MobileAppPanel slug={workspace.portal.slug} businessName={businessName} />
          </AccordionItem>
        </div>

        {/* ── Right Live Store Preview Mockup (Matching Image 1) ─────────────── */}
        <div
          style={{
            flex: 1,
            background: "#08090E",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "flex-start",
            overflowY: "auto",
            padding: "1.25rem",
          }}
        >
          {/* Live Preview Header Indicator + device switch */}
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 8,
              fontSize: "0.72rem",
              color: "#94A3B8",
              marginBottom: "1rem",
              width: "100%",
              maxWidth: previewWidth,
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <span style={{ color: "#34D399" }}>👁</span>
              <span style={{ fontWeight: 600, letterSpacing: "0.04em" }}>Live Preview</span>
            </div>
            <div style={{ display: "flex", gap: 4 }}>
              {(
                [
                  ["laptop", "💻 Laptop"],
                  ["mobile", "📱 Mobile"],
                ] as const
              ).map(([device, label]) => (
                <button
                  key={device}
                  type="button"
                  onClick={() => setPreviewDevice(device)}
                  style={{
                    background:
                      previewDevice === device ? "rgba(99,102,241,0.25)" : "rgba(255,255,255,0.05)",
                    border:
                      previewDevice === device
                        ? "1px solid rgba(129,140,248,0.5)"
                        : "1px solid rgba(255,255,255,0.1)",
                    borderRadius: 8,
                    color: "#E2E8F0",
                    fontSize: "0.7rem",
                    fontWeight: 700,
                    cursor: "pointer",
                    padding: "0.32rem 0.65rem",
                    whiteSpace: "nowrap",
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {/* Interactive Device Mockup — owner's chosen canvas background */}
          <div
            data-store-bg=""
            style={{
              width: "100%",
              maxWidth: previewWidth,
              minHeight: 740,
              background: canvas.css,
              animation: backgroundAnimation(appearance.background),
              fontFamily: bodyFont,
              borderRadius: previewDevice === "mobile" ? 36 : 16,
              border: `10px solid ${chrome.frame}`,
              boxShadow: "0 25px 60px rgba(0,0,0,0.8), 0 0 40px rgba(0,0,0,0.4)",
              overflow: "hidden",
              position: "relative",
              display: "flex",
              flexDirection: "column",
            }}
          >
            {/* Animated-background keyframes + reduced-motion guard (plan §3) */}
            <style dangerouslySetInnerHTML={{ __html: backgroundMotionCss() }} />
            {/* Sliding Offer Ribbon Bar (Matching Screenshot 2) */}
            {slidingOfferEnabled && (
              <div
                style={{
                  background: "#F59E0B",
                  color: "#0F172A",
                  padding: "6px 0",
                  fontSize: "0.68rem",
                  fontWeight: 800,
                  overflow: "hidden",
                  whiteSpace: "nowrap",
                  textAlign: "center",
                  letterSpacing: "0.02em",
                }}
              >
                ✨ {slidingOfferText} ✨ {slidingOfferText} ✨
              </div>
            )}

            {/* Inner scroll area — the phone content scrolls independently of the
                studio panes (plan §5.6), while the cart pill stays pinned below. */}
            <div
              style={{
                flex: 1,
                minHeight: 0,
                overflowY: "auto",
                overflowX: "hidden",
              }}
            >
            {/* Hero banner — a background photo behind the store header (Image 4):
                catalogue photo, cover image, or per-kind default photography */}
            <div
              style={{
                height: 260,
                position: "relative",
                background: heroBackground,
              }}
            />

            {/* Storefront Header Card — sits over the hero photo's scrim (Image 4) */}
            <div
              style={{
                padding: "0 1.25rem",
                marginTop: -120,
                position: "relative",
                zIndex: 2,
              }}
            >
              <div style={{ display: "flex", alignItems: "flex-end", gap: "0.85rem" }}>
                {/* Accent Avatar Badge */}
                <div
                  style={{
                    width: 58,
                    height: 58,
                    borderRadius: 16,
                    background: accentColor,
                    color: "#0F172A",
                    display: "grid",
                    placeItems: "center",
                    fontWeight: 900,
                    fontSize: "1.6rem",
                    boxShadow: "0 8px 20px rgba(0,0,0,0.4)",
                    flexShrink: 0,
                  }}
                >
                  {businessName.charAt(0).toUpperCase()}
                </div>

                <div style={{ overflow: "hidden" }}>
                  <h2
                    style={{
                      fontSize: "1.3rem",
                      fontWeight: 800,
                      color: chrome.heading,
                      margin: 0,
                      lineHeight: 1.2,
                      whiteSpace: "nowrap",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                    }}
                  >
                    {businessName}
                  </h2>
                  <div
                    style={{
                      fontSize: "0.72rem",
                      color: chrome.subtext,
                      marginTop: 2,
                      whiteSpace: "nowrap",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                    }}
                  >
                    {tagline}
                  </div>
                </div>
              </div>

              {/* Rating & Location Row */}
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                  fontSize: "0.68rem",
                  color: chrome.body,
                  marginTop: "0.75rem",
                  flexWrap: "wrap",
                }}
              >
                <span style={{ color: "#F59E0B", fontWeight: 700 }}>
                  ★★★★★ {ratingScore}
                </span>
                <span>📍 {city}</span>
                {openForOrders ? (
                  <span style={{ color: "#34D399" }}>● Open now</span>
                ) : (
                  <span style={{ color: "#F87171" }}>● Closed for orders</span>
                )}
              </div>
              <div style={{ fontSize: "0.66rem", color: chrome.subtext, marginTop: 2 }}>
                📞 {phone}
              </div>

              {/* Real Category Pills (No stray S or B letter prefixes!) */}
              <div
                style={{
                  display: "flex",
                  gap: 6,
                  overflowX: "auto",
                  padding: "0.85rem 0 0.5rem",
                }}
              >
                <button
                  type="button"
                  onClick={() => setSelectedCategory("All")}
                  style={{
                    background: selectedCategory === "All" ? accentColor : chrome.chip,
                    color: selectedCategory === "All" ? "#0F172A" : chrome.chipText,
                    border: "none",
                    borderRadius: 9999,
                    padding: "0.35rem 0.85rem",
                    fontSize: "0.7rem",
                    fontWeight: 600,
                    cursor: "pointer",
                    whiteSpace: "nowrap",
                  }}
                >
                  All
                </button>
                {categories.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setSelectedCategory(cat.name)}
                    style={{
                      background: selectedCategory === cat.name ? accentColor : chrome.chip,
                      color: selectedCategory === cat.name ? "#0F172A" : chrome.chipText,
                      border: "none",
                      borderRadius: 9999,
                      padding: "0.35rem 0.85rem",
                      fontSize: "0.7rem",
                      fontWeight: 600,
                      cursor: "pointer",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {cat.name}
                  </button>
                ))}
              </div>
            </div>

            {/* Hero Messaging — owner's headline & subheading */}
            {(heroHeading.trim() || heroSubheading.trim()) && (
              <div style={{ padding: "1.15rem 1.25rem 0.15rem" }}>
                <h1
                  style={{
                    fontFamily: headingFont,
                    fontSize: `${1.55 * resolved.headingScale}rem`,
                    fontWeight: 800,
                    color: chrome.heading,
                    margin: 0,
                    lineHeight: 1.15,
                    letterSpacing: "-0.01em",
                  }}
                >
                  {heroHeading}
                </h1>
                {heroSubheading.trim() ? (
                  <p
                    style={{
                      fontSize: `${0.82 * resolved.textScale}rem`,
                      color: chrome.body,
                      margin: "0.55rem 0 0",
                      lineHeight: 1.55,
                    }}
                  >
                    {heroSubheading}
                  </p>
                ) : null}
              </div>
            )}

            {/* Menu Items Section — Rendered from Real Store Products (One Source of Truth!) */}
            <div style={{ padding: "0.75rem 1.25rem 5rem", flex: 1 }}>
              {/* Product Cards — grouped by category ("Popular", "Bundles"…)
                  and arranged by the chosen layout (plan §5 LayoutRenderer). */}
              {filteredProducts.length === 0 ? (
                <div
                  style={{
                    background: chrome.card,
                    border: `1px dashed ${chrome.cardBorder}`,
                    borderRadius: 16,
                    padding: "2rem 1rem",
                    textAlign: "center",
                    color: chrome.subtext,
                  }}
                >
                  <div style={{ fontSize: "1.5rem", marginBottom: 6 }}>
                    {previewKind === "restaurant" ? "🍽️" : previewKind === "services" ? "💼" : "🛍️"}
                  </div>
                  <div style={{ fontSize: "0.85rem", fontWeight: 700, color: chrome.heading }}>
                    No items in {selectedCategory} yet
                  </div>
                  <div style={{ fontSize: "0.72rem", marginTop: 4 }}>
                    Click &quot;+ Add Product&quot; or &quot;✨ Generate with AI&quot; on the left to add items.
                  </div>
                </div>
              ) : (
                (() => {
                  // Group into category sections while keeping the catalog order.
                  const groups: { id: string; name: string; items: PortalProduct[] }[] = [];
                  for (const p of filteredProducts) {
                    const catId = p.categoryId ?? "";
                    let g = groups.find((x) => x.id === catId);
                    if (!g) {
                      g = {
                        id: catId,
                        name: categories.find((c) => c.id === catId)?.name || "More",
                        items: [],
                      };
                      groups.push(g);
                    }
                    g.items.push(p);
                  }
                  const layout = resolved.layout;
                  const cols =
                    previewDevice === "laptop" ? layout.columns.laptop : layout.columns.mobile;
                  return groups.map((g) => (
                    <div key={g.id || "uncategorized"} style={{ marginBottom: "1.75rem" }}>
                      <div
                        style={{
                          fontFamily: headingFont,
                          fontSize: `${1.3 * resolved.headingScale}rem`,
                          fontWeight: 700,
                          color: chrome.heading,
                          letterSpacing: "-0.01em",
                          marginBottom: "0.85rem",
                        }}
                      >
                        {g.name}
                      </div>
                      <div
                        style={{
                          display: "grid",
                          gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
                          gap: layout.gap,
                        }}
                      >
                        {g.items.map((p, i) => (
                          <div
                            key={p.id}
                            style={{
                              gridColumn:
                                layout.bigFirst && i === 0 && cols > 1 ? "1 / -1" : undefined,
                            }}
                          >
                            <TargetProductCard
                              product={p}
                              industry={industry}
                              accentColor={accentColor}
                              chrome={chrome}
                              businessName={businessName}
                              shopUrl={workspace.links.shopUrl}
                              orderingMode={sellMode}
                              inquiryLabel={inqButtonLabel || "Inquire"}
                              layout={layout}
                              onAdd={addToPreviewCart}
                              onInquire={openInquiryForm}
                            />
                          </div>
                        ))}
                      </div>
                    </div>
                  ));
                })()
              )}

              {/* About / Story — AI Content Agent video, highlight chips & story */}
              <div style={{ marginTop: "1.75rem" }}>
                {videoUrl ? (
                  <video
                    src={videoUrl}
                    controls
                    playsInline
                    preload="metadata"
                    style={{ width: "100%", borderRadius: 14, marginBottom: "0.75rem", background: "#000", display: "block" }}
                  />
                ) : null}
                <div
                  style={{
                    padding: "1rem",
                    background: chrome.card,
                    borderRadius: 14,
                    fontSize: "0.72rem",
                    color: chrome.subtext,
                    lineHeight: 1.5,
                  }}
                >
                  {contentHighlights.length > 0 && (
                    <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 8 }}>
                      {contentHighlights.map((h) => (
                        <span
                          key={h}
                          style={{
                            background: `${accentColor}22`,
                            color: accentColor,
                            border: `1px solid ${accentColor}55`,
                            borderRadius: 999,
                            padding: "2px 8px",
                            fontSize: "0.62rem",
                            fontWeight: 700,
                          }}
                        >
                          ✦ {h}
                        </span>
                      ))}
                    </div>
                  )}
                  {aboutStory}
                </div>
              </div>

              {/* Reviews Card matching Screenshot 1 */}
              {googleReviewsEnabled && (
                <div style={{ marginTop: "1.5rem" }}>
                  <div
                    style={{
                      fontFamily: headingFont,
                      fontSize: "1.25rem",
                      fontWeight: 700,
                      color: chrome.heading,
                    }}
                  >
                    Reviews
                  </div>
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 6,
                      fontSize: "0.72rem",
                      color: chrome.subtext,
                      marginTop: 2,
                      marginBottom: "0.75rem",
                    }}
                  >
                    <span style={{ fontWeight: 700, color: "#4285F4" }}>G</span>
                    <span>Reviews on Google</span>
                    {gbState?.connected && gbState.place?.rating != null && (
                      <span style={{ color: "#F59E0B", fontWeight: 700 }}>
                        ★ {gbState.place.rating.toFixed(1)}
                        {gbState.place.reviewCount != null ? (
                          <span style={{ color: chrome.subtext, fontWeight: 400 }}>
                            {" "}({gbState.place.reviewCount})
                          </span>
                        ) : null}
                      </span>
                    )}
                  </div>

                  {/* Auto-posted 5-star reviews — filtered from the connected listing. */}
                  {gbState?.connected && (gbState.reviews ?? []).length > 0 && (
                    <div
                      style={{
                        display: "flex",
                        flexDirection: "column",
                        gap: "0.55rem",
                        marginBottom: "0.75rem",
                      }}
                    >
                      {(gbState.reviews ?? []).map((r, i) => (
                        <div
                          key={`${r.author}-${i}`}
                          style={{
                            background: chrome.card,
                            border: `1px solid ${chrome.cardSolidBorder}`,
                            borderRadius: 12,
                            padding: "0.6rem 0.7rem",
                          }}
                        >
                          <div
                            style={{
                              display: "flex",
                              alignItems: "center",
                              gap: 6,
                              fontSize: "0.68rem",
                            }}
                          >
                            <span
                              style={{
                                width: 20,
                                height: 20,
                                borderRadius: "50%",
                                background: accentColor,
                                color: "#0F172A",
                                display: "grid",
                                placeItems: "center",
                                fontWeight: 800,
                                fontSize: "0.6rem",
                                flexShrink: 0,
                              }}
                            >
                              {(r.author || "G").charAt(0).toUpperCase()}
                            </span>
                            <span style={{ fontWeight: 700, color: chrome.heading }}>
                              {r.author}
                            </span>
                            <span style={{ color: "#F59E0B", marginLeft: "auto" }}>
                              ★★★★★
                            </span>
                          </div>
                          {r.text ? (
                            <div
                              style={{
                                fontSize: "0.66rem",
                                color: chrome.subtext,
                                lineHeight: 1.45,
                                marginTop: 4,
                              }}
                            >
                              {r.text.length > 140 ? `${r.text.slice(0, 140).trimEnd()}…` : r.text}
                            </div>
                          ) : null}
                        </div>
                      ))}
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={() => setReviewFlowOpen(true)}
                    style={{
                      width: "100%",
                      background: accentColor,
                      color: "#0F172A",
                      border: "none",
                      borderRadius: 12,
                      padding: "0.7rem",
                      fontSize: "0.8rem",
                      fontWeight: 700,
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      gap: 6,
                      cursor: "pointer",
                    }}
                  >
                    <span>✎</span> Write a review
                  </button>

                  <div
                    style={{
                      fontSize: "0.68rem",
                      color: chrome.subtext,
                      marginTop: "0.5rem",
                      textAlign: "center",
                      lineHeight: 1.4,
                    }}
                  >
                    {gbState?.connected
                      ? `Reviews are pulled from Google — only 5-star reviews are shown here.`
                      : `Connect your Google Business Profile to show real 5-star reviews. Be the first to review ${businessName}.`}
                  </div>
                </div>
              )}

              {/* Install App button matching Screenshot 1 — downloads the store's
                  Android APK, exactly what the shop's button does for customers (§4) */}
              <div style={{ marginTop: "1.5rem", textAlign: "center" }}>
                <button
                  type="button"
                  onClick={() => void onInstallApp()}
                  style={{
                    background: accentColor,
                    color: "#0F172A",
                    border: "none",
                    borderRadius: 12,
                    padding: "0.65rem 1.5rem",
                    fontSize: "0.78rem",
                    fontWeight: 700,
                    cursor: "pointer",
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 6,
                  }}
                >
                  <span>📥</span> Install App
                </button>
                {(refundPolicy.trim() || termsPolicy.trim() || privacyPolicy.trim()) && (
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "center",
                      gap: 10,
                      flexWrap: "wrap",
                      marginTop: "0.75rem",
                      fontSize: "0.62rem",
                      color: chrome.subtext,
                    }}
                  >
                    {refundPolicy.trim() ? (
                      <span style={{ textDecoration: "underline", cursor: "pointer" }}>Refund Policy</span>
                    ) : null}
                    {termsPolicy.trim() ? (
                      <span style={{ textDecoration: "underline", cursor: "pointer" }}>
                        Terms &amp; Conditions
                      </span>
                    ) : null}
                    {privacyPolicy.trim() ? (
                      <span style={{ textDecoration: "underline", cursor: "pointer" }}>Privacy Policy</span>
                    ) : null}
                  </div>
                )}
                <div
                  style={{
                    fontSize: "0.65rem",
                    color: chrome.subtext,
                    marginTop: "0.75rem",
                  }}
                >
                  © 2026 {businessName}
                </div>
              </div>
            </div>
            </div>

            {/* Bottom Floating Cart Pill matching Screenshot 1 */}
            <div
              style={{
                padding: "0 1rem 12px",
                display: "flex",
                justifyContent: "center",
                flexShrink: 0,
                zIndex: 10,
              }}
            >
              <div
                onClick={() => {
                  if (cartCount === 0) {
                    toast("Your cart is empty — tap “Tap to add” on an item first.", "warn");
                    return;
                  }
                  setCartSheetOpen(true);
                }}
                style={{
                  background: accentColor,
                  color: "#0F172A",
                  borderRadius: 9999,
                  padding: "0.55rem 1.25rem",
                  fontSize: "0.76rem",
                  fontWeight: 700,
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                  boxShadow: "0 8px 25px rgba(0,0,0,0.5)",
                  cursor: "pointer",
                }}
              >
                <span>🛍️</span> View cart
                <span
                  style={{
                    background: "rgba(0,0,0,0.15)",
                    padding: "2px 7px",
                    borderRadius: 9999,
                    fontSize: "0.65rem",
                  }}
                >
                  {cartCount} item{cartCount === 1 ? "" : "s"}
                </span>
              </div>
            </div>

            {/* Inquiry form — designed under Sell / Inquiry, opened by the
                "Inquire" CTA on a product card (Inquiry mode) */}
            {inquiryProduct && (
              <div
                style={{
                  position: "absolute",
                  inset: 0,
                  zIndex: 25,
                  background: "rgba(0,0,0,0.55)",
                  display: "flex",
                  alignItems: "flex-end",
                }}
                onClick={() => setInquiryProduct(null)}
              >
                <div
                  onClick={(e) => e.stopPropagation()}
                  style={{
                    width: "100%",
                    maxHeight: "88%",
                    overflowY: "auto",
                    background: chrome.sheet,
                    borderRadius: "18px 18px 0 0",
                    padding: "1.15rem 1.15rem 1.25rem",
                    display: "flex",
                    flexDirection: "column",
                    gap: "0.85rem",
                  }}
                >
                  {inquirySent ? (
                    <>
                      <div
                        style={{
                          fontSize: "1.05rem",
                          fontWeight: 800,
                          color: chrome.heading,
                          lineHeight: 1.4,
                        }}
                      >
                        {inqSuccessMessage}
                      </div>
                      <button
                        type="button"
                        onClick={() => setInquiryProduct(null)}
                        style={{
                          width: "100%",
                          background: accentColor,
                          color: "#0F172A",
                          border: "none",
                          borderRadius: 9999,
                          padding: "0.65rem 1rem",
                          fontSize: "0.8rem",
                          fontWeight: 800,
                          cursor: "pointer",
                        }}
                      >
                        Done
                      </button>
                    </>
                  ) : (
                    <>
                      <div
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "flex-start",
                          gap: 8,
                        }}
                      >
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontSize: "1.05rem", fontWeight: 800, color: chrome.heading }}>
                            {inqFormTitle}
                          </div>
                          {inqFormSubtitle ? (
                            <div
                              style={{
                                fontSize: "0.72rem",
                                color: chrome.subtext,
                                marginTop: 4,
                                lineHeight: 1.5,
                              }}
                            >
                              {inqFormSubtitle}
                            </div>
                          ) : null}
                        </div>
                        <button
                          type="button"
                          aria-label="Close form"
                          onClick={() => setInquiryProduct(null)}
                          style={{
                            background: "none",
                            border: "none",
                            color: chrome.subtext,
                            fontSize: "1rem",
                            cursor: "pointer",
                            flexShrink: 0,
                          }}
                        >
                          ✕
                        </button>
                      </div>

                      {/* The product name is always included automatically */}
                      <div
                        style={{
                          fontSize: "0.68rem",
                          color: chrome.body,
                          background: chrome.card,
                          border: `1px solid ${chrome.cardBorder}`,
                          borderRadius: 8,
                          padding: "0.45rem 0.65rem",
                        }}
                      >
                        Regarding: <b style={{ color: chrome.heading }}>{inquiryProduct.name}</b>
                      </div>

                      {inqFields
                        .filter((f) => f.enabled)
                        .map((f) => (
                          <div key={f.id}>
                            <label
                              style={{
                                fontSize: "0.62rem",
                                fontWeight: 800,
                                letterSpacing: "0.06em",
                                textTransform: "uppercase",
                                color: chrome.subtext,
                                display: "block",
                                marginBottom: 4,
                              }}
                            >
                              {f.label}
                              {f.required ? <span style={{ color: "#F87171" }}> *</span> : null}
                            </label>
                            {f.type === "textarea" ? (
                              <textarea
                                rows={2}
                                value={inquiryValues[f.id] ?? ""}
                                onChange={(e) =>
                                  setInquiryValues((v) => ({ ...v, [f.id]: e.target.value }))
                                }
                                style={{ ...cartFieldStyle, width: "100%", resize: "vertical", fontSize: "0.75rem" }}
                              />
                            ) : (
                              <input
                                type={
                                  f.type === "date"
                                    ? "date"
                                    : f.type === "email"
                                      ? "email"
                                      : f.type === "phone"
                                        ? "tel"
                                        : "text"
                                }
                                value={inquiryValues[f.id] ?? ""}
                                onChange={(e) =>
                                  setInquiryValues((v) => ({ ...v, [f.id]: e.target.value }))
                                }
                                style={{ ...cartFieldStyle, width: "100%", fontSize: "0.75rem" }}
                                placeholder={
                                  f.type === "name"
                                    ? "Your name"
                                    : f.type === "phone"
                                      ? "Your phone number"
                                      : f.type === "email"
                                        ? "you@email.com"
                                        : ""
                                }
                              />
                            )}
                          </div>
                        ))}

                      <button
                        type="button"
                        onClick={submitInquiryForm}
                        style={{
                          width: "100%",
                          marginTop: "0.25rem",
                          background: accentColor,
                          color: "#0F172A",
                          border: "none",
                          borderRadius: 9999,
                          padding: "0.65rem 1rem",
                          fontSize: "0.8rem",
                          fontWeight: 800,
                          cursor: "pointer",
                        }}
                      >
                        {inqSubmitLabel}
                      </button>
                    </>
                  )}
                </div>
              </div>
            )}

            {/* Cart Sheet — item list, quantities, total & customer name (plan §4) */}
            {cartSheetOpen && (
              <div
                style={{
                  position: "absolute",
                  inset: 0,
                  zIndex: 20,
                  background: chrome.sheet,
                  display: "flex",
                  flexDirection: "column",
                  padding: "1.1rem 1.1rem 1rem",
                }}
              >
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    paddingBottom: "0.75rem",
                    borderBottom: `1px solid ${chrome.cardSolidBorder}`,
                  }}
                >
                  <div>
                    <div
                      style={{
                        fontFamily: headingFont,
                        fontSize: "1.15rem",
                        fontWeight: 700,
                        color: chrome.heading,
                      }}
                    >
                      Your cart
                    </div>
                    <div style={{ fontSize: "0.68rem", color: chrome.subtext, marginTop: 1 }}>
                      {cartCount} item{cartCount === 1 ? "" : "s"} · Review before sending
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setCartSheetOpen(false)}
                    style={{
                      background: chrome.chip,
                      border: "none",
                      color: chrome.body,
                      borderRadius: "50%",
                      width: 30,
                      height: 30,
                      cursor: "pointer",
                    }}
                  >
                    ✕
                  </button>
                </div>

                <div
                  style={{
                    flex: 1,
                    overflowY: "auto",
                    display: "flex",
                    flexDirection: "column",
                    gap: "0.6rem",
                    padding: "0.85rem 0",
                  }}
                >
                  {cartLines.length === 0 ? (
                    <div style={{ fontSize: "0.75rem", color: chrome.subtext, textAlign: "center", padding: "2rem 0" }}>
                      Your cart is empty.
                    </div>
                  ) : (
                    cartLines.map(({ product, qty }) => (
                      <div
                        key={product.id}
                        style={{
                          background: chrome.card,
                          border: `1px solid ${chrome.cardBorder}`,
                          borderRadius: 12,
                          padding: "0.6rem 0.7rem",
                          display: "flex",
                          alignItems: "center",
                          gap: 8,
                        }}
                      >
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div
                            style={{
                              fontSize: "0.76rem",
                              fontWeight: 700,
                              color: chrome.heading,
                              whiteSpace: "nowrap",
                              overflow: "hidden",
                              textOverflow: "ellipsis",
                            }}
                          >
                            {product.name}
                          </div>
                          <div style={{ fontSize: "0.66rem", color: chrome.subtext, marginTop: 1 }}>
                            ₹{product.price} each
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            setPreviewCart((c) => {
                              const next = { ...c, [product.id]: qty - 1 };
                              if (next[product.id] <= 0) delete next[product.id];
                              return next;
                            })
                          }
                          style={{
                            background: chrome.chip,
                            border: "none",
                            color: chrome.heading,
                            borderRadius: 6,
                            width: 24,
                            height: 24,
                            cursor: "pointer",
                            fontSize: "0.8rem",
                          }}
                        >
                          −
                        </button>
                        <span style={{ fontSize: "0.78rem", fontWeight: 800, color: chrome.heading, minWidth: 14, textAlign: "center" }}>
                          {qty}
                        </span>
                        <button
                          type="button"
                          onClick={() => setPreviewCart((c) => ({ ...c, [product.id]: qty + 1 }))}
                          style={{
                            background: chrome.chip,
                            border: "none",
                            color: chrome.heading,
                            borderRadius: 6,
                            width: 24,
                            height: 24,
                            cursor: "pointer",
                            fontSize: "0.8rem",
                          }}
                        >
                          +
                        </button>
                        <div style={{ fontSize: "0.76rem", fontWeight: 800, color: accentColor, minWidth: 52, textAlign: "right" }}>
                          ₹{product.price * qty}
                        </div>
                      </div>
                    ))
                  )}
                </div>

                <div style={{ borderTop: `1px solid ${chrome.cardSolidBorder}`, paddingTop: "0.8rem", display: "flex", flexDirection: "column", gap: "0.6rem" }}>
                  {/* Order-time contact details: the buyer's name, WhatsApp
                      number and phone travel with the pre-filled order message. */}
                  <div style={{ display: "flex", flexDirection: "column", gap: "0.4rem" }}>
                    <input
                      value={customerName}
                      onChange={(e) => setCustomerName(e.target.value)}
                      placeholder="Your name *"
                      aria-label="Your name"
                      autoComplete="name"
                      style={cartFieldStyle}
                    />
                    <input
                      value={customerWhatsApp}
                      onChange={(e) => setCustomerWhatsApp(e.target.value)}
                      placeholder="WhatsApp number (if different from phone)"
                      aria-label="WhatsApp number"
                      inputMode="tel"
                      autoComplete="tel"
                      style={cartFieldStyle}
                    />
                    <input
                      value={customerPhone}
                      onChange={(e) => setCustomerPhone(e.target.value)}
                      placeholder="Phone number *"
                      aria-label="Phone number"
                      inputMode="tel"
                      autoComplete="tel"
                      style={cartFieldStyle}
                    />
                    <div style={{ fontSize: "0.64rem", color: chrome.subtext, lineHeight: 1.45 }}>
                      Your name, WhatsApp number and phone are sent with the order so {businessName} can confirm it.
                    </div>
                  </div>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
                    <span style={{ fontSize: "0.7rem", color: chrome.subtext, textTransform: "uppercase", letterSpacing: "0.06em", fontWeight: 700 }}>
                      Total
                    </span>
                    <span style={{ fontSize: "1.15rem", fontWeight: 800, color: chrome.heading }}>₹{cartTotal}</span>
                  </div>
                  {whatsappOrderEnabled && phone ? (
                    <button
                      type="button"
                      disabled={cartLines.length === 0 || !hasCustomerDetails()}
                      title={
                        cartLines.length === 0
                          ? "Add an item first"
                          : hasCustomerDetails()
                            ? sellMode === "instant" && payLinksEnabled
                              ? "Opens WhatsApp with your items, total, contact details and the payment link pre-filled"
                              : "Opens WhatsApp with your items, quantities, total and contact details pre-filled"
                            : "Enter your name and phone to send the order"
                      }
                      onClick={() => void sendOrderOnWhatsApp(cartLines)}
                      style={{
                        background: "#10B981",
                        color: "#06281C",
                        border: "none",
                        borderRadius: 10,
                        padding: "0.65rem 1rem",
                        fontSize: "0.8rem",
                        fontWeight: 800,
                        cursor: cartLines.length === 0 || !hasCustomerDetails() ? "not-allowed" : "pointer",
                        opacity: cartLines.length === 0 || !hasCustomerDetails() ? 0.5 : 1,
                      }}
                    >
                      {sellMode === "inquiry"
                        ? "💬 Send inquiry on WhatsApp"
                        : payLinksEnabled
                          ? "💳 Send order + payment link on WhatsApp"
                          : "💬 Send order on WhatsApp"}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => window.open(workspace.links.shopUrl, "_blank")}
                      style={{
                        background: accentColor,
                        color: "#0F172A",
                        border: "none",
                        borderRadius: 10,
                        padding: "0.65rem 1rem",
                        fontSize: "0.8rem",
                        fontWeight: 800,
                        cursor: "pointer",
                      }}
                    >
                      Go to checkout ↗
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* ── Modal: Manual Add/Edit Product ───────────────────────────────────── */}

      {installGuideOpen && (
        <InstallGuide
          name={businessName}
          apkUrl={appApkUrl(workspace.portal.slug)}
          onClose={() => setInstallGuideOpen(false)}
        />
      )}

      {/* ── Modal: Rate your experience → One last step (live preview) ─────── */}
      {reviewFlowOpen && (
        <div
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) setReviewFlowOpen(false);
          }}
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 100,
            background: "rgba(2,6,23,0.7)",
            display: "grid",
            placeItems: "center",
            padding: "1rem",
            overflowY: "auto",
          }}
        >
          <GoogleReviewFlow
            businessName={businessName}
            reviewUrl={gbState?.connected ? gbState.writeReviewUrl : null}
            preview={!gbState?.connected}
            onConnectRequest={() => setGbDialogOpen(true)}
            onClose={() => setReviewFlowOpen(false)}
          />
        </div>
      )}

      {/* ── Modal: Connect Google Business Profile ─────────────────────────── */}
      {gbDialogOpen && (
        <GoogleBusinessConnectDialog
          slug={workspace.portal.slug}
          businessName={businessName}
          onConnected={(state) => {
            setGbDialogOpen(false);
            setGbState(state);
            toast(
              `${state.business?.name ?? "Listing"} connected — only 5-star reviews will be shown.`,
              "success",
            );
          }}
          onClose={() => setGbDialogOpen(false)}
        />
      )}

      {/* ── Modal: AI Product Agent Generator ───────────────────────────────── */}
      {aiModalOpen && (
        <AiAgentPromptModal
          slug={workspace.portal.slug}
          businessCategory={workspace.portal.niche}
          onGenerated={(results) => {
            setAiModalOpen(false);
            setAiDrafts(
              results.products.map((p, i) => ({
                id: `ai_${Date.now()}_${i}`,
                ...p,
                approved: true,
              }))
            );
            setAiDrawerOpen(true);
          }}
          onClose={() => setAiModalOpen(false)}
        />
      )}

      {/* ── Modal: AI Content Agent (story, photos & brand video) ──────────── */}
      {aiContentOpen && (
        <AiContentAgentModal
          slug={workspace.portal.slug}
          businessName={businessName}
          niche={workspace.portal.niche}
          city={city}
          products={products.map((p) => ({
            id: p.id,
            name: p.name,
            type: p.type,
            imageUrl: p.imageUrl || imageForProduct(p.name, p.type),
            description: p.description,
          }))}
          onClose={() => setAiContentOpen(false)}
          onApply={applyAiContent}
        />
      )}

      {/* ── Drawer: AI Draft Review Drawer ──────────────────────────────────── */}
      {aiDrawerOpen && (
        <AiDraftReviewDrawer
          drafts={aiDrafts}
          onUpdateDrafts={setAiDrafts}
          onApproved={async (approvedProducts) => {
            setBusy(true);
            try {
              // Dedupe against what the store already sells (plan §3 step 3)
              const normalize = (name: string) =>
                name.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
              const existingNames = new Set(products.map((p) => normalize(p.name)));
              const toAdd = approvedProducts.filter(
                (p: { name: string }) => !existingNames.has(normalize(String(p.name))),
              );
              const skipped = approvedProducts.length - toAdd.length;
              if (toAdd.length === 0) {
                toast("All of these items already exist in your store.", "warn");
                return;
              }

              // Resolve/create each category once, even when many items share it
              const catIdByName = new Map<string, string>();

              for (const p of toAdd) {
                const catKey = normalize(p.categoryName);
                let catId =
                  catIdByName.get(catKey) ??
                  categories.find((c) => normalize(c.name) === catKey)?.id;
                if (!catId) {
                  const catRes = await patchWorkspace(workspace.portal.slug, {
                    section: "categories",
                    category: { name: p.categoryName },
                  });
                  if (catRes.workspace) {
                    setCategories(catRes.workspace.categories);
                    catId = catRes.workspace.categories.find(
                      (c) => normalize(c.name) === catKey,
                    )?.id;
                    if (catId) catIdByName.set(catKey, catId);
                  }
                }

                await patchWorkspace(workspace.portal.slug, {
                  section: "products",
                  product: {
                    name: p.name,
                    description: p.description || describeProduct(p.name, p.type),
                    categoryId: catId || null,
                    price: p.price,
                    compareAtPrice: p.compareAtPrice,
                    type: p.type,
                    badges: p.badges,
                    imageUrl: p.imageUrl || imageForProduct(p.name, p.type),
                    source: "ai",
                    status: "draft",
                    aiConfidence: typeof p.confidence === "number" ? p.confidence : null,
                    isAvailable: true,
                  },
                });
              }

              // Refresh workspace
              const fresh = await patchWorkspace(workspace.portal.slug, { section: "code" });
              if (fresh.workspace) {
                setProducts(fresh.workspace.products);
                setCategories(fresh.workspace.categories);
                onChanged(fresh.workspace);
              }
              setAiDrawerOpen(false);
              toast(
                `Added ${toAdd.length} AI item(s) as drafts${skipped > 0 ? ` (${skipped} duplicate skipped)` : ""} — click "Save & Publish" when ready.`,
                "success",
              );
            } catch (e) {
              toast(e instanceof Error ? e.message : "Error saving drafts", "error");
            } finally {
              setBusy(false);
            }
          }}
          onClose={() => setAiDrawerOpen(false)}
        />
      )}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Target ProductCard Component (Matching Image 1 Exact Spec)
// ─────────────────────────────────────────────────────────────────────────────

/** Preview chrome tokens — derived from the canvas light/dark mode (Image 2). */
interface PreviewChrome {
  heading: string;
  subtext: string;
  body: string;
  chip: string;
  chipText: string;
  card: string;
  cardBorder: string;
  cardSolid: string;
  cardSolidBorder: string;
  cardShadow: string;
  sheet: string;
  input: string;
  inputBorder: string;
  frame: string;
}

function TargetProductCard({
  product,
  industry,
  accentColor,
  chrome,
  businessName,
  shopUrl,
  orderingMode,
  inquiryLabel,
  layout,
  onAdd,
  onInquire,
}: {
  product: PortalProduct;
  /** Business industry (from the AI agent) so untyped products infer correctly. */
  industry: IndustryId | null;
  accentColor: string;
  chrome: PreviewChrome;
  businessName: string;
  shopUrl: string;
  /** Store ordering mode (Sell / Inquiry) — drives the CTA label. */
  orderingMode: "instant" | "inquiry";
  /** Configured enquiry CTA label (Sell / Inquiry → Inquiry form text). */
  inquiryLabel: string;
  /** Appearance layout tweaks (radius, shadow, borders, type scale). */
  layout?: AppearanceLayout;
  onAdd: (product: PortalProduct) => void;
  onInquire: (product: PortalProduct) => void;
}) {
  const [added, setAdded] = useState(false);

  // The type the product really is — seeded products carry no `type`, so ask
  // the same inference the AI agent uses instead of assuming food.
  const productType = product.type ?? inferProductType(product.name, industry);

  // Deep link for sharing — lands on this exact product in the live shop (plan §5.7)
  const productUrl = `${shopUrl}#${product.id}`;

  // Compute discount percentage
  const discountPct =
    product.compareAtPrice && product.compareAtPrice > product.price
      ? Math.round(((product.compareAtPrice - product.price) / product.compareAtPrice) * 100)
      : null;

  // CTA label based on the store ordering mode (Sell / Inquiry): Sell adds to
  // the bag and checkouts with a payment link; Inquiry opens the designed form.
  const ctaLabel =
    orderingMode === "inquiry"
      ? inquiryLabel
      : productType === "service"
        ? "Add Service"
        : "Add Product";

  // Share handler: Web Share API with copy-link fallback (plan §5.7)
  async function handleShare(e: React.MouseEvent) {
    e.stopPropagation();
    const shareData = {
      title: product.name,
      text: `${product.name} - ₹${product.price} at ${businessName}`,
      url: productUrl,
    };
    if (navigator.share) {
      try {
        await navigator.share(shareData);
      } catch {
        // Dismissed share
      }
    } else {
      navigator.clipboard?.writeText(productUrl);
      toast("Product link copied to clipboard!", "success");
    }
  }

  // Add to cart / start enquiry — the studio preview owns the flows
  function handleCta(e: React.MouseEvent) {
    e.stopPropagation();
    if (orderingMode === "inquiry") {
      onInquire(product);
      return;
    }
    setAdded(true);
    onAdd(product);
    setTimeout(() => setAdded(false), 2000);
  }

  // Layout tweaks (Appearance → Layout): radius, shadow depth, borders, type.
  const layoutShadow = !layout
    ? chrome.cardShadow
    : layout.shadow === "none"
      ? "none"
      : layout.shadow === "deep"
        ? "0 18px 40px rgba(0,0,0,0.45)"
        : layout.shadow === "glow"
          ? `0 14px 36px rgba(0,0,0,0.4), 0 0 26px ${accentColor}40`
          : chrome.cardShadow;

  return (
    <div
      style={{
        background: chrome.cardSolid,
        borderRadius: 18 * (layout?.radiusScale ?? 1),
        overflow: "hidden",
        border: layout?.borderless ? "none" : `1px solid ${chrome.cardSolidBorder}`,
        boxShadow: layoutShadow,
        transition: "transform 0.15s ease",
        height: "100%",
        display: "flex",
        flexDirection: "column",
      }}
    >
      {/* Dish Image + Stacked Badges + Share Button */}
      <div
        style={{
          height: 155,
          position: "relative",
          background: `url('${product.imageUrl || imageForProduct(product.name, productType)}') center/cover no-repeat`,
        }}
      >
        {/* Stacked Badges (Top-Left) — Bestseller + % OFF (Matching Image 1) */}
        <div
          style={{
            position: "absolute",
            top: 10,
            left: 10,
            display: "flex",
            flexDirection: "column",
            gap: 5,
            alignItems: "flex-start",
          }}
        >
          {product.badges?.includes("bestseller") && (
            <span
              style={{
                background: "#EA580C",
                color: "#FFFFFF",
                fontSize: "0.62rem",
                fontWeight: 700,
                padding: "3px 8px",
                borderRadius: 6,
                boxShadow: "0 2px 6px rgba(0,0,0,0.3)",
              }}
            >
              Bestseller
            </span>
          )}
          {product.badges?.includes("chefs_pick") && (
            <span
              style={{
                background: "#D97706",
                color: "#FFFFFF",
                fontSize: "0.62rem",
                fontWeight: 700,
                padding: "3px 8px",
                borderRadius: 6,
                boxShadow: "0 2px 6px rgba(0,0,0,0.3)",
              }}
            >
              Chef&apos;s pick
            </span>
          )}
          {discountPct != null && discountPct > 0 && (
            <span
              style={{
                background: "#10B981",
                color: "#FFFFFF",
                fontSize: "0.62rem",
                fontWeight: 700,
                padding: "3px 8px",
                borderRadius: 6,
                boxShadow: "0 2px 6px rgba(0,0,0,0.3)",
              }}
            >
              {discountPct}% OFF
            </span>
          )}
        </div>

        {/* Share Button (Top-Right) (Matching Image 1) */}
        <button
          type="button"
          onClick={handleShare}
          style={{
            position: "absolute",
            top: 10,
            right: 10,
            width: 32,
            height: 32,
            borderRadius: "50%",
            background: "rgba(0, 0, 0, 0.45)",
            backdropFilter: "blur(4px)",
            border: "1px solid rgba(255, 255, 255, 0.2)",
            color: "#FFFFFF",
            display: "grid",
            placeItems: "center",
            cursor: "pointer",
          }}
          title="Share product"
        >
          <ShareIcon size={14} />
        </button>
      </div>

      {/* Dish Information */}
      <div style={{ padding: "0.85rem", minWidth: 0, flex: 1 }}>
        {/* Title: clamped to 2 lines, never clipped (plan §5.5) */}
        <div
          style={{
            fontSize: `${0.95 * (layout?.typeScale ?? 1)}rem`,
            fontWeight: 700,
            color: chrome.heading,
            display: "-webkit-box",
            WebkitLineClamp: 2,
            WebkitBoxOrient: "vertical",
            overflow: "hidden",
            lineHeight: 1.3,
          }}
          title={product.name}
        >
          {product.name}
        </div>

        {/* Description: 2-line clamped */}
        <div
          style={{
            fontSize: "0.7rem",
            color: chrome.subtext,
            marginTop: 4,
            display: "-webkit-box",
            WebkitLineClamp: 2,
            WebkitBoxOrient: "vertical",
            overflow: "hidden",
            lineHeight: 1.45,
          }}
        >
          {product.description || describeProduct(product.name, productType)}
        </div>

        {/* Boxed Price Block matching Target Image 1: label, bold price,
            strike-through below, and a text CTA aligned right (plan §5.3).
            flex-wrap keeps price and "Tap to add" from ever overlapping (§5.5) */}
        <div
          style={{
            background: chrome.card,
            border: `1px solid ${chrome.cardBorder}`,
            borderRadius: 12,
            padding: "0.65rem 0.85rem",
            marginTop: "0.75rem",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: 8,
          }}
        >
          <div style={{ minWidth: 0, flex: "1 1 110px" }}>
            <div
              style={{
                fontSize: "0.55rem",
                color: chrome.subtext,
                textTransform: "uppercase",
                fontWeight: 700,
                letterSpacing: "0.08em",
              }}
            >
              Regular price
            </div>
            <div
              style={{
                fontSize: "1.15rem",
                fontWeight: 800,
                color: chrome.heading,
                marginTop: 1,
                lineHeight: 1.15,
              }}
            >
              ₹{product.price}
            </div>
            {product.compareAtPrice && product.compareAtPrice > product.price && (
              <div
                style={{
                  fontSize: "0.72rem",
                  color: chrome.subtext,
                  textDecoration: "line-through",
                  marginTop: 1,
                }}
              >
                ₹{product.compareAtPrice}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={handleCta}
            style={{
              background: "none",
              border: "none",
              color: added ? "#10B981" : accentColor,
              fontSize: "0.74rem",
              fontWeight: 800,
              cursor: "pointer",
              padding: "0.25rem 0.15rem",
              whiteSpace: "nowrap",
              flexShrink: 0,
              transition: "color 0.15s ease",
              visibility: orderingMode === "inquiry" ? "hidden" : "visible",
            }}
          >
            {added ? "Added ✓" : ctaLabel}
          </button>
        </div>

        {/* Inquiry mode — full-width CTA pill (opens the designed form) */}
        {orderingMode === "inquiry" ? (
          <button
            type="button"
            onClick={handleCta}
            style={{
              width: "100%",
              marginTop: "0.65rem",
              background: accentColor,
              color: "#0F172A",
              border: "none",
              borderRadius: 9999,
              padding: "0.6rem 1rem",
              fontSize: "0.78rem",
              fontWeight: 800,
              cursor: "pointer",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: 6,
            }}
          >
            <span>🗨️</span> {ctaLabel}
          </button>
        ) : null}
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Modal: AI Product Agent Generator Prompt
// ─────────────────────────────────────────────────────────────────────────────

function AiAgentPromptModal({
  slug,
  businessCategory,
  onGenerated,
  onClose,
}: {
  slug: string;
  businessCategory?: string;
  onGenerated: (res: {
    category: string;
    categories: string[];
    products: Omit<AiDraftItem, "id" | "approved">[];
  }) => void;
  onClose: () => void;
}) {
  const [prompt, setPrompt] = useState(
    businessCategory ? `${businessCategory} menu with bestsellers and desserts` : "North Indian restaurant, 10 items, veg and non-veg"
  );
  const [categoryType, setCategoryType] = useState(businessCategory || "restaurant");
  const [productType, setProductType] = useState<"" | "menu_item" | "service" | "digital" | "physical">("");
  const [productCategory, setProductCategory] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleGenerate() {
    if (!prompt.trim()) return;
    setLoading(true);
    try {
      const res = await fetch(`/api/p/${slug}/ai-products`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt,
          businessCategory: categoryType,
          productType: productType || undefined,
          productCategory: productCategory.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || "AI generation failed");
      onGenerated(data);
      toast(
        data.engine === "claude"
          ? "Claude drafted products — review them below!"
          : "AI generated products ready for review!",
        "success",
      );
      if (data.stats?.lowConfidence > 0) {
        toast(`${data.stats.lowConfidence} item(s) had low confidence — double-check those prices.`, "warn");
      }
      if (data.stats?.droppedDuplicates > 0) {
        toast(`Skipped ${data.stats.droppedDuplicates} duplicate(s) of items you already sell.`, "success");
      }
    } catch (e) {
      toast(e instanceof Error ? e.message : "Generation failed", "error");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(0,0,0,0.65)",
        backdropFilter: "blur(6px)",
        display: "grid",
        placeItems: "center",
        zIndex: 110,
        padding: "1rem",
      }}
      onClick={onClose}
    >
      <div
        style={{
          background: "#161724",
          border: "1px solid rgba(255,255,255,0.1)",
          borderRadius: 20,
          maxWidth: 480,
          width: "100%",
          padding: "1.75rem",
          boxShadow: "0 20px 50px rgba(0,0,0,0.5)",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span style={{ fontSize: "1.1rem" }}>✨</span>
            <h3 style={{ fontSize: "1.1rem", fontWeight: 700, color: "#FFFFFF", margin: 0 }}>
              AI Product Agent
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            style={{ background: "none", border: "none", color: "#94A3B8", fontSize: "1.1rem", cursor: "pointer" }}
          >
            ✕
          </button>
        </div>

        <p style={{ fontSize: "0.75rem", color: "#94A3B8", margin: "0.65rem 0 1.25rem", lineHeight: 1.5 }}>
          Describe your business and what you sell. The AI will classify categories, write dish/service descriptions, suggest prices, and attach food photography.
        </p>

        <div style={{ display: "flex", flexDirection: "column", gap: "0.85rem" }}>
          <div>
            <label style={labelStyle}>BUSINESS CATEGORY</label>
            <select
              value={categoryType}
              onChange={(e) => setCategoryType(e.target.value)}
              style={inputStyle}
            >
              <option value="restaurant">Restaurant / Cafe / Food</option>
              <option value="agency">Digital Marketing &amp; Tech Agency</option>
              <option value="salon">Salon, Beauty &amp; Spa</option>
              <option value="fitness">Gym &amp; Fitness Coaching</option>
              <option value="retail">Retail &amp; Boutique</option>
            </select>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.6rem" }}>
            <div>
              <label style={labelStyle}>PRODUCT TYPE (OPTIONAL)</label>
              <select
                value={productType}
                onChange={(e) => setProductType(e.target.value as typeof productType)}
                style={inputStyle}
              >
                <option value="">Auto-detect</option>
                <option value="menu_item">Menu Item</option>
                <option value="service">Service</option>
                <option value="physical">Physical Goods</option>
                <option value="digital">Digital Product</option>
              </select>
            </div>
            <div>
              <label style={labelStyle}>PRODUCT CATEGORY (OPTIONAL)</label>
              <input
                value={productCategory}
                onChange={(e) => setProductCategory(e.target.value)}
                style={inputStyle}
                placeholder="e.g. Starters, Retainers"
              />
            </div>
          </div>

          <div>
            <label style={labelStyle}>PROMPT / WHAT DO YOU SELL?</label>
            <textarea
              rows={3}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              style={{ ...inputStyle, resize: "vertical" }}
              placeholder="e.g. North Indian restaurant in Kolkata, 10 items, veg and non-veg with biryani and rolls"
            />
          </div>

          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: "1rem" }}>
            <button
              type="button"
              onClick={onClose}
              style={{
                background: "rgba(255,255,255,0.06)",
                color: "#CBD5E1",
                border: "none",
                borderRadius: 8,
                padding: "0.55rem 1rem",
                fontSize: "0.78rem",
                cursor: "pointer",
              }}
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={loading}
              onClick={handleGenerate}
              style={{
                background: "linear-gradient(135deg, #EC4899 0%, #8B5CF6 100%)",
                color: "#FFFFFF",
                border: "none",
                borderRadius: 8,
                padding: "0.55rem 1.25rem",
                fontSize: "0.78rem",
                fontWeight: 700,
                cursor: "pointer",
                boxShadow: "0 2px 8px rgba(139,92,246,0.3)",
              }}
            >
              {loading ? "Generating Items…" : "Generate Products →"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Modal: Connect Google Business Profile (Reviews → Write a review)
// Google has no API that creates reviews — this dialog connects the listing so
// the widget can READ its reviews and post only the 5-star ones, and so the
// "Write a review" button opens Google's own review dialog for that listing.
// ─────────────────────────────────────────────────────────────────────────────

function GoogleBusinessConnectDialog({
  slug,
  businessName,
  onConnected,
  onClose,
}: {
  slug: string;
  businessName: string;
  onConnected: (state: GoogleReviewsState) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState(businessName);
  const [matches, setMatches] = useState<BusinessMatch[]>([]);
  const [searched, setSearched] = useState(false);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [connecting, setConnecting] = useState<string | null>(null);

  async function handleSearch() {
    if (!query.trim()) return;
    setSearching(true);
    setError(null);
    try {
      const res = await googleReviewsAction(slug, { action: "search", query: query.trim() });
      setMatches(res.matches ?? []);
      setSearched(true);
      if ((res.matches ?? []).length === 0) {
        setError(res.error ?? "No business listings found. Try adding your city, e.g. “Kaltivater Groups Kolkata”.");
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Search failed");
      setSearched(true);
    } finally {
      setSearching(false);
    }
  }

  async function handleConnect(match: BusinessMatch) {
    setConnecting(match.placeId);
    setError(null);
    try {
      const res = await googleReviewsAction(slug, {
        action: "connect",
        placeId: match.placeId,
        name: match.name,
        address: match.address,
      });
      onConnected(res);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Connect failed");
    } finally {
      setConnecting(null);
    }
  }

  const inputStyleModal: React.CSSProperties = {
    width: "100%",
    background: "rgba(255,255,255,0.06)",
    border: "1px solid rgba(255,255,255,0.12)",
    borderRadius: 8,
    padding: "0.55rem 0.7rem",
    fontSize: "0.8rem",
    color: "#FFFFFF",
    outline: "none",
  };

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(0,0,0,0.65)",
        backdropFilter: "blur(6px)",
        display: "grid",
        placeItems: "center",
        zIndex: 110,
        padding: "1rem",
      }}
      onClick={onClose}
    >
      <div
        style={{
          background: "#161724",
          border: "1px solid rgba(255,255,255,0.1)",
          borderRadius: 20,
          maxWidth: 480,
          width: "100%",
          padding: "1.75rem",
          boxShadow: "0 20px 50px rgba(0,0,0,0.5)",
          maxHeight: "85vh",
          overflowY: "auto",
        }}
        className="studio-modal"
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span style={{ fontSize: "1.1rem", fontWeight: 800, color: "#4285F4" }}>G</span>
            <h3 style={{ fontSize: "1.05rem", fontWeight: 700, color: "#FFFFFF", margin: 0 }}>
              Connect Google Business Profile
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            style={{ background: "none", border: "none", color: "#94A3B8", fontSize: "1.1rem", cursor: "pointer" }}
          >
            ✕
          </button>
        </div>

        <p style={{ fontSize: "0.74rem", color: "#94A3B8", margin: "0.65rem 0 1.1rem", lineHeight: 1.55 }}>
          Find your listing and connect it. Your store will then show your real Google
          reviews — <strong style={{ color: "#CBD5E1" }}>only the 5-star ones</strong> — and
          the “Write a review” button will open Google’s review page for your business.
        </p>

        <div style={{ display: "flex", gap: 8 }}>
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") void handleSearch();
            }}
            style={inputStyleModal}
            placeholder="Business name + city, e.g. Kaltivater Groups Kolkata"
          />
          <button
            type="button"
            disabled={searching || !query.trim()}
            onClick={() => void handleSearch()}
            style={{
              background: "#4285F4",
              color: "#FFFFFF",
              border: "none",
              borderRadius: 8,
              padding: "0 1rem",
              fontSize: "0.78rem",
              fontWeight: 700,
              cursor: "pointer",
              whiteSpace: "nowrap",
              opacity: searching || !query.trim() ? 0.6 : 1,
            }}
          >
            {searching ? "Searching…" : "Search"}
          </button>
        </div>

        {error && (
          <div
            style={{
              fontSize: "0.68rem",
              color: "#F87171",
              marginTop: "0.7rem",
              lineHeight: 1.45,
            }}
          >
            {error}
          </div>
        )}

        {searched && matches.length > 0 && (
          <div
            style={{
              marginTop: "0.9rem",
              display: "flex",
              flexDirection: "column",
              gap: "0.5rem",
            }}
          >
            <div style={{ fontSize: "0.66rem", fontWeight: 700, color: "#94A3B8", letterSpacing: "0.08em" }}>
              PICK YOUR LISTING
            </div>
            {matches.map((m) => (
              <button
                key={m.placeId}
                type="button"
                disabled={connecting !== null}
                onClick={() => void handleConnect(m)}
                style={{
                  textAlign: "left",
                  background: "rgba(255,255,255,0.05)",
                  border: "1px solid rgba(255,255,255,0.1)",
                  borderRadius: 10,
                  padding: "0.6rem 0.75rem",
                  cursor: "pointer",
                  display: "flex",
                  alignItems: "center",
                  gap: 10,
                  opacity: connecting && connecting !== m.placeId ? 0.5 : 1,
                }}
              >
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: "0.78rem", fontWeight: 700, color: "#FFFFFF" }}>{m.name}</div>
                  <div
                    style={{
                      fontSize: "0.64rem",
                      color: "#94A3B8",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {m.address}
                  </div>
                </div>
                {m.rating != null && (
                  <div style={{ fontSize: "0.66rem", color: "#F59E0B", fontWeight: 700, whiteSpace: "nowrap" }}>
                    ★ {m.rating.toFixed(1)}
                    {m.reviewCount != null ? <span style={{ color: "#94A3B8", fontWeight: 400 }}> ({m.reviewCount})</span> : null}
                  </div>
                )}
                <span
                  style={{
                    fontSize: "0.66rem",
                    fontWeight: 700,
                    color: connecting === m.placeId ? "#94A3B8" : "#34D399",
                    whiteSpace: "nowrap",
                  }}
                >
                  {connecting === m.placeId ? "Connecting…" : "Connect →"}
                </span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Drawer: AI Draft Review Drawer (Confirm & Approve Items)
// ─────────────────────────────────────────────────────────────────────────────

function AiDraftReviewDrawer({
  drafts,
  onUpdateDrafts,
  onApproved,
  onClose,
}: {
  drafts: AiDraftItem[];
  onUpdateDrafts: (d: AiDraftItem[]) => void;
  onApproved: (approved: AiDraftItem[]) => void;
  onClose: () => void;
}) {
  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(0,0,0,0.65)",
        backdropFilter: "blur(6px)",
        display: "flex",
        justifyContent: "flex-end",
        zIndex: 110,
      }}
      onClick={onClose}
    >
      <div
        style={{
          width: "100%",
          maxWidth: 520,
          background: "#11121E",
          borderLeft: "1px solid rgba(255,255,255,0.1)",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          boxShadow: "-10px 0 40px rgba(0,0,0,0.6)",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Drawer Header */}
        <div
          style={{
            padding: "1.25rem 1.5rem",
            borderBottom: "1px solid rgba(255,255,255,0.08)",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
          }}
        >
          <div>
            <div style={{ fontSize: "1.1rem", fontWeight: 700, color: "#FFFFFF" }}>
              Review AI Generated Products
            </div>
            <div style={{ fontSize: "0.72rem", color: "#94A3B8", marginTop: 2 }}>
              {drafts.length} items suggested. All prices are marked &quot;Suggested&quot; for your confirmation.
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            style={{ background: "none", border: "none", color: "#94A3B8", fontSize: "1.2rem", cursor: "pointer" }}
          >
            ✕
          </button>
        </div>

        {/* Drawer Item List */}
        <div style={{ flex: 1, overflowY: "auto", padding: "1.25rem 1.5rem", display: "flex", flexDirection: "column", gap: "0.85rem" }}>
          {drafts.map((d, index) => (
            <div
              key={d.id || index}
              style={{
                background: "rgba(255,255,255,0.03)",
                border: "1px solid rgba(255,255,255,0.08)",
                borderRadius: 14,
                padding: "0.85rem",
                display: "flex",
                gap: "0.85rem",
              }}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={d.imageUrl}
                alt={d.name}
                style={{ width: 70, height: 70, borderRadius: 10, objectFit: "cover", flexShrink: 0 }}
              />
              <div style={{ flex: 1 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
                  <div style={{ fontWeight: 700, fontSize: "0.88rem", color: "#FFFFFF" }}>{d.name}</div>
                  <button
                    type="button"
                    onClick={() => {
                      void confirmDialog("Are you sure you want to remove this item?", {
                        title: "Remove item?",
                        confirmLabel: "Remove",
                        danger: true,
                      }).then((ok) => {
                        if (ok) onUpdateDrafts(drafts.filter((_, i) => i !== index));
                      });
                    }}
                    style={{ background: "none", border: "none", color: "#EF4444", fontSize: "0.75rem", cursor: "pointer" }}
                  >
                    Delete
                  </button>
                </div>

                <div style={{ fontSize: "0.7rem", color: "#94A3B8", marginTop: 2, lineHeight: 1.4 }}>
                  <input
                    value={d.description}
                    onChange={(e) =>
                      onUpdateDrafts(drafts.map((x, i) => (i === index ? { ...x, description: e.target.value } : x)))
                    }
                    style={{
                      width: "100%",
                      boxSizing: "border-box",
                      background: "rgba(255,255,255,0.04)",
                      border: "1px solid rgba(255,255,255,0.08)",
                      borderRadius: 6,
                      padding: "3px 6px",
                      fontSize: "0.7rem",
                      color: "#CBD5E1",
                    }}
                    placeholder="Short description (under 120 characters)"
                  />
                </div>

                <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 6, flexWrap: "wrap" }}>
                  <span style={{ fontSize: "0.65rem", background: "rgba(99,102,241,0.15)", color: "#818CF8", padding: "2px 6px", borderRadius: 4 }}>
                    {d.categoryName}
                  </span>
                  <input
                    inputMode="numeric"
                    value={String(d.price ?? "")}
                    onChange={(e) =>
                      onUpdateDrafts(
                        drafts.map((x, i) =>
                          i === index ? { ...x, price: Number(e.target.value.replace(/\D/g, "")) || 0 } : x,
                        ),
                      )
                    }
                    style={{
                      width: 68,
                      background: "rgba(255,255,255,0.04)",
                      border: "1px solid rgba(255,255,255,0.12)",
                      borderRadius: 6,
                      padding: "2px 6px",
                      fontSize: "0.75rem",
                      fontWeight: 800,
                      color: "#FFFFFF",
                    }}
                    title="Suggested price — confirm or edit before approving"
                  />
                  {d.compareAtPrice ? (
                    <span style={{ fontSize: "0.68rem", color: "#64748B", textDecoration: "line-through" }}>
                      ₹{d.compareAtPrice}
                    </span>
                  ) : null}
                  <span style={{ fontSize: "0.62rem", color: "#F59E0B", fontWeight: 600 }}>
                    Suggested
                  </span>
                  {typeof d.confidence === "number" && d.confidence < 0.7 && (
                    <span
                      style={{
                        fontSize: "0.6rem",
                        fontWeight: 700,
                        color: "#FCA5A5",
                        background: "rgba(239,68,68,0.12)",
                        border: "1px solid rgba(239,68,68,0.3)",
                        borderRadius: 4,
                        padding: "1px 5px",
                      }}
                      title="The AI was unsure about this item — please double-check it."
                    >
                      Low confidence
                    </span>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>

        {/* Drawer Footer Actions */}
        <div
          style={{
            padding: "1rem 1.5rem",
            borderTop: "1px solid rgba(255,255,255,0.08)",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
          }}
        >
          <button
            type="button"
            onClick={onClose}
            style={{
              background: "none",
              border: "1px solid rgba(255,255,255,0.15)",
              color: "#CBD5E1",
              borderRadius: 8,
              padding: "0.55rem 1rem",
              fontSize: "0.78rem",
              cursor: "pointer",
            }}
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => onApproved(drafts)}
            style={{
              background: "#10B981",
              color: "#FFFFFF",
              border: "none",
              borderRadius: 8,
              padding: "0.55rem 1.25rem",
              fontSize: "0.78rem",
              fontWeight: 700,
              cursor: "pointer",
              boxShadow: "0 2px 8px rgba(16,185,129,0.3)",
            }}
          >
            Approve All ({drafts.length}) &amp; Add to Store
          </button>
        </div>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Storefront Panel Section Card (title + hint + fields)
// ─────────────────────────────────────────────────────────────────────────────

function StoreSection({
  title,
  hint,
  icon,
  action,
  children,
}: {
  title: string;
  hint?: string;
  icon?: React.ReactNode;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section
      style={{
        background: "rgba(255,255,255,0.02)",
        border: "1px solid rgba(255,255,255,0.06)",
        borderRadius: 12,
        padding: "1rem",
        display: "flex",
        flexDirection: "column",
        gap: "0.75rem",
        flexShrink: 0,
      }}
    >
      <div>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 8,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
            {icon ? <span style={{ fontSize: "0.9rem", lineHeight: 1 }}>{icon}</span> : null}
            <div style={{ fontSize: "0.85rem", fontWeight: 700, color: "#FFFFFF" }}>{title}</div>
          </div>
          {action}
        </div>
        {hint ? (
          <div style={{ fontSize: "0.68rem", color: "#64748B", marginTop: 2, lineHeight: 1.45 }}>
            {hint}
          </div>
        ) : null}
      </div>
      {children}
    </section>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Appearance pickers (plan §4): palette chips, layout cards, background tiles
// and segmented size controls.
// ─────────────────────────────────────────────────────────────────────────────

function PaletteChip({
  palette,
  name,
  selected,
  onSelect,
}: {
  palette: AppearancePalette | null;
  name?: string;
  selected: boolean;
  onSelect: () => void;
}) {
  const dots = palette?.swatch ?? ["#6366F1", "#8B5CF6", "#A855F7"];
  return (
    <button
      type="button"
      onClick={onSelect}
      style={{
        display: "flex",
        alignItems: "center",
        gap: 8,
        background: selected ? "rgba(99,102,241,0.14)" : "rgba(255,255,255,0.03)",
        border: selected ? "1px solid rgba(129,140,248,0.6)" : "1px solid rgba(255,255,255,0.07)",
        borderRadius: 10,
        padding: "0.5rem 0.65rem",
        cursor: "pointer",
        minWidth: 0,
      }}
    >
      <span style={{ display: "flex", gap: 3, flexShrink: 0 }}>
        {dots.map((c, i) => (
          <span
            key={`${c}-${i}`}
            style={{
              width: 12,
              height: 12,
              borderRadius: "50%",
              background: c,
              border: "1px solid rgba(255,255,255,0.15)",
            }}
          />
        ))}
      </span>
      <span
        style={{
          flex: 1,
          minWidth: 0,
          fontSize: "0.7rem",
          fontWeight: 600,
          color: "#FFFFFF",
          whiteSpace: "nowrap",
          overflow: "hidden",
          textOverflow: "ellipsis",
          textAlign: "left",
        }}
      >
        {palette?.name ?? name}
      </span>
      {selected ? (
        <span style={{ color: "#A5B4FC", fontWeight: 800, flexShrink: 0 }}>✓</span>
      ) : null}
    </button>
  );
}

function LayoutCard({
  layout,
  selected,
  onSelect,
}: {
  layout: AppearanceLayout;
  selected: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      title={layout.desc}
      style={{
        position: "relative",
        textAlign: "left",
        background: selected ? "rgba(99,102,241,0.14)" : "rgba(255,255,255,0.03)",
        border: selected ? "1px solid rgba(129,140,248,0.6)" : "1px solid rgba(255,255,255,0.07)",
        borderRadius: 10,
        padding: "0.55rem 0.65rem",
        cursor: "pointer",
        display: "flex",
        flexDirection: "column",
        gap: 6,
      }}
    >
      <div
        style={{
          width: "100%",
          height: 44,
          borderRadius: 6,
          background: "rgba(0,0,0,0.22)",
          color: selected ? "#A5B4FC" : "#64748B",
          padding: 4,
          boxSizing: "border-box",
          overflow: "hidden",
        }}
        dangerouslySetInnerHTML={{ __html: layout.wire }}
      />
      <div style={{ fontSize: "0.7rem", fontWeight: 700, color: "#FFFFFF" }}>{layout.name}</div>
      <div style={{ fontSize: "0.58rem", color: "#94A3B8", lineHeight: 1.35 }}>{layout.desc}</div>
      {selected ? (
        <span style={{ position: "absolute", top: 6, right: 8, color: "#A5B4FC", fontWeight: 800 }}>
          ✓
        </span>
      ) : null}
    </button>
  );
}

function BackgroundTile({
  name,
  css,
  selected,
  onSelect,
  children,
}: {
  name: string;
  css: string;
  selected: boolean;
  onSelect: () => void;
  children?: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      style={{
        position: "relative",
        padding: 0,
        borderRadius: 10,
        overflow: "hidden",
        border: selected ? "2px solid #818CF8" : "1px solid rgba(255,255,255,0.1)",
        cursor: "pointer",
        background: "none",
        lineHeight: 0,
      }}
    >
      <div style={{ height: 48, background: css, position: "relative" }}>{children}</div>
      <div
        style={{
          fontSize: "0.6rem",
          fontWeight: 700,
          color: "#CBD5E1",
          padding: "4px 6px",
          background: "rgba(0,0,0,0.45)",
          textAlign: "center",
          whiteSpace: "nowrap",
          overflow: "hidden",
          textOverflow: "ellipsis",
          lineHeight: 1.4,
        }}
      >
        {name}
      </div>
      {selected ? (
        <span
          style={{
            position: "absolute",
            top: 4,
            right: 6,
            color: "#FFFFFF",
            fontWeight: 800,
            textShadow: "0 1px 3px rgba(0,0,0,0.6)",
          }}
        >
          ✓
        </span>
      ) : null}
    </button>
  );
}

function Segmented({
  value,
  options,
  onChange,
}: {
  value: string;
  options: { value: string; label: string }[];
  onChange: (v: string) => void;
}) {
  return (
    <div
      style={{
        display: "flex",
        gap: 4,
        background: "rgba(255,255,255,0.04)",
        borderRadius: 8,
        padding: 3,
      }}
    >
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          onClick={() => onChange(o.value)}
          style={{
            flex: 1,
            padding: "0.35rem",
            borderRadius: 6,
            border: "none",
            cursor: "pointer",
            fontSize: "0.68rem",
            fontWeight: 700,
            background: value === o.value ? "#6366F1" : "transparent",
            color: value === o.value ? "#FFFFFF" : "#94A3B8",
          }}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Reusable Accordion Item
// ─────────────────────────────────────────────────────────────────────────────

function AccordionItem({
  title,
  icon,
  isOpen,
  onClick,
  children,
}: {
  title: string;
  icon: React.ReactNode;
  isOpen: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <div
      style={{
        borderRadius: 12,
        background: isOpen ? "rgba(99, 102, 241, 0.08)" : "rgba(255, 255, 255, 0.02)",
        border: isOpen
          ? "1px solid rgba(129, 140, 248, 0.35)"
          : "1px solid rgba(255, 255, 255, 0.06)",
        overflow: "hidden",
        // Flexbox gives an `overflow: hidden` item an automatic minimum size of
        // 0, so the open card used to be shrunk below its content and clipped —
        // with no overflow left, the panel scrollbar never appeared either.
        // Opting out of shrinking keeps the natural height and lets the panel
        // (.studio-panel) scroll with its visible scrollbar instead.
        flexShrink: 0,
        transition: "all 0.15s ease",
      }}
    >
      <button
        type="button"
        onClick={onClick}
        style={{
          width: "100%",
          padding: "0.85rem 1rem",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          background: "none",
          border: "none",
          color: isOpen ? "#FFFFFF" : "#CBD5E1",
          cursor: "pointer",
          fontSize: "0.85rem",
          fontWeight: 600,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 10, overflow: "hidden" }}>
          <span style={{ color: isOpen ? "#818CF8" : "#94A3B8", flexShrink: 0 }}>{icon}</span>
          <span style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
            {title}
          </span>
        </div>
        <span
          style={{
            fontSize: "0.7rem",
            color: "#64748B",
            transform: isOpen ? "rotate(180deg)" : "rotate(0deg)",
            transition: "transform 0.15s ease",
            flexShrink: 0,
            marginLeft: 8,
          }}
        >
          ▼
        </span>
      </button>

      {isOpen && (
        <div
          style={{
            padding: "0.25rem 1rem 1rem",
            borderTop: "1px solid rgba(255,255,255,0.05)",
          }}
        >
          {children}
        </div>
      )}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Reusable Toggle Switch
// ─────────────────────────────────────────────────────────────────────────────

function ToggleSwitch({
  checked,
  onChange,
}: {
  checked: boolean;
  onChange: (c: boolean) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onChange(!checked)}
      style={{
        width: 38,
        height: 22,
        borderRadius: 9999,
        background: checked ? "#6366F1" : "rgba(255,255,255,0.15)",
        border: "none",
        cursor: "pointer",
        position: "relative",
        padding: 2,
        transition: "background 0.15s ease",
        flexShrink: 0,
      }}
    >
      <div
        style={{
          width: 18,
          height: 18,
          borderRadius: "50%",
          background: "#FFFFFF",
          transform: checked ? "translateX(16px)" : "translateX(0px)",
          transition: "transform 0.15s ease",
        }}
      />
    </button>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Styles
// ─────────────────────────────────────────────────────────────────────────────

const labelStyle: React.CSSProperties = {
  fontSize: "0.62rem",
  fontWeight: 800,
  letterSpacing: "0.08em",
  color: "#94A3B8",
  textTransform: "uppercase",
  display: "block",
  marginBottom: 4,
};

const inputStyle: React.CSSProperties = {
  width: "100%",
  padding: "0.5rem 0.75rem",
  fontSize: "0.78rem",
  background: "rgba(0,0,0,0.25)",
  border: "1px solid rgba(255,255,255,0.12)",
  borderRadius: 8,
  color: "#FFFFFF",
};

// Shoppable Catalogue carousel arrows (Storefront panel).
const arrowBtnStyle: React.CSSProperties = {
  width: 26,
  height: 26,
  borderRadius: 8,
  background: "rgba(255,255,255,0.06)",
  color: "#E2E8F0",
  border: "1px solid rgba(255,255,255,0.12)",
  cursor: "pointer",
  fontSize: "0.95rem",
  lineHeight: 1,
  display: "grid",
  placeItems: "center",
  padding: 0,
  flexShrink: 0,
};

// Small square icon button (Products ▸ category rows & editor header).
const smallIconBtnStyle: React.CSSProperties = {
  background: "rgba(255,255,255,0.06)",
  color: "#CBD5E1",
  border: "1px solid rgba(255,255,255,0.1)",
  borderRadius: 6,
  width: 24,
  height: 24,
  display: "grid",
  placeItems: "center",
  fontSize: "0.72rem",
  cursor: "pointer",
  padding: 0,
  lineHeight: 1,
  flexShrink: 0,
};

// Ghost button (Appearance panel: Undo / Revert / group disclosure).
const ghostBtnStyle: React.CSSProperties = {
  background: "rgba(255,255,255,0.06)",
  color: "#E2E8F0",
  border: "1px solid rgba(255,255,255,0.12)",
  borderRadius: 8,
  padding: "0.5rem 0.85rem",
  fontSize: "0.72rem",
  fontWeight: 700,
  cursor: "pointer",
  whiteSpace: "nowrap",
};

// Inline product editor footer buttons.
const cancelBtnStyle: React.CSSProperties = {
  background: "rgba(255,255,255,0.06)",
  color: "#CBD5E1",
  border: "none",
  borderRadius: 8,
  padding: "0.5rem 0.9rem",
  fontSize: "0.73rem",
  fontWeight: 700,
  cursor: "pointer",
};

const saveBtnStyle: React.CSSProperties = {
  background: "#2563EB",
  color: "#FFFFFF",
  border: "none",
  borderRadius: 8,
  padding: "0.5rem 1.15rem",
  fontSize: "0.73rem",
  fontWeight: 700,
  cursor: "pointer",
};

// ─────────────────────────────────────────────────────────────────────────────
// Icons
// ─────────────────────────────────────────────────────────────────────────────

function StorefrontIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="m2 7 4.41-4.41A2 2 0 0 1 7.83 2h8.34a2 2 0 0 1 1.42.59L22 7" />
      <path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8" />
      <path d="M15 22v-4a2 2 0 0 0-2-2h-2a2 2 0 0 0-2 2v4" />
      <path d="M2 7h20" />
    </svg>
  );
}

function ProductBoxIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z" />
      <path d="m3.3 7 8.7 5 8.7-5" />
      <path d="M12 22V12" />
    </svg>
  );
}

function SellInquiryIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
    </svg>
  );
}

function AppearanceIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <line x1="4" x2="20" y1="21" y2="21" />
      <line x1="4" x2="20" y1="3" y2="3" />
      <line x1="4" x2="20" y1="12" y2="12" />
      <circle cx="16" cy="12" r="3" />
      <circle cx="8" cy="3" r="3" />
      <circle cx="12" cy="21" r="3" />
    </svg>
  );
}

function MarketingIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="m3 11 18-5v12L3 14v-3z" />
      <path d="M11.6 16.8a3 3 0 1 1-5.8-1.6" />
    </svg>
  );
}

function ReviewStarIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
    </svg>
  );
}

function CheckoutIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="8" cy="21" r="1" />
      <circle cx="19" cy="21" r="1" />
      <path d="M2.05 2.05h2l2.66 12.42a2 2 0 0 0 2 1.58h9.78a2 2 0 0 0 1.95-1.57l1.65-7.43H5.12" />
    </svg>
  );
}

function PaymentIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="2" y="5" width="20" height="14" rx="2" />
      <line x1="2" y1="10" x2="22" y2="10" />
    </svg>
  );
}

function InsightsIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 3v18h18" />
      <path d="M7 15v-4" />
      <path d="M12 15V9" />
      <path d="M17 15v-7" />
    </svg>
  );
}

function AiToolsIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 3l1.9 4.6L18.5 9.5l-4.6 1.9L12 16l-1.9-4.6L5.5 9.5l4.6-1.9L12 3z" />
      <path d="M19 14l.8 2.2L22 17l-2.2.8L19 20l-.8-2.2L16 17l2.2-.8L19 14z" />
    </svg>
  );
}

function SeoIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="11" cy="11" r="8" />
      <line x1="21" y1="21" x2="16.65" y2="16.65" />
    </svg>
  );
}

function DomainIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="10" />
      <line x1="2" y1="12" x2="22" y2="12" />
      <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" />
    </svg>
  );
}

function MobileAppIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="5" y="2" width="14" height="20" rx="2.5" />
      <line x1="10.5" y1="18.5" x2="13.5" y2="18.5" />
    </svg>
  );
}

function ShareIcon({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="18" cy="5" r="3" />
      <circle cx="6" cy="12" r="3" />
      <circle cx="18" cy="19" r="3" />
      <line x1="8.59" y1="13.51" x2="15.42" y2="17.49" />
      <line x1="15.41" y1="6.51" x2="8.59" y2="10.49" />
    </svg>
  );
}
