// @vitest-environment jsdom
// The in-app dialogs that replace the browser's confirm / prompt / alert boxes.
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DialogHost, alertDialog, confirmDialog, promptDialog } from "../dialogs";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let host: HTMLElement | null = null;
async function mount() {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => { root!.render(<DialogHost />); });
}
afterEach(async () => {
  await act(async () => { root?.unmount(); });
  host?.remove(); root = null; host = null;
  vi.restoreAllMocks();
});

const button = (name: string) => Array.from(document.querySelectorAll("button")).find((b) => b.textContent === name) as HTMLButtonElement | undefined;
const click = async (name: string) => { await act(async () => { button(name)!.click(); }); };
const dialog = () => document.querySelector('[role="dialog"], [role="alertdialog"]');
const key = async (el: Element, k: string) => { await act(async () => { el.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true })); }); };

describe("in-app dialogs", () => {
  it("fall back to the browser's own box when no host is mounted, so a caller never hangs", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    expect(await confirmDialog("Sure?")).toBe(true);
  });

  it("confirm shows a modal and resolves true on Confirm, false on Cancel and on Escape", async () => {
    const native = vi.spyOn(window, "confirm");
    await mount();
    let p!: Promise<boolean>;
    await act(async () => { p = confirmDialog("Replace this agent's rules?"); });
    expect(dialog()?.textContent).toContain("Replace this agent's rules?");
    await click("Confirm");
    expect(await p).toBe(true);
    await act(async () => { p = confirmDialog("Again?"); });
    await click("Cancel");
    expect(await p).toBe(false);
    await act(async () => { p = confirmDialog("Third?"); });
    await key(dialog()!, "Escape");
    expect(await p).toBe(false);
    expect(dialog()).toBeNull();
    expect(native).not.toHaveBeenCalled();
  });

  it("a risky confirmation starts on Cancel", async () => {
    await mount();
    await act(async () => { void confirmDialog("Delete everything?"); });
    expect(document.activeElement?.textContent).toBe("Cancel");
    await click("Cancel");
  });

  it("prompt returns the typed text, or null when cancelled", async () => {
    await mount();
    let p!: Promise<string | null>;
    await act(async () => { p = promptDialog("Name?", "Old"); });
    const input = document.querySelector("input") as HTMLInputElement;
    expect(input.value).toBe("Old");
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "New");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await key(input, "Enter");
    expect(await p).toBe("New");
    await act(async () => { p = promptDialog("Name?"); });
    await click("Cancel");
    expect(await p).toBeNull();
  });

  it("queues dialogs and shows them one at a time; alert has a single OK", async () => {
    await mount();
    let a!: Promise<void>, b!: Promise<boolean>;
    await act(async () => { a = alertDialog("Saved."); b = confirmDialog("Next?"); });
    expect(document.querySelectorAll('[role="alertdialog"]')).toHaveLength(1);
    expect(button("Cancel")).toBeUndefined();
    await click("OK");
    await a;
    expect(dialog()?.textContent).toContain("Next?");
    await click("Confirm");
    expect(await b).toBe(true);
  });
});
