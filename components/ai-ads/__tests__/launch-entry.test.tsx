// @vitest-environment jsdom
// Launch entries open the campaign wizard directly. The Facebook re-auth gate
// runs inside the wizard at Launch time (Meta plans only) — never as a door in
// front of the wizard. Google Ads campaign creation must not be blocked behind
// a Facebook popup before the wizard even appears.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import type { ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { AdsPortal } from "../portal";
import { AdsHub } from "../hub";
import { markOnboarded } from "../ad-manager-onboarding";
import { resetToSeed } from "../store";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mounted: Root[] = [];
let openSpy: ReturnType<typeof vi.fn>;

function mount(node: ReactNode): HTMLElement {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => root.render(node));
  mounted.push(root);
  return container;
}

beforeEach(() => {
  resetToSeed();
  markOnboarded(); // skip the first-open onboarding modal
  openSpy = vi.fn();
  vi.stubGlobal("open", openSpy); // any Facebook popup would land here
});
afterEach(() => {
  vi.unstubAllGlobals();
  while (mounted.length) {
    const root = mounted.pop();
    act(() => root?.unmount());
  }
  document.body.innerHTML = "";
});

describe("launch entry — campaign launch is the 3-step builder", () => {
  it("+ Launch campaign lands in the 3-step builder (not the 5-step wizard)", () => {
    const c = mount(<AdsPortal />);
    act(() => c.querySelector<HTMLButtonElement>("#ads-portal-launch")!.click());
    expect(c.querySelector("#ads-instant-niche-select")).toBeTruthy(); // Select Niche dropdown
    expect(c.querySelector("#ads-wizard-step-1")).toBeNull(); // not the wizard
    expect(openSpy).not.toHaveBeenCalled(); // no accounts.facebook.com popup
  });

  it("the hub's Launch campaign button opens the same 3-step launcher", () => {
    const onQuickLaunch = vi.fn();
    const c = mount(<AdsHub onLaunch={() => {}} onQuickLaunch={onQuickLaunch} />);
    act(() => c.querySelector<HTMLButtonElement>("#ads-launch-btn")!.click());
    expect(onQuickLaunch).toHaveBeenCalledTimes(1);
    expect(openSpy).not.toHaveBeenCalled();
  });

  it("preset cards stay on the advanced wizard path, passing their preset along", () => {
    const onLaunch = vi.fn();
    const c = mount(<AdsHub onLaunch={onLaunch} onQuickLaunch={() => {}} />);
    const preset = c.querySelector<HTMLButtonElement>('button[id^="ads-preset-"]')!;
    act(() => preset.click());
    expect(onLaunch).toHaveBeenCalledWith(preset.id.replace("ads-preset-", ""));
    expect(openSpy).not.toHaveBeenCalled();
  });
});
