import { describe, expect, it } from "vitest";
import { parseRecovery } from "../demo-recover";

describe("what the AI may do on its own when a step fails", () => {
  it("accepts a small safe action, also when the model wraps it in words", () => {
    expect(parseRecovery('Sure: {"action":"click","target":"Accept all","reason":"cookie banner"}')).toEqual({ action: "click", target: "Accept all", reason: "cookie banner" });
    expect(parseRecovery('{"action":"scroll","value":"600"}')).toMatchObject({ action: "scroll", value: "600" });
    expect(parseRecovery('{"action":"press","value":"Escape"}')).toMatchObject({ action: "press", value: "Escape" });
    expect(parseRecovery('{"action":"wait","value":2000}')).toMatchObject({ action: "wait", value: "2000" });
    expect(parseRecovery('{"action":"giveup","reason":"nothing helps"}')).toMatchObject({ action: "giveup" });
  });
  it("refuses anything that could spend, delete, send or sign out", () => {
    for (const t of ["Delete account", "Pay now", "Buy", "Place order", "Checkout", "Subscribe", "Cancel subscription", "Upgrade plan", "Log out", "Sign out", "Confirm", "Send invite", "Share", "Download", "Deactivate"]) {
      expect(parseRecovery(JSON.stringify({ action: "click", target: t })), t).toBeNull();
    }
  });
  it("refuses typing, passwords, selectors, unknown keys and nonsense", () => {
    expect(parseRecovery('{"action":"type","target":"Email","value":"x"}')).toBeNull();
    expect(parseRecovery('{"action":"press","value":"Enter"}')).toBeNull();
    expect(parseRecovery('{"action":"click","target":"css:button.danger"}')).toBeNull();
    expect(parseRecovery('{"action":"click","target":""}')).toBeNull();
    expect(parseRecovery(`{"action":"click","target":"${"x".repeat(81)}"}`)).toBeNull();
    expect(parseRecovery('{"action":"scroll","value":"99999"}')).toBeNull();
    expect(parseRecovery('{"action":"wait","value":"60000"}')).toBeNull();
    expect(parseRecovery('{"action":"goto","value":"https://evil.com"}')).toBeNull();
    expect(parseRecovery("I would click the button")).toBeNull();
    expect(parseRecovery("")).toBeNull();
  });
});
