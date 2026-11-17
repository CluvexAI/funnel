// "Gym & Fitness · Neon": a dark landing page with a lime accent, built from the editor's own elements so every part can be edited.
// It follows the reference design section by section, with a menu bar and one page for each menu item (Home keeps the full landing
// page). Photos are drawn as dark placeholder tiles (no external images); the numbers, prices, names and results are SAMPLE text to
// replace before publishing.

import { SCHEMA_VERSION, createColumn, createFunnelDoc, createSection, uid, type AnyNode, type ContainerNode, type FunnelDoc, type NodeStyle, type PageDoc } from "@/components/builder/model";
import { templateElement as el } from "@/components/builder/prebuilt";
import { EMPTY_TRACKING } from "@/components/builder/tracking";

export const NEON_LIME = "#C6F135";
const BG = "#0A0A0A", CARD = "#141414", LINE = "#2A2A2A", MUTED = "#A3A3A3", WHITE = "#FFFFFF";

// ─── Small pieces ───────────────────────────────────────────────────────────

const eyebrow = (t: string) => el("paragraph", { text: t }, { fontSize: "0.7rem", letterSpacing: "0.22em", fontWeight: "800", color: NEON_LIME, textTransform: "uppercase" });
const h2 = (t: string, color = WHITE) => el("headline", { text: t }, { fontSize: "clamp(2rem, 5vw, 3.2rem)", fontWeight: "900", textTransform: "uppercase", lineHeight: "1.02", letterSpacing: "-0.02em", color });
const p = (t: string, extra: NodeStyle = {}) => el("paragraph", { text: t }, { color: MUTED, fontSize: "0.92rem", lineHeight: "1.6", ...extra });
const small = (t: string, extra: NodeStyle = {}) => el("paragraph", { text: t }, { color: MUTED, fontSize: "0.78rem", lineHeight: "1.5", ...extra });
const title = (t: string) => el("headline", { text: t }, { fontSize: "1.05rem", fontWeight: "800", textTransform: "uppercase", letterSpacing: "0.02em", color: WHITE });

// Buttons open a page of this site: the Contact page unless told otherwise. `goTo` is set at the start of neonGymDoc.
let goTo: Record<string, string> = {};
const solid = (label: string, page = "contact") => el("button", { label, linkType: "page", url: "/", pageId: goTo[page] ?? "" }, {});
const outline = (label: string, page = "contact") => el("button", { label, linkType: "page", url: "/", pageId: goTo[page] ?? "" }, { background: "transparent", color: WHITE, border: "1px solid #FFFFFF" });

/** A dark tile standing in for a photo. */
const photo = (label: string, height = 220): AnyNode => el("paragraph", { text: label }, { minHeight: `${height}px`, display: "flex", alignItems: "center", justifyContent: "center", textAlign: "center", color: "#6B7280", fontSize: "0.78rem", background: "linear-gradient(160deg, #202020 0%, #0E0E0E 100%)", borderRadius: "10px" });

function cell(children: AnyNode[], width: number, style: NodeStyle = {}): ContainerNode {
  const c = createColumn(width);
  c.children = children;
  c.styles = { desktop: style };
  return c;
}

/** A section whose rows hold the given cells. `rows` is a list of rows, each a list of already-built columns. */
function band(width: "full" | "wide" | "medium", rows: ContainerNode[][], style: NodeStyle = {}): AnyNode {
  const s = createSection(1, width);
  const base = (s.children[0] as ContainerNode).styles;
  s.children = rows.map((cells) => ({ id: uid("row"), type: "row" as const, name: `Row · ${cells.length} col`, styles: base, children: cells }));
  s.styles = { desktop: { background: BG, margin: "0", padding: "48px 24px", ...style } };
  return s;
}

/** Cards in a grid of `n` columns. Cells touch and share thin borders, so the grid reads as one block. */
function grid(n: number, cards: AnyNode[][], cardStyle: NodeStyle = {}): ContainerNode[][] {
  const rows: ContainerNode[][] = [];
  for (let i = 0; i < cards.length; i += n) {
    const chunk = cards.slice(i, i + n).map((c) => cell(c, 100 / n, { background: CARD, border: `1px solid ${LINE}`, padding: "22px", ...cardStyle }));
    while (chunk.length < n) chunk.push(cell([], 100 / n, {}));
    rows.push(chunk);
  }
  return rows;
}

const single = (elements: AnyNode[]): ContainerNode[] => [cell(elements, 100)];
const head = (kicker: string, text: string): AnyNode[] => [eyebrow(kicker), h2(text)];

// ─── Pages ──────────────────────────────────────────────────────────────────

const MENU: { key: string; label: string }[] = [
  { key: "memberships", label: "Memberships" }, { key: "programs", label: "Programs" }, { key: "classes", label: "Classes" },
  { key: "trainers", label: "Trainers" }, { key: "success", label: "Success" }, { key: "about", label: "About" }, { key: "contact", label: "Contact" },
];

export function neonGymDoc(name: string, id: string): FunnelDoc {
  const brand = (name || "Your gym").toUpperCase();
  const keys = ["home", ...MENU.map((m) => m.key)];
  const ids = Object.fromEntries(keys.map((k) => [k, uid("page")])) as Record<string, string>;
  goTo = ids;

  // Menu bar: logo, the pages, and a Join now button.
  const nav = (): AnyNode => band("wide", [[
    cell([el("headline", { text: `[${brand}].` }, { fontSize: "1.25rem", fontWeight: "900", letterSpacing: "0.04em", color: WHITE })], 24),
    cell([el("navMenu", { items: MENU.map((m) => `${m.label} | ?page=${m.key}`), align: "center" }, { fontWeight: "700", textTransform: "uppercase", fontSize: "0.78rem" })], 56),
    cell([solid("Join now")], 20),
  ]], { padding: "14px 24px", borderBottom: `1px solid ${LINE}` });

  const hero = (): AnyNode => band("wide", [single([
    eyebrow("Premium fitness. No excuses."),
    el("headline", { text: "Train harder." }, { fontSize: "clamp(2.6rem, 8vw, 5rem)", fontWeight: "900", textTransform: "uppercase", lineHeight: "0.98", letterSpacing: "-0.03em", color: WHITE }),
    el("headline", { text: "Become unstoppable." }, { fontSize: "clamp(2.6rem, 8vw, 5rem)", fontWeight: "900", textTransform: "uppercase", lineHeight: "0.98", letterSpacing: "-0.03em", color: NEON_LIME }),
    p("Elite coaching, world-class equipment and a community that pushes you further. Apply for your free trial today.", { maxWidth: "520px", marginTop: "10px" }),
    el("spacer", { height: 6 }),
    solid("Start your free trial"),
    outline("Book a tour"),
  ])], { padding: "88px 24px 72px", background: "radial-gradient(60% 80% at 80% 20%, #1c2a05 0%, #0A0A0A 70%)" });

  const stat = (v: string, l: string): AnyNode[] => [el("headline", { text: v }, { fontSize: "2rem", fontWeight: "900", color: BG }), el("paragraph", { text: l }, { fontSize: "0.7rem", fontWeight: "700", textTransform: "uppercase", letterSpacing: "0.08em", color: "#2A3A05" })];
  const stats = (): AnyNode => band("wide", [[cell(stat("4,379+", "Active members"), 20), cell(stat("44+", "Weekly classes"), 20), cell(stat("26", "Trainers"), 20), cell(stat("24/7", "Access"), 20), cell(stat("4.3★", "Rating"), 20)]], { background: NEON_LIME, padding: "26px 24px" });

  const feat = (t: string, d: string): AnyNode[] => [title(t), small(d)];
  const why = (): AnyNode => band("wide", [single(head(`Why ${brand}`, "Everything you need to win.")), ...grid(3, [
    feat("State-of-the-art equipment", "Premium machines and free weights, maintained daily."),
    feat("Expert personal trainers", "Certified coaches who build around your goals."),
    feat("Group fitness classes", "High-energy sessions across the week."),
    feat("Nutrition coaching", "Plans that fit your life and fuel your training."),
    feat("Recovery & wellness", "Sauna, stretching zones and recovery tools."),
    feat("Flexible memberships", "Pick what suits you. No lock-in surprises."),
  ])]);

  const plan = (n: string, price: string, feats: string[], cta: string, popular = false): AnyNode[] => [
    ...(popular ? [eyebrow("Most popular")] : []), small(n.toUpperCase(), { fontWeight: "800", color: WHITE, letterSpacing: "0.12em" }),
    el("headline", { text: price }, { fontSize: "2.2rem", fontWeight: "900", color: WHITE }), small("per month"),
    el("bulletList", { items: feats }, { fontSize: "0.82rem" }), outline(cta),
  ];
  const plans = (): AnyNode => {
    const rows = grid(4, [
      plan("Basic", "$29", ["Gym access", "Locker room", "App access"], "Add to cart"),
      plan("Premium", "$59", ["Everything in Basic", "All group classes", "Sauna & recovery", "1 PT session / month"], "Add to cart", true),
      plan("Family", "$99", ["Up to 4 members", "All group classes", "Kids' programmes"], "Add to cart"),
      plan("PT packages", "$149", ["Personal training", "Custom programme", "Nutrition plan"], "Learn more"),
    ]);
    rows[0][1].styles = { desktop: { background: "#10160A", border: `1px solid ${NEON_LIME}`, padding: "22px" } };
    return band("wide", [single([h2("Pick your plan.")]), ...rows]);
  };

  const goals = (): AnyNode => band("wide", [single(head("Programmes", "Built for every goal.")), ...grid(4, ["Strength training", "Weight loss", "HIIT", "Cross training", "Mobility", "Bodybuilding", "Senior fitness", "Youth athletics"].map((g) => [title(g)]), { minHeight: "70px" })]);

  const cls = (n: string, meta: string, d: string): AnyNode[] => [photo("Add your photo", 170), eyebrow(meta), title(n), small(d), outline("Book class")];
  const classes = (): AnyNode => band("wide", [single([h2("Train together. Push harder."), small("All · Strength · Cardio · Mind & body · Combat")]), ...grid(3, [
    cls("Boxing", "Mon · Wed · 45 min", "Technique, pads and conditioning."),
    cls("Spin & cycling", "Tue · Thu · 45 min", "Rhythm-led rides for every level."),
    cls("Yoga & flow", "Daily · 60 min", "Mobility, strength and calm."),
  ]), single([solid("View full schedule", "classes")])]);

  const coach = (n: string, role: string): AnyNode[] => [photo("Add coach photo", 240), title(n), small(role), outline("Book a session")];
  const coaches = (): AnyNode => band("wide", [single(head("The team", "Meet your coaches.")), ...grid(3, [coach("Marcus Cole", "Strength & conditioning"), coach("Ava Reyes", "Weight loss & nutrition"), coach("Deon Park", "Boxing & HIIT")])]);

  const win = (n: string, result: string): AnyNode[] => [photo("Add before / after photo", 150), eyebrow("Member result"), title(n), small(result)];
  const success = (): AnyNode => band("wide", [single(head("Real results", "Transformations that speak.")), ...grid(2, [win("Member name", "Add the member's result and their own words, with their permission."), win("Member name", "Add the member's result and their own words, with their permission.")])]);

  const tour = (): AnyNode => band("wide", [single([h2("Take the tour."), p("See the floor, the studios and the recovery zone.")]), single([el("photoGallery", { items: ["| Weight room", "| Cardio zone", "| Functional area", "| Group studio"], columns: "4" })]), single([solid("Book a virtual tour")])]);
  const amenities = (): AnyNode => band("wide", [single(head("Included", "Amenities included.")), ...grid(4, ["Sauna", "Recovery lounge", "Smoothie bar", "Childcare", "Locker rooms", "Towel service", "Free Wi-Fi", "Free parking"].map((a) => [title(a)]), { minHeight: "56px" })]);
  const goalsPlan = (): AnyNode => band("wide", [[cell([photo("Add your photo", 320)], 45), cell([eyebrow("Personal training"), h2("Your goals. Our plan."), el("bulletList", { items: ["1-on-1 coaching", "A programme built around you", "Nutrition guidance", "Progress checks every month"] }), solid("Book a free consultation")], 55, { padding: "0 0 0 32px" })]]);
  const app = (): AnyNode => band("wide", [[cell([eyebrow("Train anywhere"), h2(`The ${brand} app.`), p("Book classes, track your workouts and message your coach in one place."), el("bulletList", { items: ["Class booking", "Workout tracking", "Progress charts", "Coach chat"] }), solid("Download the app")], 55), cell([photo("App screenshot", 340)], 45, { padding: "0 0 0 32px" })]]);
  const pass = (): AnyNode => band("medium", [single([eyebrow("Limited offer"), h2("Claim your 7-day pass.", NEON_LIME), el("form", { title: "Get your free pass", buttonText: "Claim my pass", showEmail: true, showPhone: true, consentEnabled: true, consentText: "I agree to be contacted about this enquiry by phone, SMS and email. I can reply STOP at any time to opt out.", successMessage: "Thanks! We will be in touch to book your pass.", afterSubmit: "message", pageId: "", url: "" })])], { background: "#10160A" });
  const community = (): AnyNode => band("wide", [single([h2("Join the movement."), el("photoGallery", { items: ["| Add your photo", "| Add your photo", "| Add your photo", "| Add your photo"], columns: "4" })])]);
  const faq = (): AnyNode => band("medium", [single([h2("Good to know."), el("faq", { items: [
    "How much does a membership cost? | Add your pricing details here.",
    "Are there contracts or lock-in? | Add your policy here.",
    "Can I bring a guest? | Add your guest policy here.",
    "What are the class schedules? | Add your timetable or link it here.",
    "Do you offer personal training? | Add your personal training details here.",
    "What are your hours and parking? | Add your opening hours and parking details here.",
  ] })])]);
  const finalCta = (): AnyNode => band("wide", [single([el("headline", { text: "Your strongest self starts today." }, { fontSize: "clamp(2.2rem, 6vw, 4rem)", fontWeight: "900", textTransform: "uppercase", lineHeight: "1", letterSpacing: "-0.02em", color: BG }), el("paragraph", { text: "Come in for a free trial and see what you can do." }, { color: "#2A3A05" }), solid("Start your free trial"), outline("Book a tour")])], { background: NEON_LIME, padding: "64px 24px" });
  const footer = (): AnyNode => band("full", [single([el("paragraph", { text: `© ${new Date().getFullYear()} ${brand}` }, { textAlign: "center", fontSize: "0.8rem", color: "#6B7280" })])], { padding: "26px 16px" });

  const layout: Record<string, () => AnyNode[]> = {
    home: () => [hero(), stats(), why(), plans(), goals(), classes(), coaches(), success(), tour(), amenities(), goalsPlan(), app(), pass(), community(), faq(), finalCta()],
    memberships: () => [plans(), faq(), finalCta()],
    programs: () => [goals(), goalsPlan(), finalCta()],
    classes: () => [classes(), finalCta()],
    trainers: () => [coaches(), goalsPlan(), finalCta()],
    success: () => [success(), community(), finalCta()],
    about: () => [why(), tour(), amenities(), app(), finalCta()],
    contact: () => [pass(), faq()],
  };
  const label = (k: string) => (k === "home" ? "Home" : MENU.find((m) => m.key === k)?.label ?? k);
  const pages: PageDoc[] = keys.map((k) => ({ id: ids[k], name: label(k), slug: k, pageType: "content", tree: [nav(), ...layout[k](), footer()], popups: [] }));

  const base = createFunnelDoc(id, name || "My gym", "navy-violet");
  return {
    ...base, schemaVersion: SCHEMA_VERSION, title: name || "My gym", starterDesign: "custom",
    global: { accent: NEON_LIME, pageBg: BG, text: WHITE, muted: MUTED, font: "'Inter', 'Segoe UI', system-ui, sans-serif", radius: "8px", buttonBg: NEON_LIME, buttonText: BG },
    pipelineId: null, pages, startPageId: ids.home, tracking: { ...EMPTY_TRACKING }, updatedAt: Date.now(),
  };
}
