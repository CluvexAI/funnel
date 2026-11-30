// A site plan: the copy and structure of a small business website, as plain data. Templates, "Build with AI" and the blank site all end
// here, and plan-to-doc.ts turns a plan into a builder document. The AI only ever fills TEXT into this closed shape: it never produces
// markup or picks components, and it may only use facts the owner typed (plan D4 / D5).

import { CATEGORIES } from "@/lib/white-label/tools";

export const PAGE_KEYS = ["home", "about", "services", "gallery", "pricing", "faq", "contact"] as const;
export type PageKey = (typeof PAGE_KEYS)[number];
export const PAGE_LABEL: Record<PageKey, string> = { home: "Home", about: "About", services: "Services", gallery: "Gallery", pricing: "Pricing", faq: "FAQ", contact: "Contact" };

/** The sections the home page may lead with, after the hero. A closed list: the AI agent picks and orders them, our code builds them. */
export const HOME_SECTIONS = ["features", "services", "gallery", "testimonials", "faq"] as const;
export type HomeSection = (typeof HOME_SECTIONS)[number];

export const GOALS = ["calls", "bookings", "leads", "sales", "portfolio"] as const;
export type Goal = (typeof GOALS)[number];
export const GOAL_LABEL: Record<Goal, string> = { calls: "Get calls", bookings: "Get bookings", leads: "Collect leads", sales: "Sell products", portfolio: "Show portfolio" };

export const TONES = ["friendly", "professional", "bold", "luxury"] as const;
export type Tone = (typeof TONES)[number];

/** What the owner typed. Everything the site says about the business comes from here. */
export interface SiteBrief {
  businessName: string;
  description: string;
  category: string;
  city: string;
  phone: string;
  whatsapp: string;
  email: string;
  hours: string;
  goal: Goal;
  pages: PageKey[];
  tone: Tone;
  language: string;
  accent: string;
  style: "light" | "dark";
}

export interface Copy {
  tagline: string;
  heroTitle: string;
  heroSubtitle: string;
  about: string;
  features: { title: string; text: string }[];
  services: { name: string; text: string; price: string }[];
  faqs: { q: string; a: string }[];
  ctaTitle: string;
  ctaText: string;
}

export interface SitePlan {
  brief: SiteBrief;
  copy: Copy;
  /** Which sections the home page shows after the hero, in order (the Website Builder AI Employee decides). Absent = the standard order. */
  homeSections?: HomeSection[];
  /** What the services section is called. Absent = "What we do". */
  servicesTitle?: string;
}

export const EMPTY_BRIEF: SiteBrief = {
  businessName: "", description: "", category: "Other", city: "", phone: "", whatsapp: "", email: "", hours: "", goal: "leads",
  pages: ["home", "about", "services", "contact"], tone: "friendly", language: "English", accent: "#6366F1", style: "light",
};

interface CategoryCopy {
  hero: string;
  sub: string;
  features: [string, string][];
  services: [string, string][];
  faqs: [string, string][];
}

// Category defaults: generic, claim-free wording that fits the kind of business. No prices, awards, years or customer numbers.
const BY_CATEGORY: Record<string, CategoryCopy> = {
  "Restaurant & Food": { hero: "Good food, made fresh", sub: "Come hungry. Order ahead or visit us.", features: [["Fresh ingredients", "Made to order with care."], ["Dine in or take away", "Whichever suits your day."], ["Made for sharing", "Great for groups and family."]], services: [["Dine in", "A relaxed place to eat."], ["Takeaway", "Pick up and go."], ["Catering", "Food for your event."]], faqs: [["Can I book a table?", "Yes. Call us or send a message."], ["Do you do takeaway?", "Yes. Ask us for today's menu."], ["Can you cater events?", "Yes. Tell us the date and number of guests."]] },
  "Gym & Fitness": { hero: "Train with purpose", sub: "Programmes that fit your goals and your week.", features: [["Guided training", "Coaching that keeps you safe and moving forward."], ["Programmes for every level", "Start where you are."], ["A supportive space", "Train alongside people who push you."]], services: [["Personal training", "One-to-one coaching."], ["Group classes", "Train together."], ["Membership", "Regular access to the gym."]], faqs: [["Is there a trial session?", "Ask us about trying a session."], ["I'm a beginner. Is that okay?", "Yes. We start at your level."], ["What should I bring?", "Comfortable clothes and a water bottle."]] },
  "Real Estate": { hero: "Find the right place", sub: "Honest advice for buying, selling and renting.", features: [["Local knowledge", "We know the area."], ["Clear paperwork", "No surprises."], ["Straight answers", "Plain advice at every step."]], services: [["Buying", "Help finding the right property."], ["Selling", "Presenting your property well."], ["Renting", "Matching tenants and owners."]], faqs: [["How do I start?", "Tell us what you are looking for."], ["Do you handle paperwork?", "Yes. We guide you through it."], ["Can I see a property?", "Yes. Contact us to arrange a visit."]] },
  "Salon & Beauty": { hero: "Look and feel your best", sub: "Skilled care in a calm space.", features: [["Skilled team", "Care taken with every detail."], ["Relaxed setting", "A space to unwind."], ["Quality products", "Chosen for your skin and hair."]], services: [["Hair", "Cuts, colour and styling."], ["Skin", "Facials and treatments."], ["Occasion looks", "Be ready for the big day."]], faqs: [["Do I need to book?", "Booking ahead is best. Call or message us."], ["How long does a visit take?", "It depends on the service. We will tell you when you book."], ["Do you do bridal looks?", "Yes. Get in touch to plan yours."]] },
  "Clinic & Health": { hero: "Care you can trust", sub: "Clear advice and a caring team.", features: [["Patient first", "We listen before we advise."], ["Clear explanations", "You understand every step."], ["Easy to reach", "Book a visit in a few taps."]], services: [["Consultations", "Talk through your concerns."], ["Check-ups", "Stay on top of your health."], ["Follow-up care", "Support after treatment."]], faqs: [["How do I book?", "Call or send us a message."], ["What should I bring?", "Any past reports and a list of questions."], ["Do you see urgent cases?", "Call us and we will advise."]] },
  "Education & Coaching": { hero: "Learn with confidence", sub: "Clear teaching that gets results.", features: [["Clear teaching", "Step by step, at your pace."], ["Personal attention", "Small groups and real feedback."], ["Practical focus", "Learn what you can use."]], services: [["Classes", "Structured lessons."], ["One-to-one coaching", "Support built around you."], ["Workshops", "Short, focused sessions."]], faqs: [["Who is this for?", "Anyone who wants to learn and make progress."], ["How do I join?", "Send us a message."], ["Is there a trial class?", "Ask us about a first session."]] },
  "Retail & Fashion": { hero: "Find something you love", sub: "Carefully chosen pieces, ready when you are.", features: [["Chosen with care", "Pieces we would wear ourselves."], ["Easy to shop", "Visit us or order by message."], ["Helpful service", "Ask us anything."]], services: [["New arrivals", "See what is new."], ["Best sellers", "Customer favourites."], ["Gifts", "Help choosing the right one."]], faqs: [["How do I order?", "Message us the item you want."], ["Can I visit the store?", "Yes. See our address and hours."], ["Do you offer exchanges?", "Ask us about our policy."]] },
  "Travel & Hospitality": { hero: "Stay, explore, enjoy", sub: "Warm welcomes and well-planned trips.", features: [["Warm welcome", "Feel at home from arrival."], ["Local insight", "Tips from people who know the area."], ["Easy planning", "Tell us what you need."]], services: [["Stays", "Comfortable places to rest."], ["Trips", "Plans that suit your time."], ["Group bookings", "Help for larger parties."]], faqs: [["How do I book?", "Call or send us a message."], ["Can you plan a trip for me?", "Yes. Tell us your dates and wishes."], ["Do you take groups?", "Yes. Contact us for details."]] },
  "Home Services": { hero: "Done right, the first time", sub: "Reliable help for your home.", features: [["Reliable", "We turn up and finish the job."], ["Clear quotes", "You know before we start."], ["Tidy work", "We leave things clean."]], services: [["Repairs", "Fixing what is broken."], ["Installations", "Fitted properly."], ["Maintenance", "Keep things running."]], faqs: [["How do I get a quote?", "Tell us what you need."], ["Can you come urgently?", "Call us and we will do our best."], ["Which areas do you cover?", "Ask us about your location."]] },
  Automobile: { hero: "Keep your vehicle running well", sub: "Honest service and clear advice.", features: [["Honest advice", "We tell you what needs doing."], ["Skilled work", "Done carefully."], ["Clear updates", "We keep you informed."]], services: [["Servicing", "Regular care."], ["Repairs", "Diagnosis and fixes."], ["Inspection", "Know the condition."]], faqs: [["How do I book a service?", "Call or message us."], ["Can I get an estimate?", "Yes. Tell us the vehicle and the issue."], ["How long will it take?", "We will tell you after we look."]] },
  "Professional Services": { hero: "Clear advice, dependable work", sub: "Professional help, explained simply.", features: [["Clear advice", "Plain language, no jargon."], ["Dependable", "We do what we say."], ["Responsive", "Questions answered promptly."]], services: [["Consultation", "Talk through your situation."], ["Ongoing support", "A steady point of contact."], ["Projects", "Focused work with a clear scope."]], faqs: [["How do we start?", "Send us a message."], ["How do you charge?", "We agree the scope and cost first."], ["Can we talk first?", "Yes. Book a short call."]] },
  Other: { hero: "Welcome", sub: "Here is what we do and how to reach us.", features: [["Clear and simple", "We keep things easy."], ["Personal service", "You deal with real people."], ["Easy to reach", "Call or message anytime."]], services: [["What we offer", "Tell visitors what you do."], ["How it works", "Explain your steps."], ["Get started", "Make the first step easy."]], faqs: [["How do I get in touch?", "Use the contact details on this site."], ["Where are you based?", "See the Contact page."], ["What are your hours?", "See the Contact page."]] },
};
export const categoryCopyFor = (c: string): CategoryCopy => BY_CATEGORY[c] ?? BY_CATEGORY.Other;
export const KNOWN_CATEGORIES: readonly string[] = CATEGORIES;

const clip = (s: string, n: number) => s.trim().slice(0, n);

/** The default plan for a brief: category wording plus only the facts the owner supplied. No AI. */
export function categoryPlan(brief: SiteBrief): SitePlan {
  const c = categoryCopyFor(brief.category);
  const name = clip(brief.businessName, 60) || "Your business";
  const place = brief.city ? ` in ${clip(brief.city, 40)}` : "";
  const about = clip(brief.description, 600) || `${name} is a ${brief.category.toLowerCase()} business${place}. Add a few sentences here about who you are and what makes you different.`;
  return {
    brief,
    copy: {
      tagline: clip(c.sub, 120),
      heroTitle: c.hero,
      heroSubtitle: `${name}${place}. ${c.sub}`,
      about,
      features: c.features.map(([title, text]) => ({ title, text })),
      services: c.services.map(([n, t]) => ({ name: n, text: t, price: "" })),
      faqs: c.faqs.map(([q, a]) => ({ q, a })),
      ctaTitle: brief.goal === "calls" ? "Ready to talk?" : brief.goal === "bookings" ? "Ready to book?" : brief.goal === "sales" ? "Ready to order?" : brief.goal === "portfolio" ? "Like what you see?" : "Let's get started",
      ctaText: "Get in touch today.",
    },
  };
}
