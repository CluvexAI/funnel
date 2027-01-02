/**
 * Prebuilt sections (plan §5.3): ready-made, designed section blocks for the
 * "Prebuilt Sections" library — clicking or dragging inserts the full section.
 */
import {
  childrenOf,
  createElementNode,
  createSection,
  type AnyNode,
  type ContainerNode,
  type ElementNode,
  type ElementTypeName,
  type NodeStyle,
  type Props,
  type SectionWidth,
} from "./model";
import { placeholderImage } from "./media";
import { MORE_SECTIONS } from "./prebuilt-more";

export interface PrebuiltTemplate {
  key: string;
  name: string;
  build: () => AnyNode;
}

export interface PrebuiltCategory {
  key: string;
  name: string;
  templates: PrebuiltTemplate[];
}

function el(type: ElementTypeName, props: Props, styles?: NodeStyle): ElementNode {
  const node = createElementNode(type, props);
  if (styles) node.styles = { desktop: styles };
  return node;
}

function sectionWith(width: SectionWidth, elements: AnyNode[], sectionStyles?: NodeStyle): AnyNode {
  const section = createSection(1, width);
  const row = childrenOf(section)[0] as ContainerNode;
  const column = childrenOf(row)[0] as ContainerNode;
  column.children = elements;
  if (sectionStyles) section.styles = { desktop: sectionStyles };
  return section;
}

export { el as templateElement, sectionWith as templateSection };

const CTA_BAND: NodeStyle = {
  background: "linear-gradient(135deg, color-mix(in srgb, var(--accent) 22%, transparent), color-mix(in srgb, var(--accent) 6%, transparent))",
  padding: "44px 24px",
  borderRadius: "18px",
};

const DARK_BAND: NodeStyle = {
  background: "linear-gradient(180deg, #14243f 0%, #0b1730 100%)",
  padding: "44px 24px",
  borderRadius: "18px",
  // Local token overrides so the band reads correctly on any theme.
  "--text": "#ffffff",
  "--muted": "#c6d2e4",
};

const LIGHT_BAND: NodeStyle = {
  background: "linear-gradient(180deg, #f4f6fb 0%, #e8edf7 100%)",
  padding: "44px 24px",
  borderRadius: "18px",
  "--text": "#12213f",
  "--muted": "#4a5568",
};

const HEADING: NodeStyle = { fontSize: "clamp(1.6rem, 4vw, 2.4rem)", fontWeight: "900", lineHeight: "1.15", color: "var(--text)" };
const LEAD: NodeStyle = { fontSize: "1.05rem", color: "var(--muted)", lineHeight: "1.7" };

/** Gold shield badge used by the Guarantee & Awards templates. */
const GUARANTEE_BADGE = [
  '<svg viewBox="0 0 120 140" width="110" height="128">',
  '<defs><linearGradient id="gold" x1="0" y1="0" x2="0" y2="1">',
  '<stop offset="0" stop-color="#F7D774"/><stop offset="1" stop-color="#B8860B"/>',
  '</linearGradient></defs>',
  '<path d="M60 6 L110 22 V70 C110 102 88 124 60 134 C32 124 10 102 10 70 V22 Z" fill="url(#gold)" stroke="#8a6508" stroke-width="3"/>',
  '<path d="M40 68 L55 84 L84 48" fill="none" stroke="#5b4306" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"/>',
  '<text x="60" y="114" text-anchor="middle" font-size="13" font-weight="800" fill="#5b4306">GUARANTEE</text>',
  "</svg>",
].join("");

const CORE_SECTIONS: PrebuiltCategory[] = [
  {
    key: "about",
    name: "About",
    templates: [
      {
        key: "about-image-story",
        name: "About · Image & story",
        build: () =>
          sectionWith("medium", [
            el("imageFeature", {
              url: placeholderImage("About us"),
              alt: "About us",
              title: "Hi — we're the team behind the work",
              description:
                "We started this company to help local businesses grow with simple, proven digital systems — no jargon, no bloated retainers.",
              imagePosition: "left",
            }),
            el("paragraph", {
              text: "Since then we've helped hundreds of owners launch offers, automate follow-ups and win back their time.",
            }),
          ]),
      },
      {
        key: "about-stats",
        name: "About · Story & stats",
        build: () =>
          sectionWith("medium", [
            el("headline", { text: "A small team with a big track record" }, HEADING),
            el("paragraph", {
              text: "We keep things simple: clear offers, honest work and systems that run without us babysitting them.",
            }, LEAD),
            el("numberCounter", { value: 500, suffix: "+", label: "Businesses helped", duration: 1500 }, { marginTop: "8px" }),
          ]),
      },
    ],
  },
  {
    key: "cta",
    name: "Call To Action",
    templates: [
      {
        key: "cta-band",
        name: "CTA · Bold band",
        build: () =>
          sectionWith(
            "medium",
            [
              el("headline", { text: "Ready to grow faster?" }, { ...HEADING, textAlign: "center" }),
              el("subheadline", {
                text: "Join hundreds of owners who stopped guessing and started growing.",
              }, { textAlign: "center", color: "var(--muted)" }),
              el("button", { label: "Get started today →", linkType: "url", url: "#", pageId: "" }, { margin: "8px auto 0" }),
            ],
            CTA_BAND,
          ),
      },
      {
        key: "cta-guarantee",
        name: "CTA · With guarantee",
        build: () =>
          sectionWith(
            "medium",
            [
              el("headline", { text: "Start today — risk free" }, { ...HEADING, textAlign: "center" }),
              el("button", { label: "Claim your spot →", linkType: "url", url: "#", pageId: "" }, { margin: "8px auto 0" }),
              el("paragraph", {
                text: "✓ No contracts  ·  ✓ Cancel anytime  ·  ✓ Results guaranteed",
              }, { fontSize: "0.85rem", color: "var(--muted)", textAlign: "center", marginTop: "10px" }),
            ],
            CTA_BAND,
          ),
      },
    ],
  },
  {
    key: "faqs",
    name: "FAQs",
    templates: [
      {
        key: "faq-accordion",
        name: "FAQ · Accordion",
        build: () =>
          sectionWith("medium", [
            el("headline", { text: "Frequently asked questions" }, { ...HEADING, textAlign: "center" }),
            el("faq", {
              items: [
                "How quickly can we get started? | Most clients are live within a week of the kickoff call.",
                "Do I need technical skills? | Not at all — everything is point and click, and we set it up with you.",
                "What if it doesn't work for me? | There are no lock-in contracts — cancel anytime.",
              ],
            }),
          ]),
      },
      {
        key: "faq-intro",
        name: "FAQ · With intro",
        build: () =>
          sectionWith("medium", [
            el("headline", { text: "Questions? Answered." }, HEADING),
            el("subheadline", { text: "Everything you need to know before you start." }, { color: "var(--muted)" }),
            el("faq", {
              items: [
                "Is there a free trial? | Yes — try everything free for 14 days.",
                "Can I upgrade later? | Anytime; your data moves with you.",
              ],
            }),
          ]),
      },
    ],
  },
  {
    key: "footer",
    name: "Footer",
    templates: [
      {
        key: "footer-links",
        name: "Footer · Links & copyright",
        build: () =>
          sectionWith(
            "full",
            [
              el("navMenu", {
                items: ["Home | /", "About | #about", "Contact | #contact", "Privacy | #privacy"],
                align: "center",
              }),
              el("divider", {}),
              el("paragraph", {
                text: "© 2026 Your Company. All rights reserved.",
              }, { fontSize: "0.78rem", color: "var(--muted)", textAlign: "center" }),
            ],
            { paddingTop: "28px", paddingBottom: "28px" },
          ),
      },
      {
        key: "footer-social",
        name: "Footer · Social & tagline",
        build: () =>
          sectionWith(
            "medium",
            [
              el("headline", { text: "Let's build something great." }, { fontSize: "1.25rem", fontWeight: "800", textAlign: "center", color: "var(--text)" }),
              el("socialIcons", {
                items: [
                  "instagram | https://instagram.com/yourbrand",
                  "facebook | https://facebook.com/yourbrand",
                  "x | https://x.com/yourbrand",
                ],
                align: "center",
                size: 38,
              }),
              el("paragraph", {
                text: "© 2026 Your Company. All rights reserved.",
              }, { fontSize: "0.78rem", color: "var(--muted)", textAlign: "center" }),
            ],
            { paddingTop: "28px", paddingBottom: "28px" },
          ),
      },
    ],
  },
  {
    key: "for-who",
    name: "For Who",
    templates: [
      {
        key: "for-who-checklist",
        name: "For Who · Checklist",
        build: () =>
          sectionWith("medium", [
            el("headline", { text: "This is for you if…" }, HEADING),
            el("bulletList", {
              items: [
                "You sell a service and want better clients",
                "You're tired of chasing leads that go nowhere",
                "You want systems that run without you",
              ],
            }),
            el("subheadline", {
              text: "…and you're ready to take action this week.",
            }, { color: "var(--muted)", marginTop: "8px" }),
          ]),
      },
      {
        key: "for-who-cards",
        name: "For Who · Cards",
        build: () =>
          sectionWith("wide", [
            el("headline", { text: "Who we work with" }, { ...HEADING, textAlign: "center" }),
            el("services", {
              title: "",
              items: [
                "Local businesses | Shops, clinics and studios that want a steady flow of enquiries. | For you",
                "Agencies & freelancers | Teams that want a repeatable system to sell and deliver. | For you",
                "Creators & coaches | Experts productising their knowledge into offers. | For you",
              ],
            }),
          ]),
      },
    ],
  },
  {
    key: "guarantee",
    name: "Guarantee & Awards",
    templates: [
      {
        key: "guarantee-dark",
        name: "Guarantee · Money back (dark)",
        build: () =>
          sectionWith(
            "medium",
            [
              el("paragraph", { text: "TRY IT RISK FREE" }, { fontSize: "0.72rem", fontWeight: "800", letterSpacing: "0.18em", textAlign: "center", color: "var(--muted)" }),
              el("headline", { text: "100% Money Back Guarantee" }, { ...HEADING, textAlign: "center", color: "var(--text)" }),
              el("paragraph", {
                text: "Take the next 30 days to try everything. If you don't love it, email us and we'll refund every rupee — no forms, no friction.",
              }, { ...LEAD, textAlign: "center" }),
              el("button", { label: "Get instant access →", linkType: "url", url: "#", pageId: "" }, { margin: "10px auto 0" }),
              el("svg", { svg: GUARANTEE_BADGE, height: 0 }, { marginTop: "12px" }),
            ],
            DARK_BAND,
          ),
      },
      {
        key: "guarantee-light",
        name: "Guarantee · Money back (light)",
        build: () =>
          sectionWith(
            "medium",
            [
              el("paragraph", { text: "TRY IT RISK FREE" }, { fontSize: "0.72rem", fontWeight: "800", letterSpacing: "0.18em", textAlign: "center", color: "var(--muted)" }),
              el("headline", { text: "100% Money Back Guarantee" }, { ...HEADING, textAlign: "center", color: "var(--text)" }),
              el("paragraph", {
                text: "Take the next 30 days to try everything. If you don't love it, email us and we'll refund every rupee — no forms, no friction.",
              }, { ...LEAD, textAlign: "center" }),
              el("button", { label: "Get instant access →", linkType: "url", url: "#", pageId: "" }, { margin: "10px auto 0" }),
              el("svg", { svg: GUARANTEE_BADGE, height: 0 }, { marginTop: "12px" }),
            ],
            LIGHT_BAND,
          ),
      },
    ],
  },
  {
    key: "image-slider",
    name: "Image Slider",
    templates: [
      {
        key: "slider-banner",
        name: "Slider · Image banner",
        build: () =>
          sectionWith(
            "full",
            [
              el("imageSlider", {
                items: [
                  `${placeholderImage("Wholesome Meals · Happy Heart")} | Wholesome meals, happy heart`,
                  `${placeholderImage("Pain Relief")} | Natural relief that works`,
                  `${placeholderImage("City Living")} | Spaces designed for real life`,
                ],
                autoplay: true,
                interval: 4500,
                showDots: true,
              }),
            ],
            { paddingTop: "24px", paddingBottom: "24px" },
          ),
      },
      {
        key: "slider-promo",
        name: "Slider · Promo with headline",
        build: () =>
          sectionWith("wide", [
            el("headline", { text: "Fresh looks for every season" }, { ...HEADING, textAlign: "center" }),
            el("imageSlider", {
              items: [
                `${placeholderImage("Spring Collection")} | Spring collection — now live`,
                `${placeholderImage("Summer Essentials")} | Summer essentials`,
              ],
              autoplay: false,
              interval: 4500,
              showDots: true,
            }),
          ]),
      },
    ],
  },
  {
    key: "list",
    name: "List",
    templates: [
      {
        key: "list-pain-dark",
        name: "List · Pain points (dark)",
        build: () =>
          sectionWith(
            "medium",
            [
              el("headline", { text: "Does this sound familiar?" }, { ...HEADING, textAlign: "center", color: "var(--text)" }),
              el("bulletList", {
                items: [
                  "You're juggling five tools and none of them talk to each other",
                  "Leads come in… and then quietly go cold",
                  "Marketing eats your evenings and still doesn't pay off",
                ],
              }),
              el("subheadline", { text: "Don't worry — we can help!" }, { textAlign: "center", color: "var(--muted)", marginTop: "10px" }),
            ],
            DARK_BAND,
          ),
      },
      {
        key: "list-pain-light",
        name: "List · Pain points (light)",
        build: () =>
          sectionWith(
            "medium",
            [
              el("headline", { text: "Does this sound familiar?" }, { ...HEADING, textAlign: "center", color: "var(--text)" }),
              el("bulletList", {
                items: [
                  "You're juggling five tools and none of them talk to each other",
                  "Leads come in… and then quietly go cold",
                  "Marketing eats your evenings and still doesn't pay off",
                ],
              }),
              el("subheadline", { text: "Don't worry — we can help!" }, { textAlign: "center", color: "var(--muted)", marginTop: "10px" }),
            ],
            LIGHT_BAND,
          ),
      },
    ],
  },
  {
    key: "mega-menu",
    name: "Mega Menu Headers",
    templates: [
      {
        key: "megamenu-light",
        name: "Mega Menu · Link grid (light)",
        build: () =>
          sectionWith(
            "full",
            [
              el("navMenu", {
                items: [
                  "Home | /",
                  "About | #about",
                  "Products / Services | #products",
                  "Templates | #templates",
                  "Plans & Pricing | #plans",
                  "Contact Us | #contact",
                ],
                align: "center",
              }),
              el("services", {
                title: "",
                items: [
                  "Webinars | Free training, live workshops and replays. | →",
                  "Specialised Services | Advanced solutions tailored to your goals. | →",
                  "Submit a Story / Partnership | Pitch a collaboration with our team. | →",
                ],
              }),
              el("paragraph", {
                text: "Useful links: blog · help centre · careers · privacy policy · terms of service",
              }, { fontSize: "0.72rem", color: "var(--muted)", textAlign: "center" }),
            ],
            LIGHT_BAND,
          ),
      },
      {
        key: "megamenu-dark",
        name: "Mega Menu · Link grid (dark)",
        build: () =>
          sectionWith(
            "full",
            [
              el("navMenu", {
                items: [
                  "Home | /",
                  "About | #about",
                  "Products / Services | #products",
                  "Templates | #templates",
                  "Plans & Pricing | #plans",
                  "Contact Us | #contact",
                ],
                align: "center",
              }),
              el("services", {
                title: "",
                items: [
                  "Webinars | Free training, live workshops and replays. | →",
                  "Specialised Services | Advanced solutions tailored to your goals. | →",
                  "Submit a Story / Partnership | Pitch a collaboration with our team. | →",
                ],
              }),
              el("paragraph", {
                text: "Useful links: blog · help centre · careers · privacy policy · terms of service",
              }, { fontSize: "0.72rem", color: "var(--muted)", textAlign: "center" }),
            ],
            DARK_BAND,
          ),
      },
    ],
  },
  {
    key: "partners",
    name: "Logos",
    templates: [
      {
        key: "partners-strip",
        name: "Partners · Logo strip",
        build: () =>
          sectionWith(
            "full",
            [
              el("logoShowcase", {
                title: "As seen in",
                items: ["| Acme Corp", "| Globex", "| Initech", "| Umbrella", "| Stark Industries", "| Wayne Enterprises"],
                grayscale: true,
              }),
            ],
            { paddingTop: "28px", paddingBottom: "28px" },
          ),
      },
      {
        key: "partners-grid",
        name: "Partners · Who we work with (dark)",
        build: () =>
          sectionWith(
            "wide",
            [
              el("headline", { text: "Who We Work With" }, { ...HEADING, textAlign: "center", color: "var(--text)" }),
              el("logoShowcase", {
                title: "",
                items: ["| SB Studio", "| Flow Studio", "| Lumina", "| Orbit Labs", "| Harbor & Co", "| Sailpoint"],
                grayscale: true,
              }),
            ],
            DARK_BAND,
          ),
      },
    ],
  },
  {
    key: "plan-selection",
    name: "Pricing",
    templates: [
      {
        key: "plans-dark",
        name: "Plans · Choose your plan (dark)",
        build: () =>
          sectionWith(
            "wide",
            [
              el("paragraph", { text: "PRICING" }, { fontSize: "0.72rem", fontWeight: "800", letterSpacing: "0.18em", textAlign: "center", color: "var(--muted)" }),
              el("headline", { text: "Choose Your Plan" }, { ...HEADING, textAlign: "center", color: "var(--text)" }),
              el("pricingTable", {
                title: "",
                buttonText: "Choose plan",
                items: [
                  "Basic Plan | ₹40/mo | 150+ pre-made graphics, Premium images and vectors, 20 downloads per day",
                  "Pro Plan | ₹80/mo | Everything in Basic, 50 downloads per day, Commercial license | popular",
                  "Artist Plan | ₹120/mo | Everything in Pro, Unlimited downloads, Priority support",
                ],
              }),
            ],
            DARK_BAND,
          ),
      },
      {
        key: "plans-light",
        name: "Plans · Choose your plan (light)",
        build: () =>
          sectionWith(
            "wide",
            [
              el("paragraph", { text: "PRICING" }, { fontSize: "0.72rem", fontWeight: "800", letterSpacing: "0.18em", textAlign: "center", color: "var(--muted)" }),
              el("headline", { text: "Choose Your Plan" }, { ...HEADING, textAlign: "center", color: "var(--text)" }),
              el("pricingTable", {
                title: "",
                buttonText: "Choose plan",
                items: [
                  "Basic Plan | ₹40/mo | 150+ pre-made graphics, Premium images and vectors, 20 downloads per day",
                  "Pro Plan | ₹80/mo | Everything in Basic, 50 downloads per day, Commercial license | popular",
                  "Artist Plan | ₹120/mo | Everything in Pro, Unlimited downloads, Priority support",
                ],
              }),
            ],
            LIGHT_BAND,
          ),
      },
    ],
  },
  {
    key: "product",
    name: "Product",
    templates: [
      {
        key: "product-offer-dark",
        name: "Product · Offer stack (dark)",
        build: () =>
          sectionWith(
            "medium",
            [
              el("paragraph", { text: "INTRODUCING" }, { fontSize: "0.72rem", fontWeight: "800", letterSpacing: "0.18em", textAlign: "center", color: "var(--muted)" }),
              el("headline", { text: "The Perfect Offer Stack" }, { ...HEADING, textAlign: "center", color: "var(--text)" }),
              el("featuredProduct", {
                image: placeholderImage("Product Name"),
                badge: "",
                name: "Product Name",
                price: "Today Just ₹99",
                description: "The product you've been looking for — simple, complete and ready to use.",
                buttonText: "Get instant access →",
                link: "",
              }),
              el("subheadline", { text: "Here's what you'll get:" }, { fontWeight: "800", color: "var(--text)", marginTop: "8px" }),
              el("bulletList", {
                items: [
                  "Item one — the core product, ready to go",
                  "Item two — everything set up and organised",
                  "Item three — extra resources, bonus included",
                  "Item four — quick-start checklist",
                  "Item five — private community access",
                ],
              }),
              el("testimonials", {
                showStars: true,
                items: ["\"Great product!\" Exactly what we needed — instant impact from week one. | Ravi | Founder | 5"],
              }),
            ],
            DARK_BAND,
          ),
      },
      {
        key: "product-offer-light",
        name: "Product · Offer stack (light)",
        build: () =>
          sectionWith(
            "medium",
            [
              el("paragraph", { text: "INTRODUCING" }, { fontSize: "0.72rem", fontWeight: "800", letterSpacing: "0.18em", textAlign: "center", color: "var(--muted)" }),
              el("headline", { text: "The Perfect Offer Stack" }, { ...HEADING, textAlign: "center", color: "var(--text)" }),
              el("featuredProduct", {
                image: placeholderImage("Product Name"),
                badge: "",
                name: "Product Name",
                price: "Today Just ₹99",
                description: "The product you've been looking for — simple, complete and ready to use.",
                buttonText: "Get instant access →",
                link: "",
              }),
              el("subheadline", { text: "Here's what you'll get:" }, { fontWeight: "800", color: "var(--text)", marginTop: "8px" }),
              el("bulletList", {
                items: [
                  "Item one — the core product, ready to go",
                  "Item two — everything set up and organised",
                  "Item three — extra resources, bonus included",
                  "Item four — quick-start checklist",
                  "Item five — private community access",
                ],
              }),
              el("testimonials", {
                showStars: true,
                items: ["\"Great product!\" Exactly what we needed — instant impact from week one. | Ravi | Founder | 5"],
              }),
            ],
            LIGHT_BAND,
          ),
      },
    ],
  },
  {
    key: "store-sections",
    name: "Store Sections",
    templates: [
      {
        key: "store-featured-light",
        name: "Store · Featured products (light)",
        build: () =>
          sectionWith(
            "full",
            [
              el("paragraph", { text: "Featured Products" }, { fontSize: "0.95rem", fontWeight: "800", color: "var(--text)" }),
              el("featuredProducts", {
                title: "",
                columns: 4,
                items: [
                  `${placeholderImage("Classic Shirt")} | Classic Shirt | ₹2,999 | https://example.com/shirt | New`,
                  `${placeholderImage("Summer Dress")} | Summer Dress | ₹3,499 | https://example.com/dress |`,
                  `${placeholderImage("Linen Shirt")} | Linen Shirt | ₹2,499 | https://example.com/linen | Best seller`,
                  `${placeholderImage("Party Top")} | Party Top | ₹1,999 | https://example.com/top | Sale`,
                ],
              }),
            ],
            { paddingTop: "28px", paddingBottom: "28px" },
          ),
      },
      {
        key: "store-featured-dark",
        name: "Store · Featured products (dark)",
        build: () =>
          sectionWith(
            "full",
            [
              el("paragraph", { text: "Featured Products" }, { fontSize: "0.95rem", fontWeight: "800", color: "var(--text)" }),
              el("featuredProducts", {
                title: "",
                columns: 4,
                items: [
                  `${placeholderImage("Classic Shirt")} | Classic Shirt | ₹2,999 | https://example.com/shirt | New`,
                  `${placeholderImage("Summer Dress")} | Summer Dress | ₹3,499 | https://example.com/dress |`,
                  `${placeholderImage("Linen Shirt")} | Linen Shirt | ₹2,499 | https://example.com/linen | Best seller`,
                  `${placeholderImage("Party Top")} | Party Top | ₹1,999 | https://example.com/top | Sale`,
                ],
              }),
            ],
            DARK_BAND,
          ),
      },
    ],
  },
  {
    key: "team",
    name: "Team",
    templates: [
      {
        key: "team-grid-light",
        name: "Team · Meet the team (light)",
        build: () =>
          sectionWith(
            "wide",
            [
              el("headline", { text: "Meet the Team of Professionals" }, { ...HEADING, textAlign: "center", color: "var(--text)" }),
              el("paragraph", {
                text: "We're a small, experienced team that loves seeing our clients win.",
              }, { ...LEAD, textAlign: "center" }),
              el("rentals", {
                title: "",
                items: [
                  `${placeholderImage("SP")} | Sally Parker | Social Media Manager | Loves campaigns and good coffee.`,
                  `${placeholderImage("BM")} | Bianca Aliberti | Operations Manager | Keeps every project on track.`,
                  `${placeholderImage("EC")} | Elena Carter | Content Strategist | Turns ideas into words that sell.`,
                  `${placeholderImage("NW")} | Noah Whitfield | Product Specialist | Your go-to for anything product.`,
                ],
              }),
            ],
            LIGHT_BAND,
          ),
      },
      {
        key: "team-grid-blush",
        name: "Team · Cards with CTA (blush)",
        build: () =>
          sectionWith(
            "wide",
            [
              el("headline", { text: "Meet the Team of Professionals" }, { ...HEADING, textAlign: "center", color: "var(--text)" }),
              el("rentals", {
                title: "",
                items: [
                  `${placeholderImage("SP")} | Sally Parker | Social Media Manager | Loves campaigns and good coffee.`,
                  `${placeholderImage("BM")} | Bianca Aliberti | Operations Manager | Keeps every project on track.`,
                  `${placeholderImage("EC")} | Elena Carter | Content Strategist | Turns ideas into words that sell.`,
                  `${placeholderImage("NW")} | Noah Whitfield | Product Specialist | Your go-to for anything product.`,
                ],
              }),
              el("button", { label: "View all →", linkType: "url", url: "#", pageId: "" }, { margin: "8px auto 0" }),
            ],
            {
              ...LIGHT_BAND,
              background: "linear-gradient(180deg, #fdf2f4 0%, #f7e4ea 100%)",
            },
          ),
      },
    ],
  },
  {
    key: "testimonials",
    name: "Testimonials",
    templates: [
      {
        key: "testimonials-wall-dark",
        name: "Testimonials · What others are saying (dark)",
        build: () =>
          sectionWith(
            "medium",
            [
              el("paragraph", { text: "TESTIMONIALS" }, { fontSize: "0.72rem", fontWeight: "800", letterSpacing: "0.18em", textAlign: "center", color: "var(--muted)" }),
              el("headline", { text: "What others are saying" }, { ...HEADING, textAlign: "center", color: "var(--text)" }),
              el("testimonials", {
                showStars: true,
                items: [
                  "Loved everything so far! The results came faster than I expected. | Ananya | Small business owner | 5",
                  "My life changed forever! I finally have a system that works for me. | Rahul | Agency founder | 5",
                  "I highly recommend this! Simple, honest and genuinely effective. | Priya | Consultant | 5",
                ],
              }),
              el("button", { label: "Get instant access →", linkType: "url", url: "#", pageId: "" }, { margin: "10px auto 0" }),
            ],
            DARK_BAND,
          ),
      },
      {
        key: "testimonials-wall-light",
        name: "Testimonials · What others are saying (light)",
        build: () =>
          sectionWith(
            "medium",
            [
              el("paragraph", { text: "TESTIMONIALS" }, { fontSize: "0.72rem", fontWeight: "800", letterSpacing: "0.18em", textAlign: "center", color: "var(--muted)" }),
              el("headline", { text: "What others are saying" }, { ...HEADING, textAlign: "center", color: "var(--text)" }),
              el("testimonials", {
                showStars: true,
                items: [
                  "Loved everything so far! The results came faster than I expected. | Ananya | Small business owner | 5",
                  "My life changed forever! I finally have a system that works for me. | Rahul | Agency founder | 5",
                  "I highly recommend this! Simple, honest and genuinely effective. | Priya | Consultant | 5",
                ],
              }),
              el("button", { label: "Get instant access →", linkType: "url", url: "#", pageId: "" }, { margin: "10px auto 0" }),
            ],
            LIGHT_BAND,
          ),
      },
    ],
  },
  {
    key: "welcome",
    name: "Hero",
    templates: [
      {
        key: "welcome-hero-dark",
        name: "Welcome · Hero (dark)",
        build: () =>
          sectionWith(
            "full",
            [
              el("navMenu", {
                items: ["✳ Tamil Makkal | /", "is now available → | #welcome"],
                align: "center",
              }),
              el("paragraph", { text: "ATTENTION: TARGET AUDIENCE" }, { fontSize: "0.72rem", fontWeight: "800", letterSpacing: "0.18em", textAlign: "center", color: "var(--muted)" }),
              el("headline", { text: "Main Headline for Sales Message & Customer Avatar" }, { ...HEADING, textAlign: "center", color: "var(--text)" }),
              el("subheadline", {
                text: "Some ipsum dolor sit amet, consectetur adipiscing elit.",
              }, { textAlign: "center", color: "var(--muted)" }),
              el("button", { label: "Get instant access →", linkType: "url", url: "#", pageId: "" }, { margin: "8px auto 0" }),
            ],
            DARK_BAND,
          ),
      },
      {
        key: "welcome-hero-light",
        name: "Welcome · Hero (light)",
        build: () =>
          sectionWith(
            "full",
            [
              el("navMenu", {
                items: ["✳ Tamil Makkal | /", "is now available → | #welcome"],
                align: "center",
              }),
              el("paragraph", { text: "ATTENTION: TARGET AUDIENCE" }, { fontSize: "0.72rem", fontWeight: "800", letterSpacing: "0.18em", textAlign: "center", color: "var(--muted)" }),
              el("headline", { text: "Main Headline for Sales Message & Customer Avatar" }, { ...HEADING, textAlign: "center", color: "var(--text)" }),
              el("subheadline", {
                text: "Some ipsum dolor sit amet, consectetur adipiscing elit.",
              }, { textAlign: "center", color: "var(--muted)" }),
              el("button", { label: "Get instant access →", linkType: "url", url: "#", pageId: "" }, { margin: "8px auto 0" }),
            ],
            LIGHT_BAND,
          ),
      },
    ],
  },
];

/** Every category: the original sixteen, then the ones added for the section library. */
export const PREBUILT_SECTIONS: PrebuiltCategory[] = [...CORE_SECTIONS, ...MORE_SECTIONS];

export function prebuiltCategories(): PrebuiltCategory[] {
  return PREBUILT_SECTIONS;
}

/** Build the section subtree for a template key, or null when unknown. */
export function buildPrebuilt(templateKey: string): AnyNode | null {
  for (const category of PREBUILT_SECTIONS) {
    const template = category.templates.find((t) => t.key === templateKey);
    // The section carries the design's name, so the "Added Sections" list reads clearly
    if (template) return { ...template.build(), name: template.name };
  }
  return null;
}
