// Store module (plan §3.2 / §5.7 system pages) — page seeds and install lifecycle.
import { describe, expect, it } from "vitest";
import { buildStorePages, installStore, isStoreInstalled, STORE_PAGE_NAMES, uninstallStore } from "../store";
import { childrenOf, createFunnelDoc, isContainer, propsOf, type AnyNode } from "../model";

function flatten(nodes: AnyNode[]): AnyNode[] {
  return nodes.flatMap((n) => [n, ...(isContainer(n) ? flatten(childrenOf(n)) : [])]);
}

describe("store module (plan §5.7 system pages)", () => {
  it("builds the five store pages with CTAs wired between them", () => {
    const pages = buildStorePages();
    expect(pages.map((p) => p.name)).toEqual([...STORE_PAGE_NAMES]);
    expect(pages.every((p) => p.pageType === "store")).toBe(true);

    const byName = Object.fromEntries(pages.map((p) => [p.name, p]));
    const productCta = flatten(byName["Product details"].tree).find(
      (n) => n.type === "button" && propsOf(n).linkType === "page",
    );
    expect(productCta).toBeTruthy();
    expect(propsOf(productCta!).pageId).toBe(byName["Cart"].id);

    const cartCta = flatten(byName["Cart"].tree).find((n) => n.type === "button" && propsOf(n).linkType === "page");
    expect(propsOf(cartCta!).pageId).toBe(byName["Checkout"].id);

    // Checkout captures the order; the thank-you page confirms it.
    expect(flatten(byName["Checkout"].tree).some((n) => n.type === "orderForm")).toBe(true);
    expect(flatten(byName["Thank you!"].tree).some((n) => n.type === "orderConfirmation")).toBe(true);

    // The Products List paginates: 15 products at 3 per page → "Page 1 / 5".
    const productsWidget = flatten(byName["Products List"].tree).find((n) => n.type === "featuredProducts");
    expect(propsOf(productsWidget!).perPage).toBe(3);
    expect((propsOf(productsWidget!).items as string[]).length).toBe(15);
  });

  it("installs and uninstalls the store on a funnel", () => {
    const doc = createFunnelDoc("lm1", "Test", "plum-pink");
    expect(isStoreInstalled(doc)).toBe(false);

    const installed = installStore(doc);
    expect(isStoreInstalled(installed)).toBe(true);
    expect(installed.pages.filter((p) => p.pageType === "store")).toHaveLength(5);

    // Installing twice is a no-op.
    expect(installStore(installed)).toBe(installed);

    const removed = uninstallStore(installed);
    expect(isStoreInstalled(removed)).toBe(false);
    expect(removed.pages.map((p) => p.pageType)).toEqual(["optin", "thankyou"]);
  });

  it("keeps store slugs unique against existing pages", () => {
    const doc = createFunnelDoc("lm1", "Test", "plum-pink");
    const installed = installStore(doc);
    const slugs = installed.pages.map((p) => p.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
  });
});
