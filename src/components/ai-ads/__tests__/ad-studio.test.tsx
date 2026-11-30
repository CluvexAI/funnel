// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AdStudio, BuildingAd, type StudioValue } from "../ad-studio";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
afterEach(() => {
  if (root) act(() => root?.unmount());
  root = null;
  document.body.innerHTML = "";
});

const value = (over: Partial<StudioValue> = {}): StudioValue => ({
  adCopies: ["Glow up this week ☀️ Book your first spray tan.", "", ""],
  headlines: ["Spray Tans From ₹499", "Glow Studio Kolkata", ""],
  descriptions: ["Free consultation", "", ""],
  copyUsed: 0,
  cta: "Book now",
  image: { headline: "30% Off Spray Tans", subline: "Free consultation", badge: "This week only", theme: "sunrise", icon: "☀️" },
  upload: null,
  goal: "leads",
  locations: "Kolkata",
  ageMin: 25,
  ageMax: 55,
  utm: "",
  ...over,
});

function mount(v: StudioValue, extra: Partial<Parameters<typeof AdStudio>[0]> = {}) {
  const c = document.createElement("div");
  document.body.appendChild(c);
  const onChange = vi.fn();
  root = createRoot(c);
  act(() =>
    root!.render(
      <AdStudio
        title="Spray Tans From ₹499"
        value={v}
        onChange={onChange}
        platforms={{ meta: true, google: true }}
        businessName="Glow Studio"
        siteHost="glow.example"
        requiredSettings={<div>required-here</div>}
        launchLabel="Launch Facebook Ad"
        launchDisabled={false}
        launching={false}
        onBack={() => {}}
        onWizard={() => {}}
        onLaunch={() => {}}
        portal={false}
        {...extra}
      />,
    ),
  );
  return { c, onChange };
}

describe("Ad Studio", () => {
  it("shows the Facebook preview with the business, copy, image, headline and CTA, and the editor sections with counts", () => {
    const { c } = mount(value());
    expect(c.textContent).toContain("Facebook Ad Preview");
    expect(c.textContent).toContain("Glow Studio");
    expect(c.textContent).toContain("Sponsored");
    expect(c.querySelector<HTMLImageElement>("img[alt='Ad preview']")!.src).toContain("data:image/svg+xml");
    expect(c.textContent).toContain("Ad Copy 1/3");
    expect(c.textContent).toContain("Headlines 2/3");
    expect(c.textContent).toContain("Descriptions (Optional) 1/3");
    expect(c.textContent).toContain("Upload Media");
    expect(c.textContent).toContain("Call To Action");
    expect(c.textContent).toContain("Launch Facebook Ad");
  });

  it("edits flow out through onChange (headline, copy, CTA)", () => {
    const { c, onChange } = mount(value());
    const set = (el: HTMLInputElement | HTMLTextAreaElement, v: string) =>
      act(() => {
        const proto = el instanceof HTMLTextAreaElement ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
        Object.getOwnPropertyDescriptor(proto, "value")?.set?.call(el, v);
        el.dispatchEvent(new Event("input", { bubbles: true }));
      });
    set(c.querySelector<HTMLInputElement>("#ads-creative-headline-2")!, "Book Today");
    expect(onChange).toHaveBeenLastCalledWith({ headlines: ["Spray Tans From ₹499", "Glow Studio Kolkata", "Book Today"] });
    set(c.querySelector<HTMLTextAreaElement>("#ads-creative-text")!, "New copy");
    expect(onChange).toHaveBeenLastCalledWith({ adCopies: ["New copy", "", ""] });
    const cta = c.querySelector<HTMLSelectElement>("#ads-creative-cta")!;
    act(() => {
      Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, "value")?.set?.call(cta, "Call now");
      cta.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(onChange).toHaveBeenLastCalledWith({ cta: "Call now" });
  });

  it("clicking a box shows that copy / headline / description in the preview", () => {
    const v = value({
      adCopies: ["First copy text", "Second copy text", "Third copy text"],
      headlines: ["Headline One", "Headline Two", "Headline Three"],
      descriptions: ["Desc one", "Desc two", "Desc three"],
    });
    const { c } = mount(v);
    const preview = (id: string) => c.querySelector(`#${id}`)!.textContent;
    // starts on the first of each
    expect(preview("ads-preview-copy")).toContain("First copy text");
    expect(preview("ads-preview-headline")).toBe("Headline One");
    // open the headline + description sections, then click different boxes
    act(() => c.querySelector<HTMLButtonElement>("#ads-studio-sec-headlines")!.click());
    act(() => c.querySelector<HTMLButtonElement>("#ads-studio-sec-descriptions")!.click());
    act(() => c.querySelector<HTMLTextAreaElement>("#ads-creative-text-2")!.focus());
    expect(preview("ads-preview-copy")).toContain("Third copy text");
    act(() => c.querySelector<HTMLInputElement>("#ads-creative-headline-1")!.focus());
    expect(preview("ads-preview-headline")).toBe("Headline Two");
    act(() => c.querySelector<HTMLInputElement>("#ads-creative-description-2")!.focus());
    expect(preview("ads-preview-description")).toBe("Desc three");
    // the box being edited is outlined in the preview
    expect((c.querySelector("#ads-preview-description") as HTMLElement).style.outline).toContain("solid");
    expect((c.querySelector("#ads-preview-headline") as HTMLElement).style.outline).toBe("");
    // Google preview puts the clicked headline first
    act(() => c.querySelector<HTMLButtonElement>("button[aria-label='Preview Google']")!.click());
    expect(preview("ads-preview-description")).toMatch(/^Desc three/);
    act(() => c.querySelector<HTMLInputElement>("#ads-creative-headline-2")!.focus());
    expect(preview("ads-preview-headline")).toMatch(/^Headline Three \|/);
  });

  it("the settings tab holds targeting, objective, UTM and the required launch settings", () => {
    const { c } = mount(value());
    act(() => c.querySelector<HTMLButtonElement>("#ads-studio-tab-settings")!.click());
    expect(c.textContent).toContain("Default Settings");
    expect(c.textContent).toContain("Audience Targeting");
    expect(c.textContent).toContain("Campaign Objective");
    expect(c.textContent).toContain("UTM Parameters (Optional)");
    expect(c.textContent).toContain("required-here");
  });

  it("Google preview is text-only; the launch button follows disabled", () => {
    const { c } = mount(value(), { launchDisabled: true });
    act(() => c.querySelector<HTMLButtonElement>("button[aria-label='Preview Google']")!.click());
    expect(c.textContent).toContain("Google search ads are text-only");
    expect(c.querySelector<HTMLButtonElement>("#ads-instant-publish")!.disabled).toBe(true);
  });

  it("the building screen shows the waiting messages", () => {
    const c = document.createElement("div");
    document.body.appendChild(c);
    root = createRoot(c);
    act(() => root!.render(<BuildingAd phase={0} />));
    expect(c.textContent).toContain("Hang on! We're building your ad masterpiece…");
    act(() => root!.render(<BuildingAd phase={1} />));
    expect(c.textContent).toContain("Almost there… Optimizing your ad copy!");
  });

  it("by default it renders in a portal on <body> (so a dialog can't shrink it), and the close button goes back", () => {
    const c = document.createElement("div");
    document.body.appendChild(c);
    const onBack = vi.fn();
    root = createRoot(c);
    act(() => root!.render(
      <AdStudio title="T" value={value()} onChange={() => {}} platforms={{ meta: true, google: false }} businessName="" siteHost="x.example" requiredSettings={null}
        launchLabel="Launch" launchDisabled={false} launching={false} onBack={onBack} onWizard={() => {}} onLaunch={() => {}} />,
    ));
    const studio = document.querySelector("#ads-studio")!;
    expect(studio.parentElement).toBe(document.body);
    expect(c.querySelector("#ads-studio")).toBeNull();
    act(() => document.querySelector<HTMLButtonElement>("#ads-studio-close")!.click());
    expect(onBack).toHaveBeenCalledTimes(1);
  });
});
