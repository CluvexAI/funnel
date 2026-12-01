// A finished animation that keeps a transform (fill-mode both / forwards) makes its element the containing block of every position:fixed child,
// so a dialog opened from inside a card is drawn inside that card (clipped, "the payment pop-up is not visible"). Keep it from coming back.
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const css = readFileSync(path.join(process.cwd(), "src", "app", "globals.css"), "utf8");

describe(".animate-fade-up", () => {
  it("does not leave its transform behind once it has finished", () => {
    const rule = /\.animate-fade-up\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";
    expect(rule).toContain("fade-up");
    expect(rule).not.toMatch(/\b(both|forwards)\b/);
  });
});
