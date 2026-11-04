// @vitest-environment jsdom
// Google connect panel — the post-sign-in popup: "Select a Google ads account"
// with the help link and a single dropdown of the live ListAccessibleCustomers
// accounts. Only confirming commits the connection.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import type { ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { GoogleConnectPanel, type GoogleConnectSummary } from "../google-connect-panel";
import { sessionFromOutcome, type GoogleAuthSession } from "../google-auth";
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

const session: GoogleAuthSession = {
  googleUser: { id: "sub-1", email: "flakstalk@gmail.com", name: "Flak Stalk", pictureUrl: "" },
  customers: [
    {
      customerId: "1234567890",
      descriptiveName: "flakstalk@gmail.com",
      currencyCode: "INR",
      timeZone: "Asia/Kolkata",
    },
    {
      customerId: "0987654321",
      descriptiveName: "Cluvex Ads",
      currencyCode: "INR",
      timeZone: "Asia/Kolkata",
    },
  ],
};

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

const panel = (over: Partial<{ onConnected: (s: GoogleConnectSummary) => void; onClose: () => void }> = {}) =>
  mount(
    <GoogleConnectPanel
      session={session}
      onClose={over.onClose ?? (() => {})}
      onConnected={over.onConnected ?? (() => {})}
    />,
  );

describe("Google connect panel — Select a Google ads account popup", () => {
  it("shows the spec heading, the dropdown and the create-account help link", () => {
    const c = panel();
    expect(c.textContent).toContain("Select a Google ads account");
    const select = c.querySelector<HTMLButtonElement>("#ads-google-account-select")!;
    expect(select).toBeTruthy();
    expect(select.getAttribute("aria-haspopup")).toBe("listbox");
    const help = c.querySelector<HTMLAnchorElement>('a[href="https://support.google.com/google-ads/answer/6365055"]')!;
    expect(help).toBeTruthy();
    expect(help.textContent).toContain("How to create a Google ads account?");
  });

  it("lists every discovered Google Ads account in the dropdown", () => {
    const c = panel();
    act(() => c.querySelector<HTMLButtonElement>("#ads-google-account-select")!.click());
    const listbox = c.querySelector("#ads-google-account-listbox")!;
    expect(listbox).toBeTruthy();
    const options = listbox.querySelectorAll<HTMLButtonElement>('button[id^="ads-google-account-option-"]');
    expect(options).toHaveLength(2);
    expect(listbox.textContent).toContain("flakstalk@gmail.com");
    expect(listbox.textContent).toContain("123-456-7890");
    expect(listbox.textContent).toContain("Cluvex Ads");
    expect(listbox.textContent).toContain("098-765-4321");
  });

  it("commits only the selected account on Connect", () => {
    const onConnected = vi.fn();
    const c = panel({ onConnected });
    act(() => c.querySelector<HTMLButtonElement>("#ads-google-account-select")!.click());
    act(() => c.querySelector<HTMLButtonElement>("#ads-google-account-option-0987654321")!.click());
    // the collapsed dropdown now shows the picked account
    expect(c.querySelector("#ads-google-account-select")!.textContent).toContain("Cluvex Ads");
    act(() => c.querySelector<HTMLButtonElement>("#ads-google-connect-confirm")!.click());
    expect(onConnected).toHaveBeenCalledTimes(1);
    const summary = onConnected.mock.calls[0][0] as GoogleConnectSummary;
    expect(summary.email).toBe("flakstalk@gmail.com");
    expect(summary.accountNames).toEqual(["Cluvex Ads"]);
    expect(summary.storeAccountIds).toHaveLength(1);
  });

  it("defaults to the first account and keeps Connect enabled", () => {
    const c = panel();
    expect(c.querySelector("#ads-google-account-select")!.textContent).toContain("flakstalk@gmail.com");
    expect(c.querySelector<HTMLButtonElement>("#ads-google-connect-confirm")!.disabled).toBe(false);
  });

  it("Cancel closes without committing", () => {
    const onConnected = vi.fn();
    const onClose = vi.fn();
    const c = panel({ onConnected, onClose });
    const cancel = [...c.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent === "Cancel")!;
    act(() => cancel.click());
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onConnected).not.toHaveBeenCalled();
  });

  it("still opens the chooser when discovery found no accounts — with an honest empty state", () => {
    const c = mount(
      <GoogleConnectPanel
        session={{
          googleUser: session.googleUser,
          customers: [],
          customersError: "Google Ads API rejected the request (developer token).",
        }}
        onClose={() => {}}
        onConnected={() => {}}
      />,
    );
    expect(c.textContent).toContain("Select a Google ads account");
    // the help link is offered as the way out
    expect(c.querySelector('a[href="https://support.google.com/google-ads/answer/6365055"]')).toBeTruthy();
    act(() => c.querySelector<HTMLButtonElement>("#ads-google-account-select")!.click());
    expect(c.querySelector("#ads-google-account-empty")!.textContent).toContain("No Google Ads account is accessible");
    // the discovery failure is surfaced, and nothing can be connected blindly
    expect(c.textContent).toContain("Account discovery failed:");
    expect(c.querySelector<HTMLButtonElement>("#ads-google-connect-confirm")!.disabled).toBe(true);
  });
});

describe("sessionFromOutcome — the chooser always follows a successful sign-in", () => {
  const googleUser = { id: "sub-1", email: "flakstalk@gmail.com", name: "Flak Stalk", pictureUrl: "" };

  it("returns a session even when the account list is empty", () => {
    const res = sessionFromOutcome({ ok: true, googleUser, customers: [], customersError: "list failed" });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.session.googleUser).toEqual(googleUser);
      expect(res.session.customers).toEqual([]);
      expect(res.session.customersError).toBe("list failed");
    }
  });

  it("keeps surfacing real sign-in failures", () => {
    const res = sessionFromOutcome({ ok: false, code: "popup_closed", reason: "closed early" });
    expect(res).toEqual({ ok: false, reason: "closed early" });
  });
});
