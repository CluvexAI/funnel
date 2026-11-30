// @vitest-environment jsdom
// Datasets & Pixel — creating a dataset must let the user pick a Goal type (Lead event /
// Funnel event / Instagram DM) and record it with the created dataset, after Facebook
// accepts the create (Meta-first).

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import type { ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { DatasetsView } from "../datasets";
import { getAdsState, resetToSeed, setDatasetGoal } from "../store";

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

function setValue(el: HTMLInputElement | HTMLSelectElement, value: string) {
  const proto = el instanceof HTMLSelectElement ? window.HTMLSelectElement.prototype : window.HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
  const event = el instanceof HTMLSelectElement ? "change" : "input";
  act(() => {
    setter?.call(el, value);
    el.dispatchEvent(new Event(event, { bubbles: true }));
  });
}

beforeEach(() => {
  resetToSeed();
});
afterEach(() => {
  vi.unstubAllGlobals();
  while (mounted.length) {
    const root = mounted.pop();
    act(() => root?.unmount());
  }
  document.body.innerHTML = "";
});

describe("setDatasetGoal", () => {
  it("records the goal type per dataset id", () => {
    setDatasetGoal("42", "instagram_dm");
    setDatasetGoal("43", "lead");
    setDatasetGoal("42", "funnel");
    expect(getAdsState().datasetGoals).toEqual({ "42": "funnel", "43": "lead" });
  });
});

describe("Create new dataset — Goal type", () => {
  it("offers the three goal types and stores the picked one with the created dataset", async () => {
    const posted: { accountId?: string; name?: string }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
        if (init?.method === "POST") {
          posted.push(JSON.parse(String(init.body)));
          return new Response(JSON.stringify({ ok: true, id: "42", name: "My dataset" }), { status: 200 });
        }
        return new Response(JSON.stringify({ datasets: [] }), { status: 200 });
      }),
    );

    mount(<DatasetsView />);
    await act(async () => {
      (document.body.querySelector<HTMLButtonElement>("#ads-dataset-create") as HTMLButtonElement).click();
      await Promise.resolve();
    });

    const goalSelect = document.body.querySelector<HTMLSelectElement>("#ads-dataset-goal");
    expect(goalSelect).toBeTruthy();
    expect(
      Array.from(goalSelect!.options).map((o) => o.textContent),
    ).toEqual(["Lead event", "Funnel event", "Instagram DM"]);

    setValue(goalSelect!, "instagram_dm");
    setValue(document.body.querySelector<HTMLInputElement>("#ads-dataset-name")!, "My dataset");
    await act(async () => {
      (document.body.querySelector<HTMLButtonElement>("#ads-dataset-create-submit") as HTMLButtonElement).click();
      await new Promise((r) => setTimeout(r, 0));
    });

    // Meta accepted → the goal is recorded against the created dataset id
    expect(posted[0]?.name).toBe("My dataset");
    expect(getAdsState().datasetGoals?.["42"]).toBe("instagram_dm");
  });

  it("does not record a goal when Facebook rejects the create", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_input: string | URL | Request, init?: RequestInit) => {
        if (init?.method === "POST") {
          return new Response(JSON.stringify({ error: "(#6200) A pixel already exists for this account" }), { status: 502 });
        }
        return new Response(JSON.stringify({ datasets: [] }), { status: 200 });
      }),
    );

    mount(<DatasetsView />);
    await act(async () => {
      (document.body.querySelector<HTMLButtonElement>("#ads-dataset-create") as HTMLButtonElement).click();
      await Promise.resolve();
    });
    setValue(document.body.querySelector<HTMLInputElement>("#ads-dataset-name")!, "Dup");
    await act(async () => {
      (document.body.querySelector<HTMLButtonElement>("#ads-dataset-create-submit") as HTMLButtonElement).click();
      await new Promise((r) => setTimeout(r, 0));
    });

    expect(getAdsState().datasetGoals).toEqual({});
  });
});
