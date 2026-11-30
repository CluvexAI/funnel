import { describe, expect, it } from "vitest";
import { applyQuietHours, timingPreview, validatePlaybook } from "../playbook-validation";
import type { AgentConfig, PlaybookStep } from "../types";

const config = (over: Partial<AgentConfig> = {}) =>
  ({
    optOut: { keywords: ["STOP", "UNSUBSCRIBE"], autoReply: "You are opted out." },
    bannedClaims: ["my extra claim"],
    quietHours: { enabled: true, start: "09:00", end: "18:00" },
    speed: "real",
    tools: { calendar: false, payment: false },
    ...over,
  }) as unknown as AgentConfig;

const step = (over: Partial<PlaybookStep> = {}): PlaybookStep => ({
  id: "step_1",
  agentConfigId: "agent_1",
  order: 0,
  channel: "sms",
  label: "Intro",
  delaySeconds: 600,
  body: "Hi {first_name}, quick follow-up. Reply STOP to opt out.",
  condition: "always",
  enabled: true,
  ...over,
});

describe("quiet hours (R9)", () => {
  it("keeps a timestamp that is already inside the window", () => {
    const inside = new Date(2026, 9, 26, 10, 30);
    expect(applyQuietHours(inside, { enabled: true, start: "09:00", end: "18:00" }).getTime()).toBe(inside.getTime());
  });

  it("pushes an evening send to the next morning", () => {
    const after = applyQuietHours(new Date(2026, 9, 26, 20, 45), { enabled: true, start: "09:00", end: "18:00" });
    expect(after.getDate()).toBe(27);
    expect(after.getHours()).toBe(9);
    expect(after.getMinutes()).toBe(0);
  });

  it("pushes an early-morning send to the same morning's start", () => {
    const early = applyQuietHours(new Date(2026, 9, 26, 6, 15), { enabled: true, start: "09:00", end: "18:00" });
    expect(early.getDate()).toBe(26);
    expect(early.getHours()).toBe(9);
  });

  it("handles an overnight window (22:00 → 06:00)", () => {
    const night = { enabled: true, start: "22:00", end: "06:00" };
    const at2330 = new Date(2026, 9, 26, 23, 30);
    expect(applyQuietHours(at2330, night).getTime()).toBe(at2330.getTime());
    const at0700 = applyQuietHours(new Date(2026, 9, 26, 7, 0), night);
    expect(at0700.getHours()).toBe(22);
  });

  it("is a no-op when disabled", () => {
    const at = new Date(2026, 9, 26, 3, 0);
    expect(applyQuietHours(at, { enabled: false, start: "09:00", end: "18:00" }).getTime()).toBe(at.getTime());
  });
});

describe("timing preview (A4)", () => {
  it("stacks enabled steps and marks quiet-hour shifts", () => {
    const rows = timingPreview(
      [
        step({ id: "a", order: 0, delaySeconds: 60 }),
        step({ id: "b", order: 1, delaySeconds: 60, enabled: false }),
        step({ id: "c", order: 2, delaySeconds: 60 }),
      ],
      config({ quietHours: { enabled: true, start: "00:00", end: "00:00" } }),
    );
    expect(rows).toHaveLength(2);
    expect(rows[0].order).toBe(0);
    expect(rows[1].order).toBe(2);
  });
});

describe("playbook validation (A4)", () => {
  it("passes a compliant step", () => {
    expect(validatePlaybook([step()], config())).toEqual([]);
  });

  it("blocks an empty message body", () => {
    const issues = validatePlaybook([step({ body: "   " })], config());
    expect(issues.some((i) => i.severity === "blocker" && /empty/i.test(i.message))).toBe(true);
  });

  it("blocks a banned claim in the body", () => {
    const seeded = validatePlaybook([step({ body: "This will bring you guaranteed income." })], config());
    expect(seeded.some((i) => i.severity === "blocker" && /banned claim/i.test(i.message))).toBe(true);

    const custom = validatePlaybook([step({ body: "Trust my claim: my extra claim." })], config());
    expect(custom.some((i) => i.severity === "blocker" && /my extra claim/.test(i.message))).toBe(true);
  });

  it("warns when an SMS body has no opt-out wording", () => {
    const issues = validatePlaybook([step({ body: "Hi {first_name}, just checking in." })], config());
    expect(issues.some((i) => i.severity === "warning" && /opt-out/i.test(i.message))).toBe(true);
  });

  it("warns about tool dependencies that are not connected", () => {
    const link = validatePlaybook([step({ body: "Pay here: {link}" })], config());
    expect(link.some((i) => /Payments tool/.test(i.message))).toBe(true);

    const calendar = validatePlaybook([step({ channel: "task", body: "Book it: {calendar}" })], config());
    expect(calendar.some((i) => /Calendar tool/.test(i.message))).toBe(true);
  });

  it("blocks negative delays and warns on very long ones", () => {
    const negative = validatePlaybook([step({ delaySeconds: -30 })], config());
    expect(negative.some((i) => i.severity === "blocker" && /negative/i.test(i.message))).toBe(true);

    const slow = validatePlaybook([step({ delaySeconds: 30 * 86_400 })], config());
    expect(slow.some((i) => /longer than 14 days/.test(i.message))).toBe(true);
  });

  it("ignores disabled steps", () => {
    expect(validatePlaybook([step({ body: "", enabled: false })], config())).toEqual([]);
  });
});
