// Client Portals — Snapshot Templates (Select Snapshot Template gallery).
//
// The 123 business templates from the reference template sheet (Template.png),
// in gallery order. Each seed carries the gallery chip (business category) and
// the app icon; the snapshot config (shop theme, pages, WhatsApp flow, sample
// catalog) is generated from the seed's "vibe" preset. Gallery thumbnails are
// the cropped template artwork in /public/snapshot-thumbs (tpl-001…tpl-123 +
// blank.png for the Blank Snapshot card).
//
// Chip wording follows the reference sheet with its four obvious glitches
// normalized: "Financial"→"Finance", "Restaurant And Bar"→"Restaurant & Bar",
// the three "Business(,) Coaching(,) & Consulting" spellings→ one, and Donut
// Shop re-chipped from "Real Estate" to "Restaurant & Bar".

import type { SnapshotCatalogItem, SnapshotConfig, SnapshotRecord } from "./types";

// ─── Vibe presets — shared config shapes per vertical family ─────────────────

interface VibePreset {
  theme: { primary: string; background: string; accent: string; style: string };
  hero: string;
  sections: string[];
  pages: string[];
  home: string[];
  greeting: string;
  templates: { name: string; body: string }[];
  catalog: { name: string; items: SnapshotCatalogItem[] }[];
}

function item(name: string, description: string, price: number, tags: string[] = []): SnapshotCatalogItem {
  return { name, description, price, tags };
}

export const VIBE_PRESETS: Record<string, VibePreset> = {
  restaurant: {
    theme: { primary: "#F97316", background: "#140C08", accent: "#FDBA74", style: "menu" },
    hero: "food",
    sections: ["hero", "categories", "popular", "hours"],
    pages: ["home", "menu", "about", "contact"],
    home: ["menu", "cart", "orders", "call"],
    greeting: "Hi! 🍽 Welcome to {{business_name}}. Type *menu* to see today's specials.",
    templates: [
      { name: "order_confirmation", body: "Your order #{{order_id}} at {{business_name}} is confirmed! Total {{total}}." },
      { name: "order_ready", body: "Good news — your order #{{order_id}} is ready for {{fulfillment}}." },
    ],
    catalog: [
      {
        name: "Starters",
        items: [
          item("Paneer Tikka", "Char-grilled cottage cheese with mint chutney.", 220, ["veg"]),
          item("Chicken 61", "Spicy boneless chicken tossed in chilli-garlic sauce.", 260, ["non-veg"]),
        ],
      },
      {
        name: "Main Course",
        items: [
          item("Butter Naan", "Tandoor-baked flatbread brushed with butter.", 45, ["veg"]),
          item("Dal Makhani", "Slow-cooked black lentils in a creamy tomato gravy.", 240, ["veg"]),
          item("Butter Chicken", "Classic tomato-butter gravy with tandoori chicken.", 320, ["non-veg"]),
        ],
      },
      { name: "Desserts", items: [item("Gulab Jamun", "Warm milk dumplings in rose syrup.", 120, ["veg"])] },
    ],
  },
  cafe: {
    theme: { primary: "#D97706", background: "#1A1207", accent: "#FBBF24", style: "menu" },
    hero: "food",
    sections: ["hero", "categories", "popular", "hours"],
    pages: ["home", "menu", "about", "contact"],
    home: ["menu", "cart", "orders", "call"],
    greeting: "Hi! ☕ Welcome to {{business_name}}. Type *menu* to see what's brewing.",
    templates: [
      { name: "order_confirmation", body: "Your order #{{order_id}} at {{business_name}} is confirmed! Total {{total}}." },
      { name: "order_ready", body: "Good news — your order #{{order_id}} is ready for {{fulfillment}}." },
    ],
    catalog: [
      {
        name: "Coffee & Drinks",
        items: [
          item("Espresso", "Rich double shot of single-origin beans.", 150, ["veg"]),
          item("Cappuccino", "Espresso with steamed milk and velvety foam.", 180, ["veg"]),
          item("Cold Brew", "Slow-steeped for 18 hours, served over ice.", 200, ["veg"]),
        ],
      },
      {
        name: "Bakes",
        items: [
          item("Butter Croissant", "Flaky, buttery and baked fresh each morning.", 120, ["veg"]),
          item("Chocolate Cake Slice", "Dark chocolate ganche layer cake.", 180, ["veg"]),
          item("Blueberry Muffin", "Loaded with wild blueberries.", 140, ["veg"]),
        ],
      },
    ],
  },
  retail: {
    theme: { primary: "#6366F1", background: "#0B0B14", accent: "#A5B4FC", style: "grid" },
    hero: "banner",
    sections: ["hero", "categories", "new-arrivals"],
    pages: ["home", "catalog", "about", "contact"],
    home: ["catalog", "cart", "orders"],
    greeting: "Welcome to {{business_name}}! Type *catalog* to browse.",
    templates: [{ name: "order_confirmation", body: "Order #{{order_id}} confirmed at {{business_name}}. Total {{total}}." }],
    catalog: [
      {
        name: "Featured",
        items: [
          item("Everyday Tote", "Sturdy canvas tote for daily use.", 799, ["new"]),
          item("Steel Bottle 1L", "Insulated stainless steel bottle.", 1099, ["new"]),
        ],
      },
      {
        name: "New Arrivals",
        items: [
          item("Cotton Tee", "Soft combed-cotton everyday tee.", 599, ["new"]),
          item("Denim Jacket", "Classic wash denim jacket.", 1999, ["new"]),
        ],
      },
    ],
  },
  beauty: {
    theme: { primary: "#EC4899", background: "#12060E", accent: "#F9A8D4", style: "services" },
    hero: "split",
    sections: ["hero", "services", "reviews"],
    pages: ["home", "services", "about", "contact"],
    home: ["services", "bookings", "call"],
    greeting: "Hello from {{business_name}}! Type *services* to see our menu.",
    templates: [{ name: "appointment_confirmation", body: "Your appointment at {{business_name}} is confirmed." }],
    catalog: [
      {
        name: "Services",
        items: [
          item("Haircut & Styling", "Consultation, cut and finish with our stylists.", 400, ["popular"]),
          item("Manicure & Pedicure", "Complete hand and foot care ritual.", 800),
          item("Facial", "Deep-cleanse facial for glowing skin.", 1200, ["popular"]),
        ],
      },
      { name: "Packages", items: [item("Monthly Glow Package", "Three curated visits every month.", 3000, ["value"])] },
    ],
  },
  grooming: {
    theme: { primary: "#8B5CF6", background: "#0E0A16", accent: "#C4B5FD", style: "services" },
    hero: "split",
    sections: ["hero", "services", "reviews"],
    pages: ["home", "services", "about", "contact"],
    home: ["services", "bookings", "call"],
    greeting: "Hi! 🐾 {{business_name}} here. Type *services* to see grooming slots.",
    templates: [{ name: "appointment_confirmation", body: "Your appointment at {{business_name}} is confirmed." }],
    catalog: [
      {
        name: "Services",
        items: [
          item("Full Groom", "Bath, haircut, nails and ears.", 800, ["popular"]),
          item("Bath & Brush", "Shampoo, blow-dry and brush-out.", 500),
          item("Nail Trim", "Quick and gentle nail trim.", 200),
        ],
      },
    ],
  },
  health: {
    theme: { primary: "#0EA5E9", background: "#061018", accent: "#7DD3FC", style: "services" },
    hero: "split",
    sections: ["hero", "services", "reviews"],
    pages: ["home", "services", "about", "contact"],
    home: ["services", "bookings", "call"],
    greeting: "Hello from {{business_name}}. Type *services* to book a consultation.",
    templates: [{ name: "appointment_confirmation", body: "Your appointment at {{business_name}} is confirmed." }],
    catalog: [
      {
        name: "Consultations",
        items: [
          item("First Consultation", "Complete initial assessment with our doctor.", 500, ["popular"]),
          item("Follow-up Visit", "Review and plan adjustment.", 300),
        ],
      },
      { name: "Health Checks", items: [item("Full Body Check", "Comprehensive screening with same-week report.", 2500)] },
    ],
  },
  fitness: {
    theme: { primary: "#E11D48", background: "#140806", accent: "#FDA4AF", style: "services" },
    hero: "split",
    sections: ["hero", "services", "reviews"],
    pages: ["home", "services", "about", "contact"],
    home: ["services", "bookings", "call"],
    greeting: "Hey! 💪 {{business_name}} here. Type *plans* to see memberships.",
    templates: [{ name: "appointment_confirmation", body: "Your session at {{business_name}} is confirmed." }],
    catalog: [
      {
        name: "Memberships",
        items: [
          item("Day Pass", "Full access for one day.", 200),
          item("Monthly Membership", "Unlimited access, all classes included.", 2500, ["popular"]),
        ],
      },
      { name: "Training", items: [item("Personal Training Session", "One-on-one coaching with a certified trainer.", 800)] },
    ],
  },
  wellness: {
    theme: { primary: "#14B8A6", background: "#04120F", accent: "#5EEAD4", style: "services" },
    hero: "split",
    sections: ["hero", "services", "reviews"],
    pages: ["home", "services", "about", "contact"],
    home: ["services", "bookings", "call"],
    greeting: "Welcome to {{business_name}} 🌿 Type *services* to see our offerings.",
    templates: [{ name: "appointment_confirmation", body: "Your appointment at {{business_name}} is confirmed." }],
    catalog: [
      {
        name: "Sessions",
        items: [
          item("Private Session", "One-on-one session tailored to your goals.", 900, ["popular"]),
          item("Guided Meditation", "Calming group meditation.", 500),
        ],
      },
      { name: "Programs", items: [item("Monthly Wellness Plan", "Four sessions plus a personalised plan.", 3500, ["value"])] },
    ],
  },
  legal: {
    theme: { primary: "#1E40AF", background: "#0A0F1E", accent: "#93C5FD", style: "standard" },
    hero: "split",
    sections: ["hero", "services", "reviews"],
    pages: ["home", "services", "about", "contact"],
    home: ["services", "bookings", "call"],
    greeting: "Hello from {{business_name}}. Type *services* to see how we can help.",
    templates: [
      { name: "appointment_confirmation", body: "Your consultation with {{business_name}} is confirmed." },
      { name: "quote_ready", body: "Your estimate from {{business_name}} is ready. Reply *quote* to view." },
    ],
    catalog: [
      {
        name: "Services",
        items: [
          item("Legal Consultation", "60-minute consultation with a senior attorney.", 2000, ["popular"]),
          item("Case Review", "Complete review with written recommendations.", 5000),
        ],
      },
      { name: "Retainers", items: [item("Monthly Retainer", "Ongoing advisory and representation.", 15000, ["value"])] },
    ],
  },
  finance: {
    theme: { primary: "#0F766E", background: "#04120F", accent: "#5EEAD4", style: "standard" },
    hero: "split",
    sections: ["hero", "services", "reviews"],
    pages: ["home", "services", "about", "contact"],
    home: ["services", "bookings", "call"],
    greeting: "Hi! {{business_name}} here. Type *services* to get started.",
    templates: [
      { name: "appointment_confirmation", body: "Your appointment with {{business_name}} is confirmed." },
      { name: "quote_ready", body: "Your estimate from {{business_name}} is ready. Reply *quote* to view." },
    ],
    catalog: [
      {
        name: "Services",
        items: [
          item("Consultation", "One-hour financial consultation.", 1500, ["popular"]),
          item("Monthly Bookkeeping", "Books maintained and reconciled monthly.", 8000, ["value"]),
        ],
      },
      { name: "Filings", items: [item("Tax Filing", "Complete filing with advisory notes.", 4000)] },
    ],
  },
  insurance: {
    theme: { primary: "#3730A3", background: "#0B0A1E", accent: "#A5B4FC", style: "standard" },
    hero: "split",
    sections: ["hero", "services", "reviews"],
    pages: ["home", "services", "about", "contact"],
    home: ["services", "bookings", "call"],
    greeting: "Hello from {{business_name}}. Type *plans* to see coverage options.",
    templates: [
      { name: "appointment_confirmation", body: "Your appointment with {{business_name}} is confirmed." },
      { name: "quote_ready", body: "Your quote from {{business_name}} is ready. Reply *quote* to view." },
    ],
    catalog: [
      {
        name: "Plans",
        items: [
          item("Individual Cover", "Essential cover for one person.", 5000, ["popular"]),
          item("Family Cover", "Comprehensive cover for the whole family.", 15000, ["value"]),
        ],
      },
      { name: "Services", items: [item("Policy Review", "Annual review of your existing cover.", 2000)] },
    ],
  },
  auto: {
    theme: { primary: "#DC2626", background: "#140806", accent: "#FCA5A5", style: "grid" },
    hero: "banner",
    sections: ["hero", "services", "reviews"],
    pages: ["home", "services", "about", "contact"],
    home: ["services", "bookings", "call"],
    greeting: "Hi! 🔧 {{business_name}} here. Type *services* to book your slot.",
    templates: [
      { name: "appointment_confirmation", body: "Your booking at {{business_name}} is confirmed." },
      { name: "quote_ready", body: "Your estimate from {{business_name}} is ready. Reply *quote* to view." },
    ],
    catalog: [
      {
        name: "Services",
        items: [
          item("Oil Change", "Engine oil and filter replacement.", 1500, ["popular"]),
          item("Diagnostics", "Full computer diagnostics and report.", 800),
        ],
      },
      {
        name: "Care",
        items: [
          item("Full Detailing", "Interior and exterior detailing.", 3500, ["popular"]),
          item("Periodic Service", "Complete scheduled service.", 4500, ["value"]),
        ],
      },
    ],
  },
  home: {
    theme: { primary: "#059669", background: "#04120C", accent: "#6EE7B7", style: "grid" },
    hero: "banner",
    sections: ["hero", "services", "reviews"],
    pages: ["home", "services", "about", "contact"],
    home: ["services", "bookings", "call"],
    greeting: "Hello from {{business_name}}. Type *services* to book a visit.",
    templates: [
      { name: "appointment_confirmation", body: "Your visit from {{business_name}} is confirmed." },
      { name: "quote_ready", body: "Your estimate from {{business_name}} is ready. Reply *quote* to view." },
    ],
    catalog: [
      {
        name: "Services",
        items: [
          item("Service Call", "On-site inspection and minor fixes.", 500, ["popular"]),
          item("Installation", "Professional installation visit.", 2500),
        ],
      },
      { name: "Maintenance", items: [item("Annual Maintenance", "Four scheduled visits across the year.", 6000, ["value"])] },
    ],
  },
  property: {
    theme: { primary: "#0284C7", background: "#061018", accent: "#7DD3FC", style: "grid" },
    hero: "banner",
    sections: ["hero", "listings", "reviews"],
    pages: ["home", "services", "about", "contact"],
    home: ["services", "bookings", "call"],
    greeting: "Hi! {{business_name}} here. Type *services* to get started.",
    templates: [
      { name: "appointment_confirmation", body: "Your appointment with {{business_name}} is confirmed." },
      { name: "booking_confirmation", body: "Your property viewing with {{business_name}} is booked for {{date}}." },
    ],
    catalog: [
      {
        name: "Services",
        items: [
          item("Consultation", "Goal-setting consultation with an advisor.", 1000, ["popular"]),
          item("Property Viewing", "Guided viewing of shortlisted properties.", 500),
        ],
      },
      {
        name: "Packages",
        items: [
          item("Listing Package", "Photography, listing and promotion.", 15000),
          item("Property Management", "Tenanting, rent and upkeep — monthly.", 8000, ["value"]),
        ],
      },
    ],
  },
  travel: {
    theme: { primary: "#0891B2", background: "#04120F", accent: "#67E8F9", style: "grid" },
    hero: "banner",
    sections: ["hero", "packages", "reviews"],
    pages: ["home", "packages", "about", "contact"],
    home: ["packages", "bookings", "call"],
    greeting: "Hello from {{business_name}}! ✈️ Type *packages* to see getaways.",
    templates: [
      { name: "booking_confirmation", body: "Your booking with {{business_name}} is confirmed for {{date}}." },
      { name: "booking_reminder", body: "Reminder — your {{business_name}} trip starts soon. Reply *help* for anything." },
    ],
    catalog: [
      {
        name: "Packages",
        items: [
          item("Weekend Getaway", "Two nights, curated stays and experiences.", 8999, ["popular"]),
          item("Custom Itinerary", "A trip planned around your dates and budget.", 4999),
        ],
      },
      { name: "Experiences", items: [item("Guided Day Tour", "A full day with a local guide.", 2999)] },
    ],
  },
  coaching: {
    theme: { primary: "#7C3AED", background: "#0F0A1E", accent: "#C4B5FD", style: "services" },
    hero: "split",
    sections: ["hero", "programs", "reviews"],
    pages: ["home", "programs", "about", "contact"],
    home: ["programs", "bookings", "call"],
    greeting: "Hi! {{business_name}} here. Type *programs* to start your journey.",
    templates: [{ name: "appointment_confirmation", body: "Your session with {{business_name}} is confirmed." }],
    catalog: [
      {
        name: "Sessions",
        items: [
          item("Discovery Call", "A free 30-minute discovery call.", 0, ["free"]),
          item("1:1 Session", "Focused one-on-one coaching session.", 3000, ["popular"]),
        ],
      },
      { name: "Programs", items: [item("6-Week Program", "Structured program with weekly sessions.", 25000, ["value"])] },
    ],
  },
  education: {
    theme: { primary: "#2563EB", background: "#0A0F1E", accent: "#93C5FD", style: "grid" },
    hero: "split",
    sections: ["hero", "classes", "reviews"],
    pages: ["home", "classes", "about", "contact"],
    home: ["classes", "bookings", "call"],
    greeting: "Hello from {{business_name}}! Type *classes* to see our schedule.",
    templates: [{ name: "appointment_confirmation", body: "Your class at {{business_name}} is confirmed." }],
    catalog: [
      {
        name: "Classes",
        items: [
          item("Trial Class", "A free first class to try us out.", 0, ["free"]),
          item("Monthly Plan", "Eight sessions across the month.", 2000, ["popular"]),
        ],
      },
      { name: "Workshops", items: [item("Weekend Workshop", "An intensive weekend workshop.", 1200)] },
    ],
  },
  creative: {
    theme: { primary: "#DB2777", background: "#12060E", accent: "#F9A8D4", style: "grid" },
    hero: "banner",
    sections: ["hero", "work", "reviews"],
    pages: ["home", "work", "about", "contact"],
    home: ["work", "bookings", "call"],
    greeting: "Hi! {{business_name}} here. Type *packages* to see our work.",
    templates: [
      { name: "appointment_confirmation", body: "Your project call with {{business_name}} is confirmed." },
      { name: "quote_ready", body: "Your estimate from {{business_name}} is ready. Reply *quote* to view." },
    ],
    catalog: [
      {
        name: "Packages",
        items: [
          item("Starter Package", "One concept, two revisions, fast turnaround.", 15000, ["popular"]),
          item("Standard Package", "Three concepts, unlimited revisions.", 35000, ["value"]),
        ],
      },
      { name: "Retainers", items: [item("Monthly Retainer", "Ongoing creative support every month.", 20000)] },
    ],
  },
  marketing: {
    theme: { primary: "#EA580C", background: "#140C08", accent: "#FDBA74", style: "grid" },
    hero: "banner",
    sections: ["hero", "services", "reviews"],
    pages: ["home", "services", "about", "contact"],
    home: ["services", "bookings", "call"],
    greeting: "Hello from {{business_name}}. Type *services* to grow with us.",
    templates: [
      { name: "appointment_confirmation", body: "Your strategy call with {{business_name}} is confirmed." },
      { name: "quote_ready", body: "Your proposal from {{business_name}} is ready. Reply *quote* to view." },
    ],
    catalog: [
      {
        name: "Services",
        items: [
          item("Digital Audit", "Full audit of your digital presence.", 10000, ["popular"]),
          item("Campaign Setup", "End-to-end campaign launch.", 25000),
        ],
      },
      { name: "Retainers", items: [item("Monthly Retainer", "Always-on campaign management.", 30000, ["value"])] },
    ],
  },
  tech: {
    theme: { primary: "#4F46E5", background: "#0B0B14", accent: "#A5B4FC", style: "grid" },
    hero: "banner",
    sections: ["hero", "pricing", "reviews"],
    pages: ["home", "pricing", "about", "contact"],
    home: ["pricing", "bookings", "call"],
    greeting: "Hi! {{business_name}} here. Type *plans* to see what we offer.",
    templates: [
      { name: "appointment_confirmation", body: "Your demo with {{business_name}} is confirmed." },
      { name: "quote_ready", body: "Your quote from {{business_name}} is ready. Reply *quote* to view." },
    ],
    catalog: [
      {
        name: "Plans",
        items: [
          item("Starter Plan", "Everything you need to get going.", 999, ["popular"]),
          item("Pro Plan", "Advanced features and priority support.", 2999, ["value"]),
        ],
      },
      { name: "Support", items: [item("Support Add-on", "Dedicated support and maintenance.", 1500)] },
    ],
  },
};

// ─── Template seeds — name · gallery chip · vibe · icon (gallery order) ──────

export interface TemplateSeed {
  name: string;
  chip: string;
  vibe: keyof typeof VIBE_PRESETS;
  icon: string;
}

export const TEMPLATE_SEEDS: TemplateSeed[] = [
  { name: "Accounting Firm", chip: "Finance", vibe: "finance", icon: "📊" },
  { name: "Affiliate Marketing Agency", chip: "Marketing Agency", vibe: "marketing", icon: "🔗" },
  { name: "Appliance Repair Shop", chip: "Home Services", vibe: "home", icon: "🛠️" },
  { name: "Architecture Firm", chip: "Real Estate", vibe: "property", icon: "📐" },
  { name: "Assisted Living Facility", chip: "Other", vibe: "health", icon: "🧓" },
  { name: "Auto Body and Painting", chip: "Automotive", vibe: "auto", icon: "🚗" },
  { name: "Auto Dealer/Sales", chip: "Automotive", vibe: "auto", icon: "🚘" },
  { name: "Automotive Detailing", chip: "Automotive", vibe: "auto", icon: "🧽" },
  { name: "Automotive Repair/Mechanic", chip: "Automotive", vibe: "auto", icon: "🔧" },
  { name: "Bakery", chip: "Restaurant & Bar", vibe: "cafe", icon: "🥐" },
  { name: "Banking and Payment", chip: "Finance", vibe: "finance", icon: "🏦" },
  { name: "Bankruptcy Lawyer", chip: "Legal", vibe: "legal", icon: "⚖️" },
  { name: "Barber Shop", chip: "Beauty & Fashion", vibe: "beauty", icon: "💈" },
  { name: "Bed and Breakfast", chip: "Travel & Hospitality", vibe: "travel", icon: "🛏️" },
  { name: "Bistro", chip: "Restaurant & Bar", vibe: "restaurant", icon: "🍽️" },
  { name: "Boat Tour Agency", chip: "Travel & Hospitality", vibe: "travel", icon: "⛵" },
  { name: "Bookkeeper", chip: "Finance", vibe: "finance", icon: "🧾" },
  { name: "Brake & Muffler Shop", chip: "Automotive", vibe: "auto", icon: "🔊" },
  { name: "Business Coaching", chip: "Business Coaching & Consulting", vibe: "coaching", icon: "🎯" },
  { name: "Campground", chip: "Travel & Hospitality", vibe: "travel", icon: "⛺" },
  { name: "Car Rental Agency", chip: "Automotive", vibe: "auto", icon: "🚙" },
  { name: "Career Coach", chip: "Business Coaching & Consulting", vibe: "coaching", icon: "💼" },
  { name: "Caterer", chip: "Restaurant & Bar", vibe: "restaurant", icon: "🍱" },
  { name: "Child Care", chip: "Other", vibe: "education", icon: "🧒" },
  { name: "Chiropractor", chip: "Medical", vibe: "health", icon: "🦴" },
  { name: "Clothing Boutique/Tailor", chip: "Beauty & Fashion", vibe: "retail", icon: "👗" },
  { name: "Coffee Shop", chip: "Restaurant & Bar", vibe: "cafe", icon: "☕" },
  { name: "Commercial Insurance", chip: "Insurance", vibe: "insurance", icon: "🏢" },
  { name: "Compensation Lawyer", chip: "Legal", vibe: "legal", icon: "📜" },
  { name: "Construction Company", chip: "Home Services", vibe: "home", icon: "🏗️" },
  { name: "Content Creator", chip: "Marketing Agency", vibe: "marketing", icon: "📱" },
  { name: "Copywriter", chip: "Creative", vibe: "creative", icon: "✍️" },
  { name: "Credit Repair", chip: "Finance", vibe: "finance", icon: "💳" },
  { name: "CRM Software", chip: "Marketing Agency", vibe: "tech", icon: "💻" },
  { name: "Dance Company", chip: "Creative", vibe: "education", icon: "💃" },
  { name: "Day Spa", chip: "Beauty & Fashion", vibe: "beauty", icon: "🧖" },
  { name: "Defense Lawyer", chip: "Legal", vibe: "legal", icon: "🛡️" },
  { name: "Dental", chip: "Medical", vibe: "health", icon: "🦷" },
  { name: "Dermatologist", chip: "Medical", vibe: "health", icon: "🧴" },
  { name: "Donut Shop", chip: "Restaurant & Bar", vibe: "cafe", icon: "🍩" },
  { name: "Dry Cleaners", chip: "Home Services", vibe: "home", icon: "👔" },
  { name: "Education Tutor", chip: "Business Coaching & Consulting", vibe: "education", icon: "📚" },
  { name: "Electrician", chip: "Home Services", vibe: "home", icon: "💡" },
  { name: "Event Marketing", chip: "Marketing Agency", vibe: "marketing", icon: "📣" },
  { name: "Event Planner", chip: "Creative", vibe: "creative", icon: "🎊" },
  { name: "Eyelash Salon", chip: "Beauty & Fashion", vibe: "beauty", icon: "👁️" },
  { name: "Family Lawyer", chip: "Legal", vibe: "legal", icon: "👪" },
  { name: "Family Practice Physician", chip: "Medical", vibe: "health", icon: "🩺" },
  { name: "Financial Consultant", chip: "Business Coaching & Consulting", vibe: "finance", icon: "📈" },
  { name: "Financial Investor", chip: "Finance", vibe: "finance", icon: "💰" },
  { name: "Financial Planner", chip: "Finance", vibe: "finance", icon: "🗂️" },
  { name: "Floral Shop", chip: "Creative", vibe: "retail", icon: "💐" },
  { name: "Graphic Design", chip: "Creative", vibe: "creative", icon: "🎨" },
  { name: "Gym", chip: "Health & Wellness", vibe: "fitness", icon: "🏋️" },
  { name: "Hair Loss Clinic", chip: "Medical", vibe: "health", icon: "🧬" },
  { name: "Hair Salon", chip: "Beauty & Fashion", vibe: "beauty", icon: "💇" },
  { name: "Holistic Wellness", chip: "Health & Wellness", vibe: "wellness", icon: "🌿" },
  { name: "Home Health Care", chip: "Medical", vibe: "health", icon: "🏥" },
  { name: "Home Inspector", chip: "Real Estate", vibe: "property", icon: "🔍" },
  { name: "Home Staging", chip: "Real Estate", vibe: "property", icon: "🛋️" },
  { name: "Hotel", chip: "Restaurant & Bar", vibe: "travel", icon: "🏨" },
  { name: "Housekeeper", chip: "Home Services", vibe: "home", icon: "🧹" },
  { name: "HVAC", chip: "Home Services", vibe: "home", icon: "❄️" },
  { name: "Ice Cream Shop", chip: "Restaurant & Bar", vibe: "cafe", icon: "🍦" },
  { name: "Immigration Lawyer", chip: "Legal", vibe: "legal", icon: "🌍" },
  { name: "Interior Design", chip: "Creative", vibe: "creative", icon: "🖼️" },
  { name: "IT Consultant", chip: "Business Coaching & Consulting", vibe: "tech", icon: "🖥️" },
  { name: "Jewelry Shop", chip: "Beauty & Fashion", vibe: "retail", icon: "💍" },
  { name: "Landscaping", chip: "Home Services", vibe: "home", icon: "🌳" },
  { name: "Lender", chip: "Finance", vibe: "finance", icon: "💵" },
  { name: "Life Coach", chip: "Business Coaching & Consulting", vibe: "coaching", icon: "🌟" },
  { name: "Life Insurance", chip: "Insurance", vibe: "insurance", icon: "❤️" },
  { name: "Locksmith", chip: "Other", vibe: "home", icon: "🔐" },
  { name: "Marketing Agency", chip: "Marketing Agency", vibe: "marketing", icon: "📢" },
  { name: "Martial Arts", chip: "Health & Wellness", vibe: "fitness", icon: "🥋" },
  { name: "Mediation Services", chip: "Legal", vibe: "legal", icon: "🤝" },
  { name: "Medical Spa", chip: "Medical", vibe: "beauty", icon: "💆" },
  { name: "Mental Health Clinic", chip: "Health & Wellness", vibe: "wellness", icon: "🧠" },
  { name: "Modeling Agency", chip: "Beauty & Fashion", vibe: "creative", icon: "👠" },
  { name: "Mortgage Lender", chip: "Real Estate", vibe: "property", icon: "🏘️" },
  { name: "Nail Salon", chip: "Beauty & Fashion", vibe: "beauty", icon: "💅" },
  { name: "Nutrition & Wellness", chip: "Health & Wellness", vibe: "wellness", icon: "🥗" },
  { name: "Optometrist", chip: "Medical", vibe: "health", icon: "👓" },
  { name: "P&C Insurance", chip: "Insurance", vibe: "insurance", icon: "🛡️" },
  { name: "Personal Injury Attorney", chip: "Legal", vibe: "legal", icon: "🆘" },
  { name: "Personal Trainer", chip: "Health & Wellness", vibe: "fitness", icon: "💪" },
  { name: "Pest Control", chip: "Home Services", vibe: "home", icon: "🦟" },
  { name: "Pet Groomer", chip: "Other", vibe: "grooming", icon: "🐩" },
  { name: "Phone Repair Shop", chip: "Other", vibe: "tech", icon: "📱" },
  { name: "Photographer", chip: "Creative", vibe: "creative", icon: "📷" },
  { name: "Physical Therapy Clinic", chip: "Medical", vibe: "health", icon: "🩼" },
  { name: "Plumber", chip: "Home Services", vibe: "home", icon: "🚰" },
  { name: "Pressure Washing", chip: "Home Services", vibe: "home", icon: "🚿" },
  { name: "Property Investor", chip: "Real Estate", vibe: "property", icon: "🏙️" },
  { name: "Property Management", chip: "Real Estate", vibe: "property", icon: "🗝️" },
  { name: "Public Relations Firm", chip: "Marketing Agency", vibe: "marketing", icon: "🗞️" },
  { name: "Real Estate Agent", chip: "Real Estate", vibe: "property", icon: "🏡" },
  { name: "Real Estate Attorney", chip: "Legal", vibe: "legal", icon: "🏛️" },
  { name: "Real Estate Broker", chip: "Real Estate", vibe: "property", icon: "🏠" },
  { name: "Real Estate Consultant", chip: "Business Coaching & Consulting", vibe: "property", icon: "🧭" },
  { name: "Roadside Assistance", chip: "Automotive", vibe: "auto", icon: "🚨" },
  { name: "Roofing", chip: "Home Services", vibe: "home", icon: "🏠" },
  { name: "RV Rental Agency", chip: "Travel & Hospitality", vibe: "travel", icon: "🚐" },
  { name: "SaaS", chip: "Marketing Agency", vibe: "tech", icon: "☁️" },
  { name: "Short-Term Rental Management", chip: "Travel & Hospitality", vibe: "travel", icon: "🔑" },
  { name: "Skin Care Clinic", chip: "Beauty & Fashion", vibe: "beauty", icon: "✨" },
  { name: "Solar", chip: "Home Services", vibe: "home", icon: "☀️" },
  { name: "Steakhouse", chip: "Restaurant & Bar", vibe: "restaurant", icon: "🥩" },
  { name: "Stocks Trading Advisor", chip: "Business Coaching & Consulting", vibe: "finance", icon: "📉" },
  { name: "Tattoo Shop", chip: "Creative", vibe: "beauty", icon: "🖋️" },
  { name: "Tax Accounting", chip: "Finance", vibe: "finance", icon: "🧮" },
  { name: "Tire Shop", chip: "Automotive", vibe: "auto", icon: "🛞" },
  { name: "Title Company", chip: "Real Estate", vibe: "property", icon: "📑" },
  { name: "Towing Service", chip: "Automotive", vibe: "auto", icon: "🚒" },
  { name: "Travel Agency", chip: "Travel & Hospitality", vibe: "travel", icon: "✈️" },
  { name: "Travel Insurance", chip: "Insurance", vibe: "insurance", icon: "🧳" },
  { name: "Video Producer", chip: "Creative", vibe: "creative", icon: "🎬" },
  { name: "Visual Advertising Agency", chip: "Marketing Agency", vibe: "marketing", icon: "📺" },
  { name: "Web Designer", chip: "Creative", vibe: "creative", icon: "🌐" },
  { name: "Weight Loss", chip: "Health & Wellness", vibe: "fitness", icon: "⚖️" },
  { name: "Wellness Coaching", chip: "Health & Wellness", vibe: "wellness", icon: "🧘" },
  { name: "Wellness Retreat", chip: "Health & Wellness", vibe: "wellness", icon: "🏝️" },
  { name: "Yoga", chip: "Health & Wellness", vibe: "wellness", icon: "🧘‍♀️" },
];

// ─── Record factory ─────────────────────────────────────────────────────────

function templateConfig(seed: TemplateSeed, index: number, schemaVersion: number): SnapshotConfig {
  const vibe = VIBE_PRESETS[seed.vibe];
  const thumb = `/snapshot-thumbs/tpl-${String(index).padStart(3, "0")}.png`;
  return {
    schemaVersion,
    name: seed.name,
    category: seed.chip,
    thumbnail: thumb,
    setupGuideUrl: "",
    shop: {
      theme: vibe.theme,
      pages: vibe.pages,
      layout: { hero: vibe.hero, sections: vibe.sections, showPrices: true },
    },
    app: {
      name: "{{business_name}}",
      icon: seed.icon,
      theme: { primary: vibe.theme.primary, background: vibe.theme.background },
      home: vibe.home,
    },
    whatsapp: {
      greeting: vibe.greeting,
      flow: ["greeting", "menu", "cart", "address", "payment", "confirmation"],
      templates: vibe.templates.map((t) => ({ ...t })),
    },
    catalog: { categories: vibe.catalog.map((c) => ({ name: c.name, items: c.items.map((i) => ({ ...i })) })) },
    variables: ["business_name", "phone", "address", "hours"],
  };
}

/** Blank Snapshot + the 123 gallery templates as system snapshot records. */
export function buildTemplateRecords(schemaVersion: number): SnapshotRecord[] {
  return TEMPLATE_SEEDS.map((seed, i) => {
    const config = templateConfig(seed, i + 1, schemaVersion);
    return {
      id: `snap_tpl_${String(i + 1).padStart(3, "0")}`,
      name: seed.name,
      category: seed.chip,
      thumbnailUrl: config.thumbnail,
      setupGuideUrl: "",
      type: "system",
      ownerId: null,
      schemaVersion,
      configJson: config,
      isActive: true,
      createdAt: 0,
      updatedAt: 0,
    };
  });
}
