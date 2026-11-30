// Ad offer / ad copy helpers with no server dependencies, so the Instant Ad Builder (browser) can use them too.
// The AI-backed generators live in ad-offers.ts. Everything here is the "no AI needed" baseline, so even without any
// provider key the ads read like a person wrote them for that kind of business — and never claim prices, awards or
// guarantees (those are the owner's to add).

export const OFFER_COUNT = 5;
export const MAX_OFFER_LEN = 70;
export const COPY_COUNT = 3;
const MAX_COPY_LEN = 900;

// ─── What kind of business is this? ──────────────────────────────────────────

export interface NicheProfile {
  key: string;
  /** Icon for placeholders. */
  emoji: string;
  /** Two-colour palette for the designed ad creative. */
  palette: [string, string];
  /** Photo direction for the image model (category level only — the research narrows it down). */
  visual: string;
  /** Hooks for the three copy angles. `{{Target Area Name}}` and `{biz}` are filled in later. */
  hooks: [string, string, string];
  benefits: [string, string, string];
  ctas: [string, string, string];
  /** Five headline offers, no numbers or prices. */
  offers: [string, string, string, string, string];
}

const PROFILES: { keywords: string[]; profile: NicheProfile }[] = [
  {
    keywords: ["salon", "spa", "barber", "beauty", "nail", "tattoo", "massage", "brow", "lash", "makeup", "tanning", "cosmetic", "sculpt", "parlor", "parlour"],
    profile: {
      key: "beauty", emoji: "💅", palette: ["#F472B6", "#9D174D"],
      visual: "a bright, welcoming beauty salon with a smiling stylist and a happy client, soft flattering light",
      hooks: ["Ready for a fresh new look in {{Target Area Name}}? ✨", "You deserve a little time for yourself! 🌸", "Walk in feeling good, walk out glowing! 🌟"],
      benefits: ["Relaxing, welcoming atmosphere", "Careful, personal attention", "Easy booking — just send us a message"],
      ctas: ["Book your visit with", "Treat yourself at", "Come say hello to"],
      offers: ["Treat Yourself Today! 💅", "Book Your Glow-Up! ✨", "Look Great, Feel Great! 💆", "New Here? Come Say Hello! 🎉", "Relax — You've Earned It! 🌿"],
    },
  },
  {
    keywords: ["gym", "fitness", "yoga", "martial", "physical therap", "sports", "weight loss", "zumba", "meditation", "pilates"],
    profile: {
      key: "fitness", emoji: "💪", palette: ["#FB923C", "#B91C1C"],
      visual: "people exercising happily in a bright, modern studio, energetic natural light",
      hooks: ["Ready to feel stronger in {{Target Area Name}}? 💪", "Your fitness journey starts with one step! 🏃", "Make this the week you finally start! 🔥"],
      benefits: ["Friendly, motivating environment", "Support at every fitness level", "Simple to get started"],
      ctas: ["Get started with", "Join us at", "Visit"],
      offers: ["Start Your Fitness Journey! 💪", "Feel Stronger Every Week! 🔥", "New Here? Try Us Out! 🎉", "Move More, Feel Better! 🧘", "Your Best Shape Starts Today! 🏃"],
    },
  },
  {
    keywords: ["pizz", "restaurant", "cafe", "bakery", "sweet", "kitchen", "food", "catering", "dining", "chinese", "indian"],
    profile: {
      key: "food", emoji: "🍽️", palette: ["#FBBF24", "#B45309"],
      visual: "a table of freshly prepared, appetising food in warm light, shallow depth of field",
      hooks: ["Hungry in {{Target Area Name}}? 😋", "Good food, good mood! 🎉", "Your next favourite meal is waiting! 🍴"],
      benefits: ["Freshly prepared", "Perfect for family and friends", "Dine in or order ahead"],
      ctas: ["Order from", "Treat yourself at", "Visit"],
      offers: ["Taste What You've Been Missing! 😋", "Fresh, Hot and Ready! 🍴", "Bring the Whole Family! 👨‍👩‍👧", "Your New Favourite Spot! ⭐", "Order Now, Enjoy Tonight! 🎉"],
    },
  },
  {
    keywords: ["auto", "car ", "cars", "vehicle", "yacht", "boat", "boating", "tyre", "tire"],
    profile: {
      key: "auto", emoji: "🚗", palette: ["#64748B", "#1D4ED8"],
      visual: "a clean, well-kept car in a bright professional workshop",
      hooks: ["Need a hand with your vehicle in {{Target Area Name}}? 🔧", "Keep your ride looking and running its best! 🚘", "Drive away happy! 🚗"],
      benefits: ["Careful, professional work", "Straightforward communication", "Easy to book"],
      ctas: ["Book with", "Call", "Visit"],
      offers: ["Give Your Ride Some Love! 🚗", "Drive Away Happy! 🚘", "Book Your Service Today! 🔧", "Look After Your Vehicle! ✨", "Get Back on the Road! 🛣️"],
    },
  },
  {
    keywords: ["plumb", "hvac", "clean", "roof", "floor", "electric", "pest", "fenc", "landscap", "remodel", "closet", "window", "gutter", "home", "concrete", "pergal", "repair", "builder", "security", "mattress", "laundry", "mover"],
    profile: {
      key: "home", emoji: "🏠", palette: ["#14B8A6", "#0F766E"],
      visual: "a friendly professional at work in a bright, tidy home",
      hooks: ["Need a reliable hand at home in {{Target Area Name}}? 🏠", "Make your home feel brand new! ✨", "Home jobs done right! 🛠️"],
      benefits: ["Professional, tidy work", "Clear communication from start to finish", "Simple to get a quote"],
      ctas: ["Get a quote from", "Call", "Book"],
      offers: ["Get Your Home Sorted! 🏠", "Ask for a Quote Today! 📞", "Fresh, Clean, Done Right! ✨", "Your Home, Our Care! 🛠️", "Skip the Stress Today! 🌿"],
    },
  },
  {
    keywords: ["real estate", "property", "mortgage", "appraiser", "realtor"],
    profile: {
      key: "realestate", emoji: "🏡", palette: ["#3B82F6", "#1E3A8A"],
      visual: "a welcoming modern home exterior in golden evening light",
      hooks: ["Thinking about your next move in {{Target Area Name}}? 🏡", "Find the place that feels like home! 🔑", "Make a confident move! 📍"],
      benefits: ["Local knowledge", "Honest, clear guidance", "Easy first conversation"],
      ctas: ["Talk to", "Get in touch with", "Message"],
      offers: ["Find Your Next Home! 🏡", "Let's Talk Property! 🔑", "Move With Confidence! 📍", "Start Your Property Search! ✨", "Your Move Starts Here! 🏠"],
    },
  },
  {
    keywords: ["medical", "clinic", "doctor", "dental", "dentist", "health", "hospice", "neuropathy", "vision", "podiatr", "mental", "therapy", "counsel", "regenerative", "audiology", "imaging", "primary care", "trt", "softwave", "optometr"],
    profile: {
      key: "medical", emoji: "🩺", palette: ["#06B6D4", "#0E7490"],
      visual: "a calm, clean clinic with a caring professional and a relaxed patient",
      hooks: ["Looking for caring support in {{Target Area Name}}? 💙", "Your health matters — take the first step! 🌿", "Feel better, live better! ✨"],
      benefits: ["Caring, professional team", "Clear explanations", "Easy to book"],
      ctas: ["Book with", "Contact", "Visit"],
      offers: ["Take the First Step Today! 💙", "Caring Support Near You! 🌿", "Book Your Visit! 🩺", "Feel Better, Live Better! ✨", "Your Health, Our Care! 💚"],
    },
  },
  {
    keywords: ["lawyer", "account", "tax", "insurance", "financ", "lending", "invest", "retire", "coach", "speaker", "author", "consult", "photograph", "shipping", "logistics", "attorney"],
    profile: {
      key: "professional", emoji: "💼", palette: ["#6366F1", "#312E81"],
      visual: "a confident professional meeting a client in a bright, modern office",
      hooks: ["Need trusted advice in {{Target Area Name}}? 💼", "Make your next step a confident one! 📈", "Get clear answers, fast! 💬"],
      benefits: ["Clear, honest guidance", "Responsive and professional", "Easy to get started"],
      ctas: ["Talk to", "Get in touch with", "Book a call with"],
      offers: ["Let's Talk About Your Goals! 💼", "Get Clear Answers Today! 💬", "Plan Your Next Step! 📈", "Start With a Conversation! ☎️", "Advice You Can Trust! ✅"],
    },
  },
  {
    keywords: ["marketing", "agency", "seo", "software", "saas", "digital", "web", "advertis", "power dialer", "development", "ai ", "artificial"],
    profile: {
      key: "agency", emoji: "🚀", palette: ["#818CF8", "#4C1D95"],
      visual: "a bright, modern workspace where a small team reviews growth charts on a screen",
      hooks: ["Want more customers finding you online in {{Target Area Name}}? 🔍", "Ready to grow your business online? 📈", "Stand out where your customers are looking! 🚀"],
      benefits: ["A plan built around your goals", "Clear reporting you can follow", "Friendly, responsive team"],
      ctas: ["Talk to", "Start with", "Message"],
      offers: ["Grow Your Business Online! 📈", "Get Found by More Customers! 🔍", "Let's Build Your Growth Plan! 🚀", "Turn Clicks Into Customers! ✨", "Your Next Customers Are Online! 💡"],
    },
  },
  {
    keywords: ["wedding", "event", "entertain", "fishing", "tour", "leisure", "party", "limo", "sightseeing"],
    profile: {
      key: "events", emoji: "🎉", palette: ["#A855F7", "#BE185D"],
      visual: "a joyful celebration with happy people, warm festive light",
      hooks: ["Planning something special in {{Target Area Name}}? 🎉", "Make every moment memorable! ✨", "Leave the details to us! 💫"],
      benefits: ["Care for every detail", "Friendly, flexible planning", "Easy to get in touch"],
      ctas: ["Plan with", "Talk to", "Message"],
      offers: ["Make It Unforgettable! 🎉", "Plan Your Special Day! 💍", "Memories Made Easy! ✨", "Let's Plan Something Great! 💫", "Celebrate in Style! 🥂"],
    },
  },
  {
    keywords: ["tuition", "school", "class", "music", "course", "child care", "learning", "lesson", "academy"],
    profile: {
      key: "education", emoji: "📚", palette: ["#3B82F6", "#F59E0B"],
      visual: "a bright classroom with a friendly teacher and engaged students",
      hooks: ["Ready to learn something new in {{Target Area Name}}? 📚", "Every great skill starts with a first lesson! 🎵", "Learning that fits your life! ✨"],
      benefits: ["Friendly, patient teaching", "Support at every level", "Simple to get started"],
      ctas: ["Join", "Enrol with", "Message"],
      offers: ["Start Learning Today! 📚", "Your First Lesson Awaits! 🎵", "Learn at Your Pace! ✨", "Grow Your Skills! 🌱", "Join Our Next Class! 🎓"],
    },
  },
];

/** Pick the profile that fits a niche label; a neutral one when nothing matches. */
export function nicheProfile(niche: string): NicheProfile {
  const n = ` ${niche.toLowerCase()} `;
  // A wedding business is an events business even when another word matches first (Wedding Photography is not a law firm).
  const wedding = /\bwedding/.test(n) ? PROFILES.find((p) => p.profile.key === "events") : undefined;
  const hit = wedding ?? PROFILES.find((p) => p.keywords.some((k) => n.includes(k)));
  if (hit) return hit.profile;
  const label = niche.trim() || "business";
  return {
    key: "general", emoji: "✨", palette: ["#6366F1", "#0EA5E9"],
    visual: `a friendly ${label} business in a bright, welcoming setting`,
    hooks: [`Looking for a great ${label.toLowerCase()} in {{Target Area Name}}? ✨`, "Something good is happening at {biz}! 🌟", "Discover what {biz} can do for you! 💫"],
    benefits: ["Friendly, professional service", "Clear and easy to deal with", "Simple to get started"],
    ctas: ["Get in touch with", "Visit", "Message"],
    offers: [`Book Your ${label} Spot Today! ✨`, "New Here? Come Say Hello! 🎉", "See What We Can Do for You! 🌟", "Get Started in Minutes! 🚀", "Why Locals Choose Us! ⭐"],
  };
}

// ─── Offers ──────────────────────────────────────────────────────────────────

export interface OfferInput {
  niche: string;
  businessName: string;
  /** The (editable) instruction shown in the builder's prompt box. */
  prompt: string;
  discount: boolean;
}

/** Offers that need no AI: fitted to the kind of business, never a price or percentage. */
export function builtinOffers({ niche, discount }: Pick<OfferInput, "niche" | "discount">): string[] {
  const list: string[] = [...nicheProfile(niche).offers];
  if (discount) list[1] = "Special Welcome Offer — Limited Time! 🎁";
  return list;
}

/** Clean model output: trim, strip list markers/quotes, drop empties and dupes, cap length and count. */
export function cleanOffers(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== "string") continue;
    const text = item.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, "").replace(/^["'“”]+|["'“”]+$/g, "").replace(/\s+/g, " ").trim();
    if (!text || text.length > MAX_OFFER_LEN || out.some((o) => o.toLowerCase() === text.toLowerCase())) continue;
    out.push(text);
    if (out.length === OFFER_COUNT) break;
  }
  return out;
}

// ─── Ad copy ─────────────────────────────────────────────────────────────────

export interface CopyInput {
  niche: string;
  businessName: string;
  offer: string;
  discount: boolean;
  /** From the Inserts tab: when given, the call to action points at it. */
  phone?: string;
}

/**
 * Ad copy that needs no AI: three angles (benefit, invitation, reasons) in the shape that works on Facebook —
 * hook, the offer, a few ✅ lines, a call to action. Keeps the {{Target Area Name}} / {{Business Name}} variables
 * the ad platform fills, and speaks to the business's customers (never "attention <niche> customers").
 */
export function builtinCopies({ niche, businessName, offer, discount, phone }: CopyInput): string[] {
  const p = nicheProfile(niche);
  const who = businessName.trim() || "{{Business Name}}";
  const hook = (i: 0 | 1 | 2) => p.hooks[i].replace(/\{biz\}/g, who);
  const bullets = (...i: number[]) => i.map((n) => `✅ ${p.benefits[n]}`).join("\n");
  const reach = phone?.trim() ? `Call ${phone.trim()} today` : "Message us today";
  const close = discount ? "Limited-time welcome offer — don't miss it!" : `${reach} and get started!`;
  return [
    `${hook(0)}\n\n${offer}\n\n${bullets(0, 1, 2)}\n\n👉 ${p.ctas[0]} ${who}. ${close}`,
    `${hook(1)}\n\n${who} is here for {{Target Area Name}}.\n${offer}\n\n${bullets(0, 2)}\n\n${close} ${p.ctas[1]} ${who} ${p.emoji}`,
    `${hook(2)}\n\n${offer}\n\nWhy ${who}? ${p.benefits[1]}. ${p.benefits[0]}.\n\n👉 ${p.ctas[2]} ${who} today. ${discount ? "Limited time only!" : "We'd love to hear from you!"}`,
  ];
}

/** Clean model output into at most COPY_COUNT non-empty, length-capped, de-duplicated copies. */
export function cleanCopies(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== "string") continue;
    const text = item.replace(/\r\n/g, "\n").replace(/[ \t]+\n/g, "\n").trim();
    if (!text || text.length > MAX_COPY_LEN || out.some((o) => o.toLowerCase() === text.toLowerCase())) continue;
    out.push(text);
    if (out.length === COPY_COUNT) break;
  }
  return out;
}
