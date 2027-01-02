/**
 * More prebuilt sections (funnel-section-library-plan §3): the categories the library was missing — Features, Services, Stats, Steps,
 * Gallery, Contact and Newsletter. Own layouts and copy. Colors come from the page's theme variables, so a design follows the funnel's
 * theme. A card is a styled column (a column cannot hold a row); phones already stack columns to full width.
 */
import { childrenOf, createElementNode, createRow, createSection, type AnyNode, type ContainerNode, type NodeStyle, type Props, type SectionWidth } from "./model";
import { placeholderImage } from "./media";
import type { PrebuiltCategory } from "./prebuilt";

type El = Parameters<typeof createElementNode>[0];

function el(type: El, props: Props, styles?: NodeStyle): AnyNode {
  const node = createElementNode(type, props);
  if (styles) node.styles = { desktop: styles };
  return node;
}

const HEAD: NodeStyle = { fontSize: "clamp(1.6rem, 4vw, 2.4rem)", fontWeight: "900", lineHeight: "1.15", color: "var(--text)" };
const SUB: NodeStyle = { fontSize: "1.05rem", color: "var(--muted)", lineHeight: "1.7" };
const EYEBROW: NodeStyle = { fontSize: "0.75rem", fontWeight: "800", letterSpacing: "0.12em", textTransform: "uppercase", color: "var(--accent)" };
const CARD: NodeStyle = { padding: "22px", borderRadius: "var(--radius, 14px)", background: "color-mix(in srgb, var(--text) 5%, transparent)", border: "1px solid color-mix(in srgb, var(--text) 12%, transparent)" };
const CARD_DARK: NodeStyle = { ...CARD, background: "rgba(255,255,255,0.06)", border: "1px solid rgba(255,255,255,0.14)", "--text": "#ffffff", "--muted": "#c6d2e4" };
const DARK: NodeStyle = { background: "linear-gradient(180deg, #14243f 0%, #0b1730 100%)", padding: "48px 24px", borderRadius: "18px", "--text": "#ffffff", "--muted": "#c6d2e4" };
const BAND: NodeStyle = { background: "color-mix(in srgb, var(--accent) 10%, transparent)", padding: "44px 24px", borderRadius: "18px" };
const BIG_NUMBER: NodeStyle = { fontSize: "clamp(2rem, 5vw, 3rem)", fontWeight: "900", color: "var(--accent)", lineHeight: "1" };

const head = (eyebrow: string, title: string, lead?: string): AnyNode[] => [
  el("paragraph", { text: eyebrow }, EYEBROW),
  el("headline", { text: title }, HEAD),
  ...(lead ? [el("paragraph", { text: lead }, SUB)] : []),
];

/** A row of columns: each entry is one column's content, optionally dressed as a card. Three or more columns take two to a line on tablets. */
function columnsRow(items: AnyNode[][], card?: NodeStyle): ContainerNode {
  const row = createRow(items.length);
  row.children.forEach((c, i) => {
    const col = c as ContainerNode;
    col.children = items[i];
    if (card) col.styles = { desktop: card };
    if (items.length >= 3) col.styles = { ...col.styles, tablet: { flexBasis: "calc(50% - 16px)", maxWidth: "calc(50% - 16px)" } };
  });
  return row;
}

/** A section: an optional heading row, then one row per entry of `rows`. Its first column is never empty. */
function build(width: SectionWidth, heading: AnyNode[], rows: ContainerNode[], sectionStyles?: NodeStyle): AnyNode {
  const section = createSection(1, width) as ContainerNode;
  const first = childrenOf(section)[0] as ContainerNode;
  const capped = first.styles;
  if (heading.length) (childrenOf(first)[0] as ContainerNode).children = heading;
  else section.children = [];
  for (const r of rows) {
    if (capped?.desktop) r.styles = { desktop: capped.desktop };
    section.children.push(r);
  }
  if (!section.children.length) section.children = [first];
  if (sectionStyles) section.styles = { desktop: sectionStyles };
  return section;
}

const card = (title: string, text: string, extra: AnyNode[] = []): AnyNode[] => [el("headline", { text: title }, { fontSize: "1.15rem", fontWeight: "800", color: "var(--text)" }), el("paragraph", { text }, { color: "var(--muted)", lineHeight: "1.6" }), ...extra];
const cta = (label: string): AnyNode => el("button", { label, linkType: "url", url: "#", pageId: "" });
const stat = (value: number, suffix: string, label: string): AnyNode[] => [el("numberCounter", { value, prefix: "", suffix, label, duration: 1500 }, BIG_NUMBER)];
const step = (n: number, title: string, text: string): AnyNode[] => [el("headline", { text: String(n) }, { ...BIG_NUMBER, fontSize: "2.4rem" }), ...card(title, text)];
const photos = (n: number, label: string): string[] => Array.from({ length: n }, (_, i) => `${placeholderImage(`${label} ${i + 1}`, 400, 300)} | ${label} ${i + 1}`);

export const MORE_SECTIONS: PrebuiltCategory[] = [
  {
    key: "features",
    name: "Features",
    templates: [
      { key: "features-3-cards", name: "Features · Three cards", build: () => build("wide", head("Why it works", "Everything you need, nothing you don't", "Three things that make the difference for your customers."), [columnsRow([card("Clear offer", "Say what you sell and who it is for in one sentence."), card("Simple steps", "Guide people from interest to action without detours."), card("Proof built in", "Show results and reviews right where people decide.")], CARD)]) },
      { key: "features-2x2", name: "Features · Two by two", build: () => build("wide", head("What you get", "Built for people who want results"), [columnsRow([card("Faster launch", "Start from a finished design and change only the words."), card("Works on phones", "Every section rearranges itself for small screens.")], CARD), columnsRow([card("Your brand", "Colors and fonts follow your theme automatically."), card("Made to convert", "Each block has one job: move the visitor forward.")], CARD)]) },
      { key: "features-image-bullets", name: "Features · Image beside bullets", build: () => build("wide", [], [columnsRow([[el("imageFeature", { url: placeholderImage("Feature"), alt: "Feature", title: "See it in action", description: "A short line that explains the main benefit and why it matters to your customer.", imagePosition: "left" })], [el("headline", { text: "What's included" }, HEAD), el("bulletList", { items: ["A ready-made page you can edit in minutes", "Sections that match your brand", "Forms that save every lead", "Support when you need it"] })]])]) },
    ],
  },
  {
    key: "services",
    name: "Services",
    templates: [
      { key: "services-list", name: "Services · Priced list", build: () => build("medium", head("Services", "How we can help"), [columnsRow([[el("services", { title: "What we do", items: ["Strategy session | A focused 60-minute plan for your next quarter. | Free", "Done-with-you build | We set it up with you, step by step. | ₹30,000", "Monthly growth | Ongoing improvements and reporting. | ₹50,000/mo"] })]])]) },
      { key: "services-cards", name: "Services · Three cards", build: () => build("wide", head("Our services", "Pick the help that fits"), [columnsRow([card("Audit", "We review what you have and tell you what to fix first.", [cta("Book an audit")]), card("Build", "We design and launch the pages that bring in customers.", [cta("Start a build")]), card("Grow", "We keep testing and improving so results keep climbing.", [cta("Talk to us")])], CARD)]) },
      { key: "services-split", name: "Services · Intro beside list", build: () => build("wide", [], [columnsRow([[el("paragraph", { text: "SERVICES" }, EYEBROW), el("headline", { text: "One team for the whole journey" }, HEAD), el("paragraph", { text: "From the first idea to the first sale, you deal with people who know your business." }, SUB), cta("See how it works")], [el("bulletList", { items: ["Offer and positioning workshop", "Landing page and funnel build", "Email and follow-up automation", "Monthly reporting call"] })]])]) },
    ],
  },
  {
    key: "stats",
    name: "Stats",
    templates: [
      { key: "stats-3", name: "Stats · Three up", build: () => build("wide", [], [columnsRow([stat(500, "+", "Businesses helped"), stat(98, "%", "Would recommend us"), stat(12, " yrs", "Of experience")])]) },
      { key: "stats-4", name: "Stats · Four up", build: () => build("wide", head("By the numbers", "Results that speak for themselves"), [columnsRow([stat(2000, "+", "Leads captured"), stat(350, "+", "Campaigns launched"), stat(45, "%", "Average uplift"), stat(24, "/7", "Support")], CARD)]) },
      { key: "stats-dark", name: "Stats · Dark band", build: () => build("wide", head("Our track record", "Numbers we are proud of"), [columnsRow([stat(500, "+", "Clients"), stat(10, "M+", "Reach"), stat(98, "%", "Satisfaction")], CARD_DARK)], DARK) },
    ],
  },
  {
    key: "steps",
    name: "Steps",
    templates: [
      { key: "steps-3", name: "Steps · Three numbered", build: () => build("wide", head("How it works", "Three steps to get started"), [columnsRow([step(1, "Tell us your goal", "Answer a few questions about your business."), step(2, "We build it", "Your pages and follow-ups are set up for you."), step(3, "You grow", "Watch the leads come in and keep improving.")], CARD)]) },
      { key: "steps-4", name: "Steps · Four numbered", build: () => build("wide", head("The process", "From idea to launch in four steps"), [columnsRow([step(1, "Discover", "We learn about your customer."), step(2, "Design", "We shape the page and the offer."), step(3, "Launch", "Everything goes live and is tested."), step(4, "Improve", "We keep making it better.")], CARD)]) },
      { key: "steps-vertical", name: "Steps · Vertical list", build: () => build("medium", head("Getting started", "Here is exactly what happens next"), [columnsRow([[el("bulletList", { items: ["Step 1 · Book a free call and tell us your goal", "Step 2 · Get a clear plan within two days", "Step 3 · We build it together with you", "Step 4 · Launch, measure and improve"] }), cta("Book your free call")]])]) },
    ],
  },
  {
    key: "gallery",
    name: "Gallery",
    templates: [
      { key: "gallery-3", name: "Gallery · Three columns", build: () => build("wide", head("Gallery", "A look at our work"), [columnsRow([[el("photoGallery", { items: photos(6, "Project"), columns: 3, showCaptions: true })]])]) },
      { key: "gallery-4", name: "Gallery · Four columns", build: () => build("full", [], [columnsRow([[el("photoGallery", { items: photos(8, "Moment"), columns: 4, showCaptions: false })]])]) },
      { key: "gallery-cta", name: "Gallery · With call to action", build: () => build("wide", head("Our work", "Results you can see"), [columnsRow([[el("photoGallery", { items: photos(3, "Result"), columns: 3, showCaptions: true }), cta("Start your project →")]])], BAND) },
    ],
  },
  {
    key: "contact",
    name: "Contact",
    templates: [
      { key: "contact-details-form", name: "Contact · Details beside form", build: () => build("wide", [], [columnsRow([[el("paragraph", { text: "CONTACT" }, EYEBROW), el("headline", { text: "Let's talk about your project" }, HEAD), el("bulletList", { items: ["hello@yourbusiness.com", "+91 00000 00000", "Mon–Fri, 9am to 6pm"] })], [el("form", { title: "Send us your details", buttonText: "Contact me →", showEmail: true, showPhone: true, consentEnabled: true, consentText: "I agree to be contacted about this enquiry by phone, SMS and email. I can reply STOP at any time to opt out.", successMessage: "Thanks! We will be in touch shortly.", afterSubmit: "message" })]])]) },
      { key: "contact-centered", name: "Contact · Centered form", build: () => build("small", head("Get in touch", "We would love to hear from you", "Leave your details and we will reply within one working day."), [columnsRow([[el("form", { title: "Contact us", buttonText: "Send →", showEmail: true, showPhone: true, consentEnabled: true, consentText: "I agree to be contacted about this enquiry by phone, SMS and email. I can reply STOP at any time to opt out.", successMessage: "Thanks! We will be in touch shortly.", afterSubmit: "message" })]])]) },
      { key: "contact-email", name: "Contact · Large email", build: () => build("wide", [], [columnsRow([[el("paragraph", { text: "SAY HELLO" }, EYEBROW), el("headline", { text: "hello@yourbusiness.com" }, { ...HEAD, fontSize: "clamp(1.8rem, 6vw, 3.4rem)" }), el("paragraph", { text: "Write to us any time. A real person replies within one working day." }, SUB), cta("Email us →")]])], BAND) },
    ],
  },
  {
    key: "newsletter",
    name: "Newsletter",
    templates: [
      { key: "newsletter-centered", name: "Newsletter · Centered", build: () => build("small", head("Newsletter", "Get one useful idea every week", "Short, practical and free. Unsubscribe whenever you like."), [columnsRow([[el("subscribe", { title: "Join the list", placeholder: "Your email address", buttonText: "Subscribe", showConsent: true, consentText: "I agree to receive emails and can unsubscribe at any time.", successMessage: "You're subscribed! Check your inbox to confirm." })]])]) },
      { key: "newsletter-split", name: "Newsletter · Split", build: () => build("wide", [], [columnsRow([[el("paragraph", { text: "STAY IN THE LOOP" }, EYEBROW), el("headline", { text: "Tips that help you grow, straight to your inbox" }, HEAD), el("bulletList", { items: ["One email a week", "No spam, ever", "Unsubscribe in one click"] })], [el("subscribe", { title: "Subscribe", placeholder: "Your email address", buttonText: "Subscribe", showConsent: true, consentText: "I agree to receive emails and can unsubscribe at any time.", successMessage: "You're subscribed! Check your inbox to confirm." })]], CARD)]) },
      { key: "newsletter-band", name: "Newsletter · Band", build: () => build("wide", head("Free guide", "Join 1,000+ readers"), [columnsRow([[el("subscribe", { title: "Send me the guide", placeholder: "Your email address", buttonText: "Send it", showConsent: true, consentText: "I agree to receive emails and can unsubscribe at any time.", successMessage: "Check your inbox for the guide." })]])], BAND) },
    ],
  },
];
