// @vitest-environment jsdom
// Prebuilt sections (plan §5.3) — catalog integrity and valid trees.
import { describe, expect, it } from "vitest";
import { buildPrebuilt, PREBUILT_SECTIONS } from "../prebuilt";
import { childrenOf, isContainer, type AnyNode } from "../model";
import { widgetOf } from "../registry";

function flatten(nodes: AnyNode[]): AnyNode[] {
  return nodes.flatMap((n) => [n, ...(isContainer(n) ? flatten(childrenOf(n)) : [])]);
}

describe("prebuilt sections (plan §5.3)", () => {
  it("ships the twenty-three categories with templates", () => {
    expect(PREBUILT_SECTIONS.map((c) => c.name)).toEqual([
      "About",
      "Call To Action",
      "FAQs",
      "Footer",
      "For Who",
      "Guarantee & Awards",
      "Image Slider",
      "List",
      "Mega Menu Headers",
      "Logos",
      "Pricing",
      "Product",
      "Store Sections",
      "Team",
      "Testimonials",
      "Hero",
      "Features",
      "Services",
      "Stats",
      "Steps",
      "Gallery",
      "Contact",
      "Newsletter",
    ]);
    for (const category of PREBUILT_SECTIONS) {
      expect(category.templates.length, category.name).toBeGreaterThan(0);
    }
  });

  it("builds valid section trees for every template", () => {
    const ids = new Set<string>();
    for (const category of PREBUILT_SECTIONS) {
      for (const template of category.templates) {
        const node = template.build();
        expect(node.type, template.key).toBe("section");
        const row = childrenOf(node)[0];
        expect(row?.type, template.key).toBe("row");
        const column = childrenOf(row)[0];
        expect(column?.type, template.key).toBe("column");
        expect(childrenOf(column).length, template.key).toBeGreaterThan(0);

        const walk = (nodes: AnyNode[]) => {
          for (const n of nodes) {
            expect(ids.has(n.id), `duplicate id in ${template.key}`).toBe(false);
            ids.add(n.id);
            if (isContainer(n)) walk(childrenOf(n));
            else expect(widgetOf(n.type), `${template.key} → ${n.type}`).toBeTruthy();
          }
        };
        walk([node]);

        // Every build returns a fresh tree (no shared ids).
        const again = template.build();
        expect(again.id).not.toBe(node.id);
      }
    }
  });

  it("looks templates up by key", () => {
    expect(buildPrebuilt("cta-band")?.type).toBe("section");
    expect(buildPrebuilt("about-image-story")?.type).toBe("section");
    expect(buildPrebuilt("nope")).toBeNull();
  });

  it("ships the About image template with offline placeholder art", () => {
    const section = buildPrebuilt("about-image-story")!;
    const imageFeature = flatten([section]).find((n) => n.type === "imageFeature") as { props: { url?: unknown } } | undefined;
    expect(imageFeature?.props.url).toMatch(/^data:image\/svg\+xml/);
  });

  it("builds guarantee badges, slider slides and list rows", () => {
    const guarantee = flatten([buildPrebuilt("guarantee-dark")!]);
    const badge = guarantee.find((n) => n.type === "svg") as { props: { svg?: unknown } } | undefined;
    expect(String(badge?.props.svg)).toContain("GUARANTEE");

    const slider = flatten([buildPrebuilt("slider-banner")!]).find((n) => n.type === "imageSlider") as { props: { items?: unknown } } | undefined;
    expect(String((slider?.props.items as string[])[0])).toMatch(/^data:image\/svg\+xml/);

    const list = flatten([buildPrebuilt("list-pain-dark")!]).find((n) => n.type === "bulletList") as { props: { items?: unknown } } | undefined;
    expect((list?.props.items as string[]).length).toBeGreaterThan(1);
  });

  it("builds mega menus, partner logos and pricing plans", () => {
    const mega = flatten([buildPrebuilt("megamenu-dark")!]);
    expect(mega.some((n) => n.type === "navMenu")).toBe(true);
    expect(mega.some((n) => n.type === "services")).toBe(true);

    const partners = flatten([buildPrebuilt("partners-grid")!]).find((n) => n.type === "logoShowcase") as
      | { props: { items?: unknown } }
      | undefined;
    expect((partners?.props.items as string[]).length).toBeGreaterThan(2);

    const plans = flatten([buildPrebuilt("plans-light")!]).find((n) => n.type === "pricingTable") as
      | { props: { items?: unknown } }
      | undefined;
    expect((plans?.props.items as string[]).length).toBe(3);
  });

  it("builds product offer stacks, store grids and team cards", () => {
    const product = flatten([buildPrebuilt("product-offer-dark")!]);
    expect(product.some((n) => n.type === "featuredProduct")).toBe(true);
    expect(product.some((n) => n.type === "testimonials")).toBe(true);
    expect(product.some((n) => n.type === "bulletList")).toBe(true);

    const store = flatten([buildPrebuilt("store-featured-light")!]).find((n) => n.type === "featuredProducts") as
      | { props: { items?: unknown } }
      | undefined;
    expect((store?.props.items as string[]).length).toBe(4);

    const team = flatten([buildPrebuilt("team-grid-blush")!]).find((n) => n.type === "rentals") as
      | { props: { items?: unknown } }
      | undefined;
    expect((team?.props.items as string[]).length).toBe(4);
  });

  it("builds testimonial walls and welcome heroes", () => {
    const wall = flatten([buildPrebuilt("testimonials-wall-dark")!]);
    const quotes = wall.find((n) => n.type === "testimonials") as { props: { items?: unknown } } | undefined;
    expect((quotes?.props.items as string[]).length).toBe(3);
    expect(wall.some((n) => n.type === "button")).toBe(true);

    const welcome = flatten([buildPrebuilt("welcome-hero-light")!]);
    expect(welcome.some((n) => n.type === "navMenu")).toBe(true);
    expect(welcome.some((n) => n.type === "headline")).toBe(true);
    expect(welcome.some((n) => n.type === "button")).toBe(true);
  });
});
