// @vitest-environment jsdom
import { act, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GlobalStylesPanel } from "../global-styles-panel";
import { LayersPanel } from "../layers-panel";
import { createElementNode, createSection, type ContainerNode, type GlobalStyles } from "../model";
import { globalCss } from "../styles";
import { readableOn } from "../theme";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const global: GlobalStyles = { accent: "#06B6D4", pageBg: "#FFFFFF", text: "#0F172A", muted: "#475569", font: "Inter, sans-serif", radius: "12px", buttonBg: "#2563EB", buttonText: "#FFFFFF" };
let root: Root | null = null;
const mount = (node: ReactElement) => {
  const host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  act(() => root!.render(node));
  return host;
};
const click = (el: Element | null | undefined) => act(() => { (el as HTMLElement).click(); });
afterEach(() => { act(() => root?.unmount()); document.body.innerHTML = ""; root = null; });

describe("site colours", () => {
  it("writes the optional colours only when set, and strips CSS punctuation", () => {
    expect(globalCss(global)).not.toContain("--surface");
    expect(globalCss({ ...global, surface: "#EEE;}body{display:none" })).toContain("--surface:#EEEbodydisplay:none;");
    expect(readableOn("#0B1020")).toBe("#FFFFFF");
    expect(readableOn("#FFFFFF")).toBe("#0F172A");
  });

  it("switches the foundation and resets to the default scheme", () => {
    const onChange = vi.fn();
    const host = mount(<GlobalStylesPanel global={global} onChange={onChange} />);
    const button = (text: string) => [...host.querySelectorAll("button")].find((b) => b.textContent?.trim() === text);
    click(button("dark"));
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ scheme: "dark", pageBg: "#0B1020", text: "#F4F6FB" }));
    click(button("Reset to default"));
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ scheme: "auto", pageBg: "#FFFFFF", buttonBg: "#2563EB" }));
  });
});

describe("layers", () => {
  it("lists layers top to bottom and hides one", () => {
    const first = createSection(1);
    ((first.children[0] as ContainerNode).children[0] as ContainerNode).children = [createElementNode("headline", { text: "Top" })];
    const onToggle = vi.fn();
    const host = mount(<LayersPanel tree={[first, createSection(1)]} device="desktop" selectedId={null} onSelect={() => undefined} onToggleHidden={onToggle} />);
    const names = [...host.querySelectorAll('[role="treeitem"]')].map((r) => r.textContent);
    expect(names.slice(0, 5)).toEqual(["⌄Box", "⌄Div", "⌄Div", "Heading", "⌄Box"]);
    click(host.querySelector('[aria-label="Hide Heading on desktop"]'));
    expect(onToggle).toHaveBeenCalledTimes(1);
  });
});
