// @vitest-environment jsdom
// Widget Marketplace (plan §5.3) — catalog and install state.
import { describe, expect, it } from "vitest";
import { appByKey, loadInstalls, MARKETPLACE_APPS, MARKETPLACE_AUTHOR, saveInstalls, toggleInstall } from "../marketplace";

describe("widget marketplace (plan §5.3)", () => {
  it("lists marketplace apps with pricing and author", () => {
    expect(MARKETPLACE_APPS.length).toBeGreaterThan(3);
    for (const app of MARKETPLACE_APPS) {
      expect(app.name, app.key).toBeTruthy();
      expect(app.description, app.key).toBeTruthy();
      expect(["Paid", "Free"]).toContain(app.price);
    }
    expect(MARKETPLACE_AUTHOR).toContain("All The Apps");
    expect(appByKey("whatsapp-widget")?.name).toBe("WhatsAppWidget");
    expect(appByKey("nope")).toBeUndefined();
  });

  it("toggles installs purely", () => {
    let installed: string[] = [];
    installed = toggleInstall(installed, "announcement-bar");
    expect(installed).toEqual(["announcement-bar"]);
    installed = toggleInstall(installed, "countdown-pro");
    expect(installed).toEqual(["announcement-bar", "countdown-pro"]);
    installed = toggleInstall(installed, "announcement-bar");
    expect(installed).toEqual(["countdown-pro"]);
  });

  it("persists installs and drops unknown keys on load", () => {
    window.localStorage.setItem("cluvex:widget-installs", JSON.stringify(["whatsapp-widget", "bogus-app"]));
    expect(loadInstalls()).toEqual(["whatsapp-widget"]);

    saveInstalls(["countdown-pro"]);
    expect(loadInstalls()).toEqual(["countdown-pro"]);

    window.localStorage.setItem("cluvex:widget-installs", "{not json");
    expect(loadInstalls()).toEqual([]);
  });
});
