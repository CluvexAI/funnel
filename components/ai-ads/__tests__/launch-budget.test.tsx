// @vitest-environment jsdom
// Launch wizard — the budget is editable inline under ESTIMATED RESULTS / DAY: the
// daily budget and the monthly spend cap write to plan.budget.daily (×30 / ÷30) and
// every estimate in the rail recomputes from the new value.

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act } from "react";
import type { ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { LaunchWizard } from "../launch-wizard";
import { resetToSeed } from "../store";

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

function setInput(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
  act(() => {
    setter?.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

/** Commit an inline budget input — React's onBlur fires on native focusout. */
function commitBlur(input: HTMLInputElement) {
  act(() => input.dispatchEvent(new FocusEvent("focusout", { bubbles: true })));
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

const wizard = () => mount(<LaunchWizard onDone={() => {}} onGoToHub={() => {}} />);

function budgetInputs(c: HTMLElement) {
  const daily = c.querySelector<HTMLInputElement>("#ads-wizard-daily-budget")!;
  const monthly = c.querySelector<HTMLInputElement>("#ads-wizard-monthly-budget")!;
  return { daily, monthly };
}

describe("launch wizard — editable budget in ESTIMATED RESULTS / DAY", () => {
  it("shows daily budget and monthly cap as editable inputs, consistent with the plan", () => {
    const c = wizard();
    const { daily, monthly } = budgetInputs(c);
    expect(daily).toBeTruthy();
    expect(monthly).toBeTruthy();
    expect(Number(monthly.value)).toBe(Number(daily.value) * 30);
  });

  it("committing the monthly cap sets the daily budget at ÷30", () => {
    const c = wizard();
    const { daily, monthly } = budgetInputs(c);
    setInput(monthly, "30000");
    commitBlur(monthly);
    expect(daily.value).toBe("1000");
    expect(monthly.value).toBe("30000");
  });

  it("committing the daily budget re-derives the monthly cap at ×30", () => {
    const c = wizard();
    const { daily, monthly } = budgetInputs(c);
    setInput(daily, "1200");
    commitBlur(daily);
    expect(daily.value).toBe("1200");
    expect(monthly.value).toBe("36000");
  });

  it("recomputes the estimated results from the new budget", () => {
    const c = wizard();
    const before = c.textContent ?? "";
    const { daily } = budgetInputs(c);
    setInput(daily, "6000");
    commitBlur(daily);
    expect(c.textContent).not.toBe(before); // reach/impressions/clicks/leads rows rescaled
  });

  it("ignores non-numeric input instead of corrupting the budget", () => {
    const c = wizard();
    const { daily, monthly } = budgetInputs(c);
    const beforeDaily = daily.value;
    const beforeMonthly = monthly.value;
    setInput(monthly, "abc");
    commitBlur(monthly);
    expect(daily.value).toBe(beforeDaily);
    expect(monthly.value).toBe(beforeMonthly);
    setInput(daily, "12.x");
    commitBlur(daily);
    expect(daily.value).toBe("12"); // digits kept, junk stripped
  });

  it("Escape reverts an in-progress edit without touching the budget", () => {
    const c = wizard();
    const { daily, monthly } = budgetInputs(c);
    const before = daily.value;
    setInput(monthly, "1");
    act(() => monthly.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
    expect(daily.value).toBe(before);
    expect(monthly.value).toBe(String(Number(before) * 30));
  });
});

describe("launch wizard — quick amount controls (chips + stepper)", () => {
  const chip = (c: HTMLElement, v: number) => c.querySelector<HTMLButtonElement>(`#ads-wizard-chip-${v}`)!;
  const plus = (c: HTMLElement) => c.querySelector<HTMLButtonElement>("#ads-wizard-budget-plus")!;
  const minus = (c: HTMLElement) => c.querySelector<HTMLButtonElement>("#ads-wizard-budget-minus")!;

  it("a preset chip sets the daily budget instantly (no typing) and re-derives the monthly cap", () => {
    const c = wizard();
    const { daily, monthly } = budgetInputs(c);
    act(() => chip(c, 1000).click());
    expect(daily.value).toBe("1000");
    expect(monthly.value).toBe("30000");
  });

  it("chip clicks rescale the estimated results above", () => {
    const c = wizard();
    const before = c.textContent ?? "";
    act(() => chip(c, 2000).click());
    expect(c.textContent).not.toBe(before);
  });

  it("the stepper nudges the daily budget by ₹100", () => {
    const c = wizard();
    const { daily } = budgetInputs(c);
    act(() => plus(c).click());
    expect(daily.value).toBe("600");
    act(() => minus(c).click());
    act(() => minus(c).click());
    expect(daily.value).toBe("400");
  });

  it("the stepper never steps past the ₹100 floor or the guardrail cap", () => {
    const c = wizard();
    const { daily } = budgetInputs(c);
    for (let i = 0; i < 5; i++) act(() => minus(c).click());
    expect(daily.value).toBe("100"); // floor
    for (let i = 0; i < 60; i++) act(() => plus(c).click());
    expect(daily.value).toBe("5000"); // guardrail cap (seed)
  });

  it("marks the matching chip as the active amount", () => {
    const c = wizard();
    expect(chip(c, 500).getAttribute("aria-pressed")).toBe("true"); // seed default
    act(() => chip(c, 250).click());
    expect(chip(c, 250).getAttribute("aria-pressed")).toBe("true");
    expect(chip(c, 500).getAttribute("aria-pressed")).toBe("false");
    // While a manual edit is in progress, no chip claims to be the amount.
    const { daily } = budgetInputs(c);
    setInput(daily, "333");
    expect(chip(c, 250).getAttribute("aria-pressed")).toBe("false");
  });
});
