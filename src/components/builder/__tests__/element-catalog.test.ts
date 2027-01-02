import { describe, expect, it } from "vitest";
import { catalog, freshNode } from "../element-catalog";

const groups = () => catalog().flatMap((c) => c.groups.map((g) => ({ category: c.key, ...g })));

describe("the Elements library", () => {
  it("has the thirteen categories in the rail's order", () => {
    expect(catalog().map((c) => c.label)).toEqual(["Quick Add", "Sections", "Popups", "Wireframes", "Containers", "Text", "Buttons", "Media", "Decorative", "Contact & Forms", "Embed & Social", "Forms", "Store"]);
  });

  it("builds every design it counts, with ids of its own", () => {
    for (const g of groups()) {
      expect(g.items.length, g.name).toBeGreaterThan(0);
      expect(new Set(g.items.map((i) => i.key)).size, g.name).toBe(g.items.length);
      for (const item of g.items) {
        expect(item.build().type, `${g.name}: ${item.name}`).toBeTruthy();
        if (item.popup) expect(item.popup().tree.length, item.name).toBeGreaterThan(0);
      }
    }
    const first = groups()[0].items[0];
    expect(freshNode(first).id).not.toBe(freshNode(first).id);
  });

  it("offers full sets for sections and wireframes", () => {
    const section = groups().filter((g) => g.category === "sections");
    expect(section.find((g) => g.name === "Hero")!.items).toHaveLength(35);
    const wire = groups().filter((g) => g.category === "wireframes");
    expect(wire.map((g) => g.items.length)).toEqual(Array(10).fill(20));
  });
});
