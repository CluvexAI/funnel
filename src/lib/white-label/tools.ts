// The Tool Library catalogue: the tools a reseller may give a white-label client. Data, not code paths: each tool says which
// console app and which access switches (lib/admin/access.ts) it opens. Client Portals and Outreach are NOT sellable and are
// refused everywhere (plan §5.3).

export type WlCategory = "grow" | "agency" | "store" | "library";
export interface WlTool {
  key: string;
  name: string;
  tagline: string;
  category: WlCategory;
  /** The console app (lib/nav/registry.ts) the tile opens. */
  appKey?: string;
  /** Further apps the same grant opens. */
  also?: string[];
  /** The access switches (lib/admin/access.ts) turned on for the client when this tool is granted. */
  access: string[];
  /** "soon" tools are listed but can't be granted yet. */
  status: "active" | "soon";
  accent: string;
}

export const WL_CATEGORIES: { key: WlCategory; name: string; blurb: string }[] = [
  { key: "grow", name: "Grow My Business", blurb: "Pages, leads, ads and content" },
  { key: "agency", name: "Agency Tools", blurb: "Find clients and close deals" },
  { key: "store", name: "Store & Business", blurb: "Shop, offers, reviews and invoices" },
  { key: "library", name: "Tool Library", blurb: "AI tools for brand, website and content" },
];

export const WL_TOOLS: readonly WlTool[] = [
  { key: "link-in-bio", name: "Link in Bio", tagline: "One page for every link", category: "grow", appKey: "link-in-bio", access: ["link-in-bio"], status: "active", accent: "#818CF8" },
  { key: "lead-magnets", name: "Lead Magnets", tagline: "Pages that capture leads", category: "grow", appKey: "lead-magnets", access: ["lead-magnets"], status: "active", accent: "#F43F5E" },
  { key: "pipeline-crm", name: "Pipeline CRM", tagline: "Track every deal", category: "grow", appKey: "pipeline-crm", also: ["funnel-crm"], access: ["pipeline", "inbox", "tasks", "automation"], status: "active", accent: "#60A5FA" },
  { key: "digital-products", name: "Digital Products", tagline: "Sell files and downloads", category: "grow", appKey: "digital-products", access: ["digital-products"], status: "active", accent: "#94A3B8" },
  { key: "courses", name: "Courses", tagline: "Teach online", category: "grow", appKey: "courses", access: ["courses"], status: "active", accent: "#34D399" },
  { key: "webinars", name: "Live Webinar Room", tagline: "Host live and evergreen webinars", category: "grow", appKey: "evergreen-webinar", access: ["webinars"], status: "active", accent: "#60A5FA" },
  { key: "analytics", name: "Analytics", tagline: "See what is working", category: "grow", appKey: "analytics", access: ["analytics"], status: "active", accent: "#A78BFA" },
  { key: "lead-finder", name: "Lead Finder", tagline: "Find local businesses", category: "agency", appKey: "lead-finder", access: ["lead-finder"], status: "active", accent: "#38BDF8" },
  { key: "ai-audit", name: "AI Audit", tagline: "Audit a business in minutes", category: "agency", appKey: "ai-audit", access: ["ai-audit"], status: "active", accent: "#A78BFA" },
  { key: "sales-pipeline", name: "Sales Pipeline", tagline: "Close the deal", category: "agency", appKey: "sales-pipeline", access: ["sales"], status: "active", accent: "#FB923C" },
  { key: "online-store", name: "Online Store", tagline: "A shop that takes orders on WhatsApp", category: "store", appKey: "online-store", access: ["online-store"], status: "active", accent: "#818CF8" },
  { key: "offers", name: "Offers", tagline: "Deals and discount pages", category: "store", access: [], status: "soon", accent: "#F59E0B" },
  { key: "customers", name: "Customers", tagline: "Everyone who bought", category: "store", access: ["contacts"], status: "active", accent: "#2DD4BF" },
  { key: "reviews", name: "Reviews", tagline: "Collect and show reviews", category: "store", access: [], status: "soon", accent: "#FBBF24" },
  { key: "invoices", name: "Invoices", tagline: "Bill your customers", category: "store", access: [], status: "soon", accent: "#34D399" },
  { key: "paid-ads", name: "Paid Ads", tagline: "Run ads from one place", category: "store", appKey: "ai-ads", access: ["ai-ads"], status: "active", accent: "#F43F5E" },
  // The Tool Library's own tools (lib/tool-library/catalogue.ts, same keys). They have no Apps tile of their own: a client's Apps page lists the
  // ones it was given. AI Video and AI Voice Assistant run on ONE shared studio / voice platform for the whole company (no separate data per
  // client), so they are listed but can't be given to a client. WhatsApp Automation is listed the same way until it is sold to clients.
  { key: "website-builder", name: "Website & Funnel Builder", tagline: "A complete website from a few words", category: "library", access: ["website-builder"], status: "active", accent: "#F43F5E" },
  { key: "logo-maker", name: "Logo Maker", tagline: "A logo, colours and fonts for the brand", category: "library", access: ["logo-maker"], status: "active", accent: "#60A5FA" },
  { key: "seo-aeo-geo", name: "SEO, AEO & GEO Optimizer", tagline: "Rank on Google and get cited by AI search", category: "library", access: ["seo-geo"], status: "active", accent: "#A78BFA" },
  { key: "thumbnail-generator", name: "Thumbnail Generator", tagline: "Click-worthy YouTube thumbnails", category: "library", access: ["thumbnail-generator"], status: "active", accent: "#34D399" },
  { key: "short-video-reels", name: "Short Video Reels", tagline: "Long videos into captioned vertical clips", category: "library", access: ["short-video-reels"], status: "active", accent: "#FBBF24" },
  { key: "ai-video", name: "AI Video Creation", tagline: "Videos from an idea or script", category: "library", access: ["ai-video"], status: "soon", accent: "#38BDF8" },
  { key: "ai-voice-assistant", name: "AI Voice Assistant", tagline: "A voice agent that answers calls", category: "library", access: ["ai-voice-assistant"], status: "soon", accent: "#FB923C" },
  { key: "ai-meeting", name: "AI Meeting", tagline: "An AI persona that joins video calls", category: "library", access: ["ai-meeting"], status: "soon", accent: "#6366F1" },
  { key: "whatsapp-automation", name: "WhatsApp Automation", tagline: "Shared inbox, broadcasts and automatic replies", category: "library", access: ["whatsapp-automation"], status: "soon", accent: "#22C55E" },
  // Locked in the Tool Library and not built yet: no page and no access switch, so it can't be given to a client until it is built.
  { key: "ai-coding-agent", name: "AI Coding Agent", tagline: "An AI agent that writes and fixes code", category: "library", access: [], status: "soon", accent: "#14B8A6" },
];

/** Never sellable, whatever the request says. */
export const NOT_SELLABLE: readonly string[] = ["client-portals", "client-portal", "outreach"];

/** Console pages a client may open whatever tools they have. */
export const CLIENT_ALWAYS_PAGES = ["/apps", "/account", "/support", "/notifications", "/coming-soon", "/settings", "/trial-ended"];
/** Console pages a client may never open: the reseller's own program and Client Portals / Outreach. */
export const CLIENT_DENIED_PAGES = ["/reselling", "/client-portals", "/tool-library", "/control", "/outreach", "/reactivation", "/vsl", "/ai-video", "/ai-voice-assistant", "/ai-meeting", "/whatsapp-automation", "/social-media", "/ai-coding-agent", "/ideal-persona", "/assistant"];

export const toolByKey = (key: string): WlTool | undefined => WL_TOOLS.find((t) => t.key === key);
export const isGrantable = (key: string): boolean => !NOT_SELLABLE.includes(key) && toolByKey(key)?.status === "active";

/** The console app keys a client with these tools sees on the Apps page. */
export const appKeysFor = (granted: readonly string[]): string[] => granted.flatMap((k) => { const t = toolByKey(k); return t?.appKey ? [t.appKey, ...(t.also ?? [])] : []; });

/** Every access switch on for these tools. Settings stays on for the client's own payments and brand; everything else is off. */
export function accessFor(granted: readonly string[]): Record<string, boolean> {
  const on = new Set<string>(["settings", ...granted.flatMap((k) => toolByKey(k)?.access ?? [])]);
  const all = ["lead-magnets", "pipeline", "inbox", "contacts", "client-portals", "courses", "webinars", "link-in-bio", "calendar", "digital-products", "online-store", "social-media", "ai-audit", "lead-finder", "ai-ads", "analytics", "tasks", "automation", "sales", "settings", "tool-library", "website-builder", "logo-maker", "seo-geo", "thumbnail-generator", "short-video-reels", "ai-video", "ai-voice-assistant", "ai-meeting", "whatsapp-automation", "outreach", "reactivation", "vsl", "ai-coding-agent", "ideal-persona", "assistant"];
  const out: Record<string, boolean> = Object.fromEntries(all.map((k) => [k, on.has(k)]));
  out["client-portals"] = false; // never sold here
  out["tool-library"] = false; // a client can't resell
  return out;
}

export const CATEGORIES = [
  "Restaurant & Food", "Gym & Fitness", "Real Estate", "Salon & Beauty", "Clinic & Health", "Education & Coaching", "Retail & Fashion",
  "Travel & Hospitality", "Home Services", "Automobile", "Professional Services", "Other",
] as const;

/** The console pages each access switch opens (the same switches lib/admin/access.ts enforces). */
const PAGES: Record<string, string[]> = {
  "lead-magnets": ["/lead-magnets"], pipeline: ["/pipeline", "/funnel-crm"], inbox: ["/inbox"], contacts: ["/contacts"], courses: ["/courses"], webinars: ["/webinars"],
  "link-in-bio": ["/link-in-bio"], calendar: ["/calendar"], "digital-products": ["/digital-products"], "online-store": ["/online-store"], "ai-audit": ["/ai-audit"],
  "lead-finder": ["/lead-finder"], "ai-ads": ["/ai-ads"], analytics: ["/analytics"], tasks: ["/tasks"], automation: ["/automation"], sales: ["/sales-pipeline", "/record-sale"],
  "website-builder": ["/website-builder"], "logo-maker": ["/logo-maker"], "seo-geo": ["/seo-geo"], "thumbnail-generator": ["/thumbnail-generator"], "short-video-reels": ["/short-video-reels"],
};
/** Console pages a client with these tools may open (besides the always-open ones). */
export const hrefsFor = (granted: readonly string[]): string[] => [...new Set(granted.flatMap((k) => (toolByKey(k)?.access ?? []).flatMap((a) => PAGES[a] ?? [])))];
