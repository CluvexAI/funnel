// A small AI Audit for the VSL tests: three "local" findings, a Google profile section with one unknown, one passed and two problem checks, and one rival ahead.

import type { Audit } from "@/lib/ai-audit/store";

const check = (id: string, label: string, status: "pass" | "warn" | "fail" | "unknown", detail: string, fix = "") => ({ id, label, status, detail, fix });

export function fakeAudit(over: Partial<Audit> = {}): Audit {
  const empty = { score: null, checks: [] as ReturnType<typeof check>[] };
  const a = {
    id: "aud_1", createdAt: 1, status: "ready", slug: "sharma-dental", leadId: null,
    business: { name: "Sharma Dental", website: "https://sharma.example", city: "Pune", category: "Dentist", rating: 4.1, reviews: 38 },
    facts: {}, scores: { overall: 41, byCategory: {} }, findings: [], narrative: { summary: "", topOpportunities: [], pitch: "", engine: "builtin" },
    fame: 36, preparedBy: "Growth Co",
    contact: { company: "Growth Co", person: "Asha", whatsapp: "", phone: "" },
    metrics: { search: 30, wordOfMouth: 40, reviewsBuzz: 35, referral: 38 },
    loss: { monthly: 42000, basis: "Based on 38 reviews against 210 for the nearest rival." },
    localFindings: [
      { severity: "critical", title: "Only 38 Google reviews", detail: "Your nearest rival has 210 reviews, so people trust them first." },
      { severity: "warning", title: "Website takes 6 seconds to load", detail: "Most visitors leave a page that is slow on a phone." },
      { severity: "note", title: "No Instagram link on the website", detail: "Visitors cannot find your Instagram." },
    ],
    competitors: [
      { name: "Bright Smiles", category: "Dentist", rating: 4.7, reviews: 210, website: "", thumbnail: "", mapsUrl: "", fame: 72, metrics: { search: 70, wordOfMouth: 70, reviewsBuzz: 75, referral: 70 }, insight: "Bright Smiles has 210 reviews and ranks first on Maps." },
    ],
    deep: {
      trade: "dentist", tradeLabel: "Dentist", measuredAt: 1,
      site: { pagesRead: 5, moreThanRead: false, sitemapUrls: null, speed: null },
      sections: {
        technical: empty, structure: empty, seo: empty, aeo: empty, social: empty,
        gmb: { score: 40, checks: [check("hours", "Opening hours", "unknown", "x"), check("phone", "Phone number", "pass", "ok"), check("photos", "Photos", "fail", "Only 2 photos on your Google profile.", "Add at least 10 real photos."), check("description", "Business description", "warn", "Your description is short.", "Write a full description.")] },
      },
      keywords: [], content: [], pages: [], notes: { technical: "", structure: "", seo: "", aeo: "", gmb: "", social: "" },
    },
    ...over,
  };
  return a as unknown as Audit;
}

export const offerInput = (over: Record<string, unknown> = {}) => ({
  name: "Local Growth Plan", promise: "We run your Google profile and reviews for you.", solves: ["gmb", "reviews"],
  howItWorks: "We update your Google profile every week and ask your happy customers for reviews by WhatsApp.",
  benefits: ["A complete Google profile with fresh photos", "A steady flow of new Google reviews", "A monthly report in plain words"],
  price: "from ₹4,999 a month", bookingUrl: "https://growth.example/book", ...over,
});
