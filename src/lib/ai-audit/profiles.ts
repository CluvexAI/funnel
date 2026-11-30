// What matters for each kind of business. One table that the audit reads, so a restaurant is judged on its menu and table
// booking and a dentist on appointments and doctor credentials, instead of one generic checklist for everyone.
// `guidance` already feeds the AI writer (agent.ts). The other fields are what the deeper checks (site structure, AI-search
// readiness, Google Business Profile audit, trade-specific keywords) read in the next phases.

export type TradeId = "food" | "health" | "fitness" | "beauty" | "realty" | "education" | "generic";

export interface TradeProfile {
  id: TradeId;
  label: string;
  /** Plain-language brief for the AI writer: what makes a customer pick this kind of business. */
  guidance: string;
  /** Pages a customer of this trade expects to find on the website. */
  expectedPages: string[];
  /** schema.org types that describe this trade, most specific first. */
  schemaTypes: string[];
  /** Extra customer searches for this trade, `{city}` filled in. */
  keywordTemplates: string[];
}

const GENERIC: TradeProfile = {
  id: "generic", label: "Local business",
  guidance: "Customers choose the business they can find, trust and contact fastest. Weigh: a clear page with services and contact, reviews, search visibility and an easy way to enquire.",
  expectedPages: ["services", "about", "contact"],
  schemaTypes: ["LocalBusiness"],
  keywordTemplates: ["{kind} near me"],
};

/** First match wins; the order matches how the audit has always read categories. */
const PROFILES: { match: RegExp; profile: TradeProfile }[] = [
  { match: /restaurant|cafe|bakery|food|hotel|dhaba|sweet/i, profile: {
    id: "food", label: "Restaurant, cafe or food business",
    guidance: "Diners choose from photos, the menu, ratings and how easy it is to order or book a table. Weigh: menu and photos online, online ordering or WhatsApp ordering, table booking, Zomato/Swiggy presence, festival and combo offers.",
    expectedPages: ["menu", "reservations", "gallery", "contact", "offers"],
    schemaTypes: ["Restaurant", "CafeOrCoffeeShop", "Bakery", "FoodEstablishment"],
    keywordTemplates: ["family restaurant in {city}", "restaurants near me", "table booking {city}"],
  } },
  { match: /\bdent|clinic|doctor|hospital|physio|diagnostic|pharma/i, profile: {
    id: "health", label: "Clinic, doctor or health business",
    guidance: "Patients choose on trust and convenience. Weigh: doctor credentials and photos, appointment booking by WhatsApp or online, patient reviews and replies, treatment pages, emergency contact, location and timings.",
    expectedPages: ["treatments", "doctors", "appointment", "contact", "reviews"],
    schemaTypes: ["Dentist", "Physician", "MedicalClinic", "MedicalBusiness"],
    keywordTemplates: ["{kind} appointment {city}", "emergency {kind} {city}", "doctor near me"],
  } },
  { match: /\bgym|fitness|\byoga|\bsports?\b/i, profile: {
    id: "fitness", label: "Gym, fitness or yoga",
    guidance: "Members choose on results, trainers and a low-risk start. Weigh: trial or free-pass offers, transformation stories, trainer profiles, class timings, photos of the space, membership enquiry by WhatsApp.",
    expectedPages: ["membership", "trainers", "timetable", "gallery", "contact"],
    schemaTypes: ["HealthClub", "ExerciseGym", "SportsActivityLocation"],
    keywordTemplates: ["gym membership {city}", "personal trainer {city}", "gym near me"],
  } },
  { match: /salon|beauty|\bspa\b|parlou?r|makeup/i, profile: {
    id: "beauty", label: "Salon, spa or beauty",
    guidance: "Clients choose on look and ease of booking. Weigh: before-and-after photos, service price list, online or WhatsApp booking, offers for repeat visits, reviews with photos.",
    expectedPages: ["services", "price list", "gallery", "booking", "contact"],
    schemaTypes: ["BeautySalon", "HealthAndBeautyBusiness", "DaySpa"],
    keywordTemplates: ["bridal makeup {city}", "salon appointment {city}", "beauty parlour near me"],
  } },
  { match: /real estate|property|builder|realtor/i, profile: {
    id: "realty", label: "Real estate or builder",
    guidance: "Buyers choose on listings and trust. Weigh: property listings with photos, project pages, enquiry capture, verified reviews, local search presence for each locality.",
    expectedPages: ["projects", "listings", "about", "contact", "enquiry"],
    schemaTypes: ["RealEstateAgent", "LocalBusiness"],
    keywordTemplates: ["flats for sale in {city}", "property in {city}", "new projects {city}"],
  } },
  { match: /coaching|school|\bclass(es)?\b|tuition|academy|institute|college/i, profile: {
    id: "education", label: "Coaching, school or classes",
    guidance: "Parents and students choose on results and proof. Weigh: results and toppers, course and fee pages, demo class booking, faculty profiles, parent reviews, enquiry by WhatsApp.",
    expectedPages: ["courses", "fees", "results", "faculty", "contact"],
    schemaTypes: ["EducationalOrganization", "School", "LocalBusiness"],
    keywordTemplates: ["{kind} fees {city}", "best {kind} in {city} reviews", "demo class {city}"],
  } },
];

/** The profile for a business category as Google Maps spells it ("Dental clinic", "Family restaurant"). Unknown or empty → generic. */
export function profileFor(category: string | undefined | null): TradeProfile {
  const c = (category ?? "").toLowerCase();
  return PROFILES.find((p) => p.match.test(c))?.profile ?? GENERIC;
}
