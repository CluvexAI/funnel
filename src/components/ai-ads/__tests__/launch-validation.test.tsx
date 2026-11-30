// @vitest-environment jsdom
// Launch validation — a connected ad account must make the wizard launchable.
// A blank account selection reads as a blocking "Select an ad account" error and
// disables Launch, so fresh drafts preselect healthy connected accounts and
// toggling a platform on selects that platform's connected accounts.

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act } from "react";
import type { ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { LaunchWizard } from "../launch-wizard";
import { connectPlatform, resetToSeed } from "../store";
import { nicheAdDraft, nichePlanSeed } from "../niches";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mounted: Root[] = [];

function mount(node: ReactNode): HTMLElement {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => root.render(node));
  mounted.push(root);
  return container;
}

function connectGoogle() {
  connectPlatform({
    platform: "google",
    authType: "user_oauth",
    readOnly: false,
    displayName: "flakstalk@gmail.com",
    selected: [{ externalId: "1234567890", name: "flakstalk@gmail.com", currency: "INR" }],
  });
}

const wizard = () => mount(<LaunchWizard onDone={() => {}} onGoToHub={() => {}} />);

function openReview(c: HTMLElement) {
  act(() => c.querySelector<HTMLButtonElement>("#ads-wizard-step-5")!.click());
}

beforeEach(() => {
  resetToSeed();
});
afterEach(() => {
  while (mounted.length) {
    const root = mounted.pop();
    act(() => root?.unmount());
  }
  document.body.innerHTML = "";
});

describe("launch wizard — connected accounts keep validation launchable", () => {
  it("preselects the connected Meta accounts so Launch is not blocked", () => {
    const c = wizard();
    openReview(c);
    expect(c.textContent).not.toContain("Select an ad account");
    expect(c.querySelector<HTMLButtonElement>("#ads-launch-final")!.disabled).toBe(false);
  });

  it("toggling Google on selects its connected account — a Google launch is not blocked", () => {
    connectGoogle();
    const c = wizard();
    act(() => c.querySelector<HTMLButtonElement>("#ads-platform-meta")!.click()); // Meta off
    act(() => c.querySelector<HTMLButtonElement>("#ads-platform-google")!.click()); // Google on
    openReview(c);
    expect(c.textContent).not.toContain("Select an ad account");
    expect(c.querySelector<HTMLButtonElement>("#ads-launch-final")!.disabled).toBe(false);
  });

  it("auto-fills Google's hard requirements (keywords + 3 RSA headlines) — zero warnings", () => {
    connectGoogle();
    const c = wizard();
    act(() => c.querySelector<HTMLButtonElement>("#ads-platform-meta")!.click());
    act(() => c.querySelector<HTMLButtonElement>("#ads-platform-google")!.click());
    openReview(c);
    // the AI keyword ideas landed in the plan
    expect(c.textContent).toContain("lead generation services");
    // neither Google warning fires any more
    expect(c.textContent).not.toContain("need keywords");
    expect(c.textContent).not.toContain("3 headlines");
    expect(c.textContent).not.toContain("warning(s)");
  });

  it("still reports the error honestly when nothing is connected for a chosen platform", () => {
    const c = wizard();
    act(() => c.querySelector<HTMLButtonElement>("#ads-platform-google")!.click()); // Google on, no account
    openReview(c);
    expect(c.textContent).toContain("Select an ad account for Google");
    expect(c.querySelector<HTMLButtonElement>("#ads-launch-final")!.disabled).toBe(true);
  });

  it("an Instant Ad Builder niche seed pre-fills the wizard", () => {
    const seed = nichePlanSeed(nicheAdDraft("Tanning"));
    const c = mount(<LaunchWizard seedPlan={seed} onDone={() => {}} onGoToHub={() => {}} />);
    openReview(c);
    // the AI keywords and niche copy landed in the plan
    expect(c.textContent).toContain("tanning near me");
  });
});
