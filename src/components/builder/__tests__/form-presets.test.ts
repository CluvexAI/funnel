// Form type presets (Forms, Surveys And Quizzes library).
import { describe, expect, it } from "vitest";
import { buildFormPreset, FORM_PRESETS } from "../form-presets";
import { childrenOf, createSection, propsOf } from "../model";
import { dropCheck } from "../dnd";

describe("form presets (Forms, Surveys And Quizzes)", () => {
  it("ships the seven form types with copy and buttons", () => {
    expect(FORM_PRESETS.map((p) => p.name)).toEqual([
      "Application Form",
      "Contact Form",
      "Donation Form",
      "Order Form",
      "Registration Form",
      "Request Form",
      "Subscribe Form",
    ]);
    const keys = new Set(FORM_PRESETS.map((p) => p.key));
    expect(keys.size).toBe(FORM_PRESETS.length);
    for (const preset of FORM_PRESETS) {
      expect(propsOf(buildFormPreset(preset.key)!).title, preset.key).toBeTruthy();
    }
  });

  it("builds pre-filled form elements", () => {
    const contact = buildFormPreset("contact")!;
    expect(contact.type).toBe("form");
    expect(propsOf(contact).title).toBe("Contact us");
    expect(propsOf(contact).buttonText).toBe("Send message");
    expect(propsOf(contact).consentEnabled).toBe(true);

    const order = buildFormPreset("order")!;
    expect(order.type).toBe("orderForm");
    expect(propsOf(order).showAddress).toBe(true);

    const subscribe = buildFormPreset("subscribe")!;
    expect(subscribe.type).toBe("subscribe");
    expect(propsOf(subscribe).buttonText).toBe("Subscribe");

    expect(buildFormPreset("nope")).toBeNull();
  });

  it("places preset forms like any element", () => {
    const section = createSection(1);
    const column = childrenOf(childrenOf(section)[0])[0];
    expect(dropCheck([section], "form:donation", column).ok).toBe(true);
    expect(dropCheck([section], "form:donation", null)).toEqual({ ok: true, wrap: "section" });
  });
});
