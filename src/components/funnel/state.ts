import { accentVarsFor, resolveAccent } from "./accents";
import { GENERATED_TEMPLATES } from "./templates";
export interface Benefit {
  id: string;
  text: string;
  enabled: boolean;
}

/** A question the owner adds to the opt-in form. The answer is saved with the lead. */
export interface ExtraQuestion {
  id: string;
  label: string;
  type: "text" | "long" | "choice";
  /** Answers to pick from when type is "choice". */
  options: string[];
  required: boolean;
}

export const MAX_EXTRA_QUESTIONS = 8;

export interface Testimonial {
  id: string;
  quote: string;
  authorName: string;
  authorRole: string;
  rating: number;
}

export interface FaqItem {
  id: string;
  question: string;
  answer: string;
}

/** A section/card background: hex color + 0..1 alpha. */
export interface Tint {
  color: string;
  alpha: number;
}

/** Full-width page bands whose background color is customizable. */
export type BandKey = "hero" | "testimonials" | "faq";

/** Individual cards/bars whose background color is customizable. */
export type CardKey = "announcement" | "formCard" | "testimonialCard" | "faqRow" | "eventCard";

export interface TrackingEvent {
  id: string;
  name: string;
  code: string;
}

export interface PageState {
  headline: string;
  subheadline: string;
  eyebrow: string;
  announcementBar: string;
  buttonText: string;
  mediaMode: "image" | "video" | "none";
  mediaUrl: string;
  layoutKey: string;
  benefits: Benefit[];
  whatsInside: Benefit[];
  urgencyBadge: string;
  showSignupCounter: boolean;
  headStartCount: number;
  starRating: number | null;
  testimonials: Testimonial[];
  aboutYouBlurb: string;
  thankYouHeadline: string;
  thankYouMessage: string;
  thankYouButtonText: string;
  thankYouDeliveryMode: "upload_file" | "external_link";
  thankYouLinkUrl: string;
  thankYouConfetti: boolean;
  /** Prepend "Hey {first name}," to the thank-you headline. */
  thankYouGreet: boolean;
  quizMode: "form_only" | "quiz_only" | "quiz_and_form";
  designAccentColor: string;
  designTemplateKey: string;
  designAuroraBackground: boolean;
  /** Per-band background overrides. null = follow the template's default (or stay transparent). */
  designBandBg: Record<BandKey, Tint | null>;
  /** Per-card background overrides. null = follow the template's default (or keep the built-in surface). */
  designCardBg: Record<CardKey, Tint | null>;
  pipelineId: string | null;
  pipelineName: string;
  formShowEmail: boolean;
  formShowPhone: boolean;
  formAskPhoneTwice: boolean;
  formPreventDuplicates: boolean;
  formOneQuestionAtATime: boolean;
  /** Extra questions asked after name / email / phone. */
  formExtraQuestions: ExtraQuestion[];
  formConsentEnabled: boolean;
  /** Small privacy line under the form ("Unsubscribe anytime"). */
  formShowPrivacyNote: boolean;
  formConsentSms: boolean;
  formConsentCall: boolean;
  formConsentEmail: boolean;
  formConsentText: string;
  boosterEventEnabled: boolean;
  boosterCountdownEnabled: boolean;
  boosterStickyCta: boolean;
  boosterFaq: boolean;
  boosterExitIntent: boolean;
  boosterLiveToasts: boolean;
  eventDateTime: string;
  /** Heading of the save-the-date card (blank = "Save the date"). */
  eventLabel: string;
  /** Sticky mobile button text (blank = main form button text). */
  stickyButtonText: string;
  /** FAQ section title (blank = "Frequently Asked Questions"). */
  faqTitle: string;
  /** Exit-intent popup copy (blank = built-in defaults). */
  exitHeading: string;
  exitMessage: string;
  exitButtonText: string;
  faqItems: FaqItem[];
  /** Ad-platform base pixel code (runs on the opt-in and thank-you pages). */
  trackingBase: string;
  /** Event pixels — fire on the thank-you page only (the conversion moment). */
  trackingEvents: TrackingEvent[];
  /** Set once a Publish has been confirmed by the server (persists the "Live" status across reloads). */
  published?: boolean;
}

export interface PageTemplate {
  key: string;
  name: string;
  category: string;
  bg: string;
  pattern?: string;
  light?: boolean;
  /** True when `bg` references var(--accent*) — the page root sets those from the chosen accent. */
  accentAware?: boolean;
  /** Default band backgrounds for this template (any CSS background — gradients allowed). */
  bands?: Partial<Record<BandKey, string>>;
  /** Default card/bar backgrounds for this template (any CSS background — gradients allowed). */
  cards?: Partial<Record<CardKey, string>>;
}

const BASE_TEMPLATES: PageTemplate[] = [
  { key: "solid-white", name: "White", category: "solid", bg: "#FFFFFF", light: true },
  { key: "solid-dark", name: "Dark", category: "solid", bg: "var(--bg-base)" },
  { key: "gradient-peach-cream", name: "Peach Cream", category: "gradient", bg: "linear-gradient(135deg, #f4a261, #fdf5e4)", light: true },
  { key: "gradient-pink-blush", name: "Pink Blush", category: "gradient", bg: "linear-gradient(135deg, #be185d, #f9a8d4)", light: true },
  { key: "gradient-navy-violet", name: "Navy Violet", category: "gradient", bg: "linear-gradient(135deg, #1e1b4b, #4c1d95)" },
  { key: "gradient-lime", name: "Lime", category: "gradient", bg: "linear-gradient(135deg, #84cc16, #d9f99d)", light: true },
  { key: "gradient-maroon", name: "Maroon", category: "gradient", bg: "linear-gradient(135deg, #4c0519, #881337)" },
  { key: "gradient-midnight-plum", name: "Midnight Plum", category: "gradient", bg: "linear-gradient(135deg, #0f172a 0%, #1e1b4b 50%, #311042 100%)" },
  { key: "gradient-midnight-zinc", name: "Midnight Zinc", category: "gradient", bg: "linear-gradient(135deg, #09090b 0%, #18181b 60%, #27272a 100%)" },
  { key: "gradient-orchid-night", name: "Orchid Night", category: "gradient", bg: "linear-gradient(135deg, #180518 0%, #35082a 50%, #4a0d36 100%)" },
  {
    key: "gradient-plum-pink",
    name: "Plum Pink",
    category: "gradient",
    bg: "radial-gradient(ellipse 90% 55% at 80% 6%, rgba(236, 57, 142, 0.3) 0%, rgba(236, 57, 142, 0) 62%), radial-gradient(ellipse 70% 45% at 10% 0%, rgba(124, 58, 180, 0.22) 0%, rgba(124, 58, 180, 0) 60%), linear-gradient(180deg, #2c1639 0%, #241335 26%, #170d22 58%, #1a1020 78%, #241419 100%)",
    bands: {
      testimonials: "rgba(0, 0, 0, 0.22)",
      faq: "rgba(0, 0, 0, 0.32)",
    },
    cards: {
      announcement: "#EE3D96",
      formCard: "linear-gradient(150deg, rgba(236, 57, 142, 0.18) 0%, rgba(255, 255, 255, 0.06) 55%, rgba(255, 255, 255, 0.02) 100%)",
      testimonialCard: "linear-gradient(150deg, rgba(255, 255, 255, 0.08), rgba(255, 255, 255, 0.03))",
      faqRow: "linear-gradient(150deg, rgba(255, 255, 255, 0.09), rgba(255, 255, 255, 0.035))",
      eventCard: "linear-gradient(135deg, #5B2B56 0%, #7C2E64 100%)",
    },
  },
  { key: "radial-sunburst-red", name: "Sunburst Red", category: "radial", bg: "radial-gradient(ellipse at center, #ef4444 0%, #1c0404 80%)" },
  { key: "radial-sunburst-orange", name: "Sunburst Orange", category: "radial", bg: "radial-gradient(ellipse at center, #f97316 0%, #1c0b04 80%)" },
  { key: "radial-sunburst-teal", name: "Sunburst Teal", category: "radial", bg: "radial-gradient(ellipse at center, #14b8a6 0%, #04100e 80%)" },
  { key: "radial-sunburst-pink", name: "Sunburst Pink", category: "radial", bg: "radial-gradient(ellipse at center, #ec4899 0%, #1c0410 80%)" },
  { key: "textured-grid-navy", name: "Grid Navy", category: "textured", bg: "#0f1629", pattern: "graph-grid" },
  { key: "textured-grid-charcoal-1", name: "Grid Charcoal", category: "textured", bg: "#0e0e14", pattern: "graph-grid" },
  { key: "textured-grid-charcoal-2", name: "Grid Dark", category: "textured", bg: "#111115", pattern: "dot-grid" },
  { key: "textured-grid-green", name: "Grid Green", category: "textured", bg: "#031a0e", pattern: "graph-grid" },
];

export const PAGE_TEMPLATES: PageTemplate[] = [...BASE_TEMPLATES, ...GENERATED_TEMPLATES];

export const DEFAULT_PAGE_STATE: PageState = {
  headline: "",
  subheadline: "",
  eyebrow: "Free guide",
  announcementBar: "",
  buttonText: "",
  mediaMode: "none",
  mediaUrl: "",
  layoutKey: "spotlight",
  benefits: [],
  whatsInside: [
    { id: "w1", text: "Special price for first-time customers", enabled: true },
    { id: "w2", text: "Friendly, local service you can trust", enabled: true },
    { id: "w3", text: "Redeem in-store or by appointment", enabled: true },
  ],
  urgencyBadge: "",
  showSignupCounter: true,
  headStartCount: 0,
  starRating: 5,
  testimonials: [],
  aboutYouBlurb:
    "Cluvex Digital Solutions is a small studio helping local business owners grow with simple, proven digital systems — no tech skills, no team, no office needed.",
  thankYouHeadline: "You're in! 🎉",
  thankYouMessage: "",
  thankYouButtonText: "Download My Free Guide",
  thankYouDeliveryMode: "external_link",
  thankYouLinkUrl: "",
  thankYouConfetti: true,
  thankYouGreet: true,
  quizMode: "form_only",
  designAccentColor: "",
  designTemplateKey: "gradient-navy-violet",
  designAuroraBackground: true,
  designBandBg: { hero: null, testimonials: null, faq: null },
  designCardBg: { announcement: null, formCard: null, testimonialCard: null, faqRow: null, eventCard: null },
  pipelineId: "pipe-1",
  pipelineName: "Lead Magnet Leads",
  formShowEmail: true,
  formShowPhone: true,
  formAskPhoneTwice: true,
  formPreventDuplicates: true,
  formOneQuestionAtATime: true,
  formExtraQuestions: [],
  formConsentEnabled: true,
  formShowPrivacyNote: true,
  formConsentSms: true,
  formConsentCall: true,
  formConsentEmail: true,
  formConsentText:
    "I agree to be contacted about this enquiry by phone, SMS and email, including messages sent by an automated AI assistant. I can reply STOP at any time to opt out.",
  boosterEventEnabled: true,
  boosterCountdownEnabled: false,
  boosterStickyCta: true,
  boosterFaq: true,
  boosterExitIntent: true,
  boosterLiveToasts: false,
  eventDateTime: "",
  eventLabel: "",
  stickyButtonText: "",
  faqTitle: "",
  exitHeading: "",
  exitMessage: "",
  exitButtonText: "",
  trackingBase: "",
  trackingEvents: [],
  faqItems: [
    {
      id: "faq-1",
      question: "How do I receive the resource after signing up?",
      answer:
        "You'll get an email with your access link within a few minutes of submitting the form. Check your spam folder just in case.",
    },
    {
      id: "faq-2",
      question: "Is this really free?",
      answer: "Yes — 100% free with no credit card required. Enter your details and we'll send it straight to your inbox.",
    },
  ],
};

export function accentOf(state: PageState): string {
  return resolveAccent(state.designAccentColor, templateIsLight(state)).hex;
}

/** CSS variables for the funnel root: --accent, --accent-light/-dark/-glow and --on-accent. */
export function accentVars(state: PageState): Record<string, string> {
  return accentVarsFor(state.designAccentColor, templateIsLight(state));
}

export const STAR_COLOR = "#FBBF24";

export function mix(color: string, pct: number): string {
  return `color-mix(in srgb, ${color} ${pct}%, transparent)`;
}

export function templateBg(state: PageState): string {
  return PAGE_TEMPLATES.find((t) => t.key === state.designTemplateKey)?.bg ?? "var(--bg-base)";
}

/**
 * The colour a template is "about" (e.g. crimson for Maroon), for layouts whose coloured band should follow the page
 * theme when no accent was picked. Null for light templates and for ones with no clearly coloured stop.
 */
export function templateAccentHint(state: PageState): string | null {
  const t = PAGE_TEMPLATES.find((x) => x.key === state.designTemplateKey);
  if (!t || t.light) return null;
  const hexes = t.bg.match(/#[0-9a-fA-F]{6}\b/g) ?? [];
  let best: { hex: string; score: number } | null = null;
  for (const hex of hexes) {
    const r = parseInt(hex.slice(1, 3), 16) / 255;
    const g = parseInt(hex.slice(3, 5), 16) / 255;
    const b = parseInt(hex.slice(5, 7), 16) / 255;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const l = (max + min) / 2;
    const sat = max === min ? 0 : (max - min) / (1 - Math.abs(2 * l - 1));
    if (sat < 0.35 || l < 0.25 || l > 0.75) continue;
    const score = sat * (1 - Math.abs(l - 0.45));
    if (!best || score > best.score) best = { hex: hex.toUpperCase(), score };
  }
  return best ? best.hex : null;
}

export function templateIsLight(state: PageState): boolean {
  return PAGE_TEMPLATES.find((t) => t.key === state.designTemplateKey)?.light === true;
}

function templateOf(state: PageState): PageTemplate | undefined {
  return PAGE_TEMPLATES.find((t) => t.key === state.designTemplateKey);
}

export function tintToCss(tint: Tint): string {
  return `color-mix(in srgb, ${tint.color} ${Math.round(tint.alpha * 100)}%, transparent)`;
}

/** The user's per-band override, or null to follow the template/theme. */
export function bandOverrideTint(state: PageState, key: BandKey): Tint | null {
  return state.designBandBg?.[key] ?? null;
}

/** The user's per-card override, or null to follow the template/theme. */
export function cardOverrideTint(state: PageState, key: CardKey): Tint | null {
  return state.designCardBg?.[key] ?? null;
}

/** CSS background for a band — null keeps the band transparent so the page background shows through. */
export function bandBgOf(state: PageState, key: BandKey): string | null {
  const tint = state.designBandBg?.[key];
  if (tint) return tint.alpha > 0 ? tintToCss(tint) : "transparent";
  return templateOf(state)?.bands?.[key] ?? null;
}

/**
 * CSS background for a card/bar: user override → template default → theme-following gradient glass.
 * The fallbacks are translucent gradients so surfaces always blend with the template background
 * instead of a fixed dark color.
 */
export function cardBgOf(state: PageState, key: CardKey): string {
  const tint = state.designCardBg?.[key];
  if (tint) return tint.alpha > 0 ? tintToCss(tint) : "transparent";
  const fromTemplate = templateOf(state)?.cards?.[key];
  if (fromTemplate) return fromTemplate;

  const accent = accentOf(state);
  const light = templateIsLight(state);
  switch (key) {
    case "announcement":
      return accent;
    case "eventCard":
      return light
        ? `linear-gradient(135deg, color-mix(in srgb, ${accent} 22%, #ffffff), color-mix(in srgb, ${accent} 9%, #ffffff))`
        : `linear-gradient(135deg, ${mix(accent, 58)}, ${mix(accent, 32)})`;
    case "formCard":
      return light
        ? "linear-gradient(150deg, rgba(255, 255, 255, 0.92), rgba(255, 255, 255, 0.7))"
        : `linear-gradient(150deg, ${mix(accent, 18)}, color-mix(in srgb, #ffffff 7%, transparent))`;
    case "testimonialCard":
    case "faqRow":
    default:
      return light
        ? "linear-gradient(150deg, rgba(255, 255, 255, 0.9), rgba(255, 255, 255, 0.72))"
        : "linear-gradient(150deg, color-mix(in srgb, #ffffff 8%, transparent), color-mix(in srgb, #ffffff 3%, transparent))";
  }
}
