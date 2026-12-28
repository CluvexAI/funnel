// A starter set of services for My Services: one for each kind of problem an audit can find (ISSUE_TAGS), including the gaps in the Google profile.
// The reseller adds them with one click and then edits the wording, the price and the booking page to match what they really sell.
// The wording states what is delivered and promises no result, no figure and no price, so the video can repeat it word for word.

import { ISSUE_TAGS } from "./issues";
import { MAX_OFFERS, listOffers, saveOffer } from "./offers";

export interface Starter { name: string; promise: string; howItWorks: string; solves: string[]; benefits: string[] }

export const STARTER_SERVICES: readonly Starter[] = [
  {
    name: "Google Business Profile Setup and Care",
    promise: "We complete and look after your Google Business Profile so people find the right details.",
    solves: ["gmb"],
    howItWorks: "We fill in every part of your Google profile that is missing: address, phone, opening hours, website link, categories, services and description. We add good photos and post updates, and we keep it correct when anything changes.",
    benefits: ["A complete Google profile with correct address, phone, hours and website link", "The right categories, services and description on your profile", "Fresh photos and regular posts on your profile", "Your profile checked and kept up to date every month"],
  },
  {
    name: "Review Growth",
    promise: "We help you collect more genuine reviews and answer every one.",
    solves: ["reviews"],
    howItWorks: "We give you a simple way to ask happy customers for a Google review, by WhatsApp or a printed QR code. We write a reply to every review, kind or critical, in your voice.",
    benefits: ["A review link and QR code ready to share with customers", "A friendly WhatsApp message to ask for reviews", "Every new review answered", "A monthly summary of what customers say"],
  },
  {
    name: "Website Build and Speed Fix",
    promise: "A clear, fast website that works well on a phone.",
    solves: ["website", "technical", "structure"],
    howItWorks: "We build or repair your website so it loads quickly, reads well on a phone and has clear pages for your services, about you and contact. We fix the technical errors the audit found and set the pages up so Google can read them.",
    benefits: ["A mobile-friendly website with clear service and contact pages", "Faster loading pages", "The technical errors from your audit fixed", "A phone button and an enquiry form on every page"],
  },
  {
    name: "Local SEO",
    promise: "We help people nearby find you when they search on Google.",
    solves: ["seo", "competitors"],
    howItWorks: "We find the words your customers search for and write them into your website and Google profile. We build local listings and links, and check every month how you appear against the businesses near you.",
    benefits: ["A list of the searches your customers use", "Your website and profile written for those searches", "Your business listed correctly on local directories", "A monthly report of where you appear compared with nearby rivals"],
  },
  {
    name: "AI-Search Readiness",
    promise: "We make your business easy for ChatGPT, Google AI and other assistants to read and recommend.",
    solves: ["aeo"],
    howItWorks: "We add clear answers to the questions customers ask, structured business details and the files AI assistants look for, and we check how your business is described when an assistant is asked about it.",
    benefits: ["Clear answers to your customers' common questions on your website", "Structured business details added to your pages", "A check of how AI assistants describe your business"],
  },
  {
    name: "Social Media Management",
    promise: "We keep your social pages active and consistent.",
    solves: ["social"],
    howItWorks: "We set up or tidy your Facebook and Instagram pages, plan posts and short videos around your business, publish them on a schedule and reply to messages and comments.",
    benefits: ["Complete, consistent Facebook and Instagram pages", "A schedule of posts and short videos made for your business", "Replies to comments and messages"],
  },
  {
    name: "Enquiry and WhatsApp Lead Capture",
    promise: "We make it easy for visitors to contact you, and make sure no enquiry is missed.",
    solves: ["conversion"],
    howItWorks: "We add a WhatsApp button, a call button and a short enquiry form to your website and Google profile, and set up an instant reply so every enquiry gets an answer and lands in one place.",
    benefits: ["A WhatsApp button, call button and enquiry form on your website", "An instant reply to every enquiry", "Every enquiry saved in one place for follow-up"],
  },
];

/** Adds the starter services that are not in the catalogue yet (matched by name). Returns what was added. `bookingUrl` and `price` go on every one added. */
export function addStarterServices(opts: { bookingUrl?: unknown; price?: unknown } = {}): { added: string[]; skipped: string[]; error?: string } {
  const have = new Set(listOffers().map((o) => o.name.trim().toLowerCase()));
  const added: string[] = [], skipped: string[] = [];
  let room = MAX_OFFERS - have.size;
  for (const s of STARTER_SERVICES) {
    if (have.has(s.name.toLowerCase())) { skipped.push(s.name); continue; }
    if (room <= 0) return { added, skipped, error: `You can keep up to ${MAX_OFFERS} services. Delete one first.` };
    const r = saveOffer({ ...s, benefits: s.benefits, bookingUrl: opts.bookingUrl, price: opts.price });
    if (!r.ok) return { added, skipped, error: r.error };
    added.push(s.name);
    room--;
  }
  return { added, skipped };
}

/** The kinds of problem that no service in the catalogue covers yet. */
export function uncoveredTags(): { key: string; label: string }[] {
  const covered = new Set(listOffers().flatMap((o) => o.solves));
  return ISSUE_TAGS.filter((t) => !covered.has(t.key)).map((t) => ({ key: t.key, label: t.label }));
}
