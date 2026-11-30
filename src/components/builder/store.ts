/**
 * Store module (plan §3.2 / §5.7 "system pages"): installing the Store adds the
 * five ready-made store pages — Products List, Product details, Cart, Checkout
 * and Thank you — with CTAs wired between them.
 */
import { placeholderImage } from "./media";
import { templateElement as el, templateSection as sectionWith } from "./prebuilt";
import { uniqueSlug, uid, type AnyNode, type FunnelDoc, type PageDoc } from "./model";

export const STORE_PAGE_NAMES = ["Products List", "Product details", "Cart", "Checkout", "Thank you!"] as const;

/** Store catalogue — name, price, old price, discount, badges. */
const STORE_CATALOG: Array<[string, string, string, string, string]> = [
  ["Signature Kit", "₹99.9/month", "₹148.08/month", "33% off", "Subscription, 7 day free trial"],
  ["Starter Bundle", "₹149", "₹199", "25% off", "7 day free trial"],
  ["Pro Bundle", "₹299", "₹449", "33% off", "Subscription"],
  ["Automation Pack", "₹7,499", "₹9,999", "25% off", "Sale"],
  ["Growth Bundle", "₹12,999", "₹17,999", "28% off", "Best seller"],
  ["Website Refresh", "₹30,000", "₹38,000", "21% off", "Limited"],
  ["Starter Kit Mini", "₹49", "₹69", "29% off", "7 day free trial"],
  ["Marketing Playbook", "₹999", "₹1,499", "33% off", "Digital"],
  ["Automation Add-on", "₹2,499", "₹3,299", "24% off", "Add-on"],
  ["Priority Support", "₹199/month", "₹249/month", "20% off", "Subscription"],
  ["Onboarding Call", "₹90", "₹120", "25% off", "One-time"],
  ["Template Pack", "₹499", "₹699", "29% off", "Popular"],
  ["Email Scripts", "₹299", "₹399", "25% off", "Digital"],
  ["SEO Booster", "₹1,999", "₹2,599", "23% off", "New"],
  ["Content Calendar", "₹399", "₹499", "20% off", "Digital"],
];

function storePage(id: string, name: string, slug: string, tree: AnyNode[]): PageDoc {
  return { id, name, slug, pageType: "store", isSystem: true, tree, popups: [] };
}

/** Build the five store pages; CTA buttons already link to the next step. */
export function buildStorePages(): PageDoc[] {
  const ids = {
    products: uid("page"),
    product: uid("page"),
    cart: uid("page"),
    checkout: uid("page"),
    thankyou: uid("page"),
  };

  const products = storePage(
    ids.products,
    "Products List",
    "products-list",
    [
      sectionWith("wide", [
        el("headline", { text: "Products" }, { fontSize: "clamp(1.6rem, 4vw, 2.4rem)", fontWeight: "900", textAlign: "center", color: "var(--text)" }),
        el("featuredProducts", {
          title: "",
          columns: 3,
          perPage: 3,
          items: STORE_CATALOG.map(
            ([name, price, oldPrice, discount, badges]) =>
              `${placeholderImage(name)} | ${name} | ${price} | | ${badges} | ${oldPrice} | ${discount}`,
          ),
        }),
      ]),
    ],
  );

  const product = storePage(
    ids.product,
    "Product details",
    "product-details",
    [
      sectionWith("wide", [
        el("featuredProduct", {
          image: placeholderImage("Product photo"),
          badge: "33% off",
          name: "Product title",
          price: "₹99.9/month",
          description: "₹90 one-time setup fee · Subscription · 7 day free trial. Everything you need, set up and ready to use.",
          buttonText: "Add to cart →",
          link: "",
        }),
        el("subheadline", { text: "What's included" }, { fontWeight: "800", color: "var(--text)" }),
        el("bulletList", {
          items: ["Full product access from day one", "Priority support", "Free updates", "Cancel anytime"],
        }),
        el("button", { label: "Add to cart →", linkType: "page", pageId: ids.cart, url: "" }),
      ]),
    ],
  );

  const cart = storePage(
    ids.cart,
    "Cart",
    "cart",
    [
      sectionWith("medium", [
        el("cart", {
          title: "Your cart",
          items: ["Signature Kit | 1 | ₹99.9/month", "Setup fee | 1 | ₹90"],
          total: "₹189.9 + tax",
          buttonText: "",
        }),
        el("button", { label: "Proceed to checkout →", linkType: "page", pageId: ids.checkout, url: "" }),
      ]),
    ],
  );

  const checkout = storePage(
    ids.checkout,
    "Checkout",
    "checkout",
    [
      sectionWith("medium", [
        el("orderForm", {
          title: "Checkout",
          buttonText: "Complete order",
          showPhone: true,
          showAddress: true,
          showNotes: true,
          consentEnabled: true,
          consentText: "I agree to be contacted about this order by phone, SMS and email.",
          successMessage: "Thanks! Your order has been received.",
        }),
      ]),
    ],
  );

  const thankyou = storePage(
    ids.thankyou,
    "Thank you!",
    "order-confirmation",
    [
      sectionWith("medium", [
        el("orderConfirmation", {
          title: "Order confirmed! 🎉",
          orderNumber: "#2026-1042",
          items: ["Signature Kit | 1 | ₹99.9/month", "Setup fee | 1 | ₹90"],
          total: "₹189.9 + tax",
          message: "We've emailed your receipt — your items are on the way.",
        }),
      ]),
    ],
  );

  return [products, product, cart, checkout, thankyou];
}

export function isStoreInstalled(doc: FunnelDoc): boolean {
  return doc.pages.some((p) => p.pageType === "store");
}

/** Adds the store pages (slugs stay unique against existing pages). */
export function installStore(doc: FunnelDoc): FunnelDoc {
  if (isStoreInstalled(doc)) return doc;
  const pages = [...doc.pages];
  for (const page of buildStorePages()) {
    pages.push({ ...page, slug: uniqueSlug(pages, page.slug) });
  }
  return { ...doc, pages, updatedAt: Date.now() };
}

/** Removes every store page (the rest of the funnel is untouched). */
export function uninstallStore(doc: FunnelDoc): FunnelDoc {
  return { ...doc, pages: doc.pages.filter((p) => p.pageType !== "store"), updatedAt: Date.now() };
}
