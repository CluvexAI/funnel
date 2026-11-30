/**
 * Lead-magnet starters: the "Choose a starter" picker on the Lead Magnets page.
 * Each starter pre-builds the opt-in page (hero, benefits, form) that opens in
 * the page builder, ready to edit.
 */
import { templateElement as el } from "./prebuilt";
import { createSection, childrenOf, type AnyNode, type ContainerNode, type NodeStyle } from "./model";

export type StarterTab = "popular" | "local" | "online";
export type StarterIcon =
  | "file" | "ticket" | "calendar-check" | "store" | "calendar-clock" | "calculator"
  | "utensils" | "dumbbell" | "book" | "checklist" | "video" | "mail" | "trophy";

export interface Starter {
  key: string;
  tab: StarterTab;
  name: string;
  description: string;
  icon: StarterIcon;
  /** Blank page opens an empty builder instead of a pre-built page. */
  blank?: boolean;
  /** Opens the guided editor, pre-filled from GUIDED_STARTER_STATES, instead of the drag-and-drop builder. */
  guided?: boolean;
  eyebrow?: string;
  headline?: string;
  subheadline?: string;
  bullets?: string[];
  buttonText?: string;
  showPhone?: boolean;
  /** Suggested lead-magnet title. */
  title: string;
}

export const STARTER_TABS: Array<{ key: StarterTab; label: string; hint: string }> = [
  { key: "popular", label: "Popular", hint: "Great for almost any business" },
  { key: "local", label: "Local business", hint: "Shops, salons, restaurants, trades & services" },
  { key: "online", label: "Online & creators", hint: "Coaches, creators, courses & digital offers" },
];

export const STARTERS: Starter[] = [
  // ─── Popular ───
  { key: "blank", tab: "popular", name: "Blank page", description: "Start from scratch", icon: "file", blank: true, title: "Free download" },
  {
    key: "discount-coupon", tab: "popular", name: "Discount / coupon", description: "Capture leads with a special offer", icon: "ticket", guided: true,
    title: "Exclusive discount", eyebrow: "LIMITED-TIME OFFER",
    headline: "Get 20% Off Your First Order",
    subheadline: "Enter your details and we'll send your coupon code straight to your inbox.",
    bullets: ["Instant coupon delivered by email", "Valid on your first purchase", "No spam — unsubscribe any time"],
    buttonText: "Send Me My Coupon",
  },
  {
    key: "free-consult", tab: "popular", name: "Free consult / call", description: "Book calls and consultations", icon: "calendar-check", guided: true,
    title: "Free consultation", eyebrow: "FREE 30-MINUTE CALL",
    headline: "Book your free consultation",
    subheadline: "Tell us a bit about you and we'll be in touch to schedule your free call.",
    bullets: ["A no-pressure, free session", "Personalised advice for your situation", "Clear next steps to move forward"],
    buttonText: "Request my free call", showPhone: true,
  },
  // ─── Local business ───
  {
    key: "local-offer", tab: "local", name: "Local business offer", description: "New-customer deal for a local shop or service", icon: "store", guided: true,
    title: "New Customer Offer", eyebrow: "NEW CUSTOMERS ONLY",
    headline: "Get your exclusive new-customer offer",
    subheadline: "Enter your details to unlock a special deal at our local business.",
    bullets: ["Special price for first-time customers", "Friendly, local service you can trust", "Redeem in-store or by appointment"],
    buttonText: "Claim my offer", showPhone: true,
  },
  {
    key: "book-appointment", tab: "local", name: "Book an appointment", description: "Salons, clinics, repair & home services", icon: "calendar-clock", guided: true,
    title: "Book an appointment", eyebrow: "APPOINTMENTS OPEN",
    headline: "Book Your Appointment in 60 Seconds",
    subheadline: "Pick a time that suits you and we'll confirm it by text and email.",
    bullets: ["Quick, easy online booking", "Instant confirmation & reminders", "Reschedule any time"],
    buttonText: "Request Appointment", showPhone: true,
  },
  {
    key: "free-quote", tab: "local", name: "Free quote / estimate", description: "Contractors, movers, tradespeople", icon: "calculator", guided: true,
    title: "Free quote", eyebrow: "FREE, NO-OBLIGATION ESTIMATE",
    headline: "Get Your Free Quote Today",
    subheadline: "Tell us about your project and we'll get back to you with a clear, honest price.",
    bullets: ["Fast response — usually within 24 hours", "Licensed, insured & reviewed", "Transparent pricing, no surprises"],
    buttonText: "Get My Free Quote", showPhone: true,
  },
  {
    key: "restaurant-cafe", tab: "local", name: "Restaurant / cafe", description: "Reservations, menus & first-visit deals", icon: "utensils", guided: true,
    title: "Free treat on us", eyebrow: "FIRST-VISIT TREAT",
    headline: "Enjoy a free treat on your first visit",
    subheadline: "Join our list to unlock a welcome offer and reserve your table.",
    bullets: ["A tasty welcome offer", "Priority table reservations", "First to hear about specials & events"],
    buttonText: "Claim my free treat", showPhone: true,
  },
  {
    key: "free-trial", tab: "local", name: "Free trial / class pass", description: "Gyms, studios, tutors & coaches", icon: "dumbbell", guided: true,
    title: "Free trial pass", eyebrow: "TRY IT FREE",
    headline: "Claim your free trial pass",
    subheadline: "Sign up to try your first session completely free.",
    bullets: ["Your first session on us", "No membership required to try", "Friendly, expert guidance"],
    buttonText: "Get my free pass", showPhone: true,
  },
  // ─── Online & creators ───
  {
    key: "free-guide", tab: "online", name: "Free guide / ebook", description: "Give away a PDF guide or ebook", icon: "book", guided: true,
    title: "Free guide", eyebrow: "FREE FOR A LIMITED TIME",
    headline: "Get my free step-by-step guide",
    subheadline: "Download the guide and start getting results faster.",
    bullets: ["Instant access, no waiting", "Simple steps you can follow today", "Save hours of trial and error"],
    buttonText: "Download the guide",
  },
  {
    key: "checklist", tab: "online", name: "Checklist / cheat sheet", description: "Share a quick, handy checklist", icon: "checklist", guided: true,
    title: "Free checklist", eyebrow: "FREE DOWNLOAD",
    headline: "The free checklist that saves you time",
    subheadline: "Grab the exact checklist so nothing slips through the cracks.",
    bullets: ["Everything in one simple list", "Never miss an important step", "Free to download and keep"],
    buttonText: "Send me the checklist",
  },
  {
    key: "webinar", tab: "online", name: "Free webinar / masterclass", description: "Fill seats for a live or recorded training", icon: "video", guided: true,
    title: "Free masterclass", eyebrow: "LIMITED SEATS AVAILABLE",
    headline: "Join the free masterclass",
    subheadline: "Save your seat for the free training and learn how it's done.",
    bullets: ["A live, step-by-step training", "Q&A with the expert", "Replay sent if you can't make it"],
    buttonText: "Save my free seat",
  },
  {
    key: "newsletter", tab: "online", name: "Newsletter / community", description: "Grow your email list or community", icon: "mail", guided: true,
    title: "Newsletter", eyebrow: "FREE FOR A LIMITED TIME",
    headline: "Join the newsletter",
    subheadline: "Get my best tips delivered straight to your inbox every week.",
    bullets: ["One practical tip every week", "No spam, unsubscribe anytime", "Join a growing community"],
    buttonText: "Subscribe free",
  },
  {
    key: "case-study", tab: "online", name: "Case study / results", description: "Show proof with a results breakdown", icon: "trophy", guided: true,
    title: "Free case study", eyebrow: "FREE DOWNLOAD",
    headline: "See the results for yourself",
    subheadline: "Download the free case study and see exactly how it was done.",
    bullets: ["The real numbers, start to finish", "The exact steps we followed", "Lessons you can apply today"],
    buttonText: "Send me the case study",
  },
];

export function starterByKey(key: string | null | undefined): Starter | null {
  return STARTERS.find((s) => s.key === key) ?? null;
}

/** Build the opt-in page tree for a starter (a single hero section with benefits + form). */
export function buildStarterTree(starter: Starter): AnyNode[] {
  const section = createSection(1, "medium");
  section.name = "Hero";
  section.styles = { desktop: { paddingTop: "64px", paddingBottom: "64px", textAlign: "center" } };
  const column = childrenOf(childrenOf(section)[0] as ContainerNode)[0] as ContainerNode;

  const eyebrowStyle: NodeStyle = { fontSize: "0.72rem", fontWeight: "800", letterSpacing: "0.18em", textAlign: "center", color: "var(--accent)" };
  column.children = [
    el("paragraph", { text: starter.eyebrow ?? "" }, eyebrowStyle),
    el("headline", { text: starter.headline ?? starter.title }, { fontSize: "clamp(2rem, 5vw, 3rem)", fontWeight: "800", lineHeight: "1.12" }),
    el("subheadline", { text: starter.subheadline ?? "" }, { fontSize: "1.1rem", maxWidth: "620px", margin: "0 auto" }),
    el("bulletList", { items: starter.bullets ?? [] }, { margin: "12px auto 0", maxWidth: "460px", textAlign: "left" }),
    el(
      "form",
      {
        buttonText: starter.buttonText ?? "Get Instant Access",
        showEmail: true,
        showPhone: starter.showPhone === true,
        consentEnabled: true,
        consentText: "I agree to be contacted about this enquiry by phone, SMS and email. I can reply STOP at any time to opt out.",
        successMessage: "You're all set! Check your inbox.",
        afterSubmit: "message",
        pageId: "",
        url: "",
      },
      { marginTop: "16px" },
    ),
  ];
  return [section];
}
