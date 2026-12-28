// @vitest-environment jsdom
// The Claude organisation guide in Control > Ruflo: the steps, the link to claude.ai, and ticks that stay in this browser.

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { ClaudeOrgGuide, ORG_STEPS, ORG_USAGE_URL } from "../claude-org-guide";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mounted: Root[] = [];
beforeEach(() => localStorage.clear());
afterEach(() => {
  while (mounted.length) act(() => mounted.pop()?.unmount());
  document.body.innerHTML = "";
});

function show(): HTMLElement {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  mounted.push(root);
  act(() => root.render(<ClaudeOrgGuide />));
  return host;
}
const boxes = (host: HTMLElement) => [...host.querySelectorAll<HTMLInputElement>("input[type=checkbox]")];

describe("Claude organisation guide", () => {
  it("lists every step, unticked, with a safe link to the Usage settings", () => {
    const host = show();
    expect(boxes(host)).toHaveLength(ORG_STEPS.length);
    expect(boxes(host).every((b) => !b.checked)).toBe(true);
    const link = [...host.querySelectorAll("a")].find((a) => a.textContent === "Open Usage settings")!;
    expect(link.getAttribute("href")).toBe(ORG_USAGE_URL);
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toContain("noopener");
    expect(host.textContent).toContain("cannot read or change them");
  });

  it("remembers ticks in this browser and ignores junk saved there", () => {
    const host = show();
    act(() => boxes(host)[2].click());
    expect(boxes(host)[2].checked).toBe(true);
    expect(JSON.parse(localStorage.getItem("ruflo-claude-org-guide")!)).toEqual([ORG_STEPS[2].id]);
    act(() => mounted.pop()?.unmount());
    document.body.innerHTML = "";

    localStorage.setItem("ruflo-claude-org-guide", JSON.stringify([ORG_STEPS[0].id, "nope", 7]));
    const again = show();
    expect(boxes(again).map((b) => b.checked)).toEqual(ORG_STEPS.map((_, i) => i === 0));
    act(() => boxes(again)[0].click());
    expect(boxes(again)[0].checked).toBe(false);
  });
});
