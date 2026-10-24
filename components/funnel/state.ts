export interface Benefit {
  id: string;
  text: string;
  enabled: boolean;
}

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
  quizMode: "form_only" | "quiz_only" | "quiz_and_form";
  designAccentColor: string;
  designTemplateKey: string;
  designAuroraBackground: boolean;
  pipelineId: string | null;
  pipelineName: string;
  formShowEmail: boolean;
  formShowPhone: boolean;
  formAskPhoneTwice: boolean;
  formPreventDuplicates: boolean;
  formOneQuestionAtATime: boolean;
  formConsentEnabled: boolean;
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
  faqItems: FaqItem[];
}

export interface PageTemplate {
  key: string;
  name: string;
  category: string;
  bg: string;
  pattern?: string;
  light?: boolean;
}

export const PAGE_TEMPLATES: PageTemplate[] = [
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
  { key: "radial-sunburst-red", name: "Sunburst Red", category: "radial", bg: "radial-gradient(ellipse at center, #ef4444 0%, #1c0404 80%)" },
  { key: "radial-sunburst-orange", name: "Sunburst Orange", category: "radial", bg: "radial-gradient(ellipse at center, #f97316 0%, #1c0b04 80%)" },
  { key: "radial-sunburst-teal", name: "Sunburst Teal", category: "radial", bg: "radial-gradient(ellipse at center, #14b8a6 0%, #04100e 80%)" },
  { key: "radial-sunburst-pink", name: "Sunburst Pink", category: "radial", bg: "radial-gradient(ellipse at center, #ec4899 0%, #1c0410 80%)" },
  { key: "textured-grid-navy", name: "Grid Navy", category: "textured", bg: "#0f1629", pattern: "graph-grid" },
  { key: "textured-grid-charcoal-1", name: "Grid Charcoal", category: "textured", bg: "#0e0e14", pattern: "graph-grid" },
  { key: "textured-grid-charcoal-2", name: "Grid Dark", category: "textured", bg: "#111115", pattern: "dot-grid" },
  { key: "textured-grid-green", name: "Grid Green", category: "textured", bg: "#031a0e", pattern: "graph-grid" },
];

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
  quizMode: "form_only",
  designAccentColor: "",
  designTemplateKey: "gradient-navy-violet",
  designAuroraBackground: true,
  pipelineId: "pipe-1",
  pipelineName: "Lead Magnet Leads",
  formShowEmail: true,
  formShowPhone: true,
  formAskPhoneTwice: true,
  formPreventDuplicates: true,
  formOneQuestionAtATime: true,
  formConsentEnabled: true,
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
  return state.designAccentColor || "var(--accent)";
}

export const STAR_COLOR = "#FBBF24";

export function mix(color: string, pct: number): string {
  return `color-mix(in srgb, ${color} ${pct}%, transparent)`;
}

export function templateBg(state: PageState): string {
  return PAGE_TEMPLATES.find((t) => t.key === state.designTemplateKey)?.bg ?? "var(--bg-base)";
}

export function templateIsLight(state: PageState): boolean {
  return PAGE_TEMPLATES.find((t) => t.key === state.designTemplateKey)?.light === true;
}
