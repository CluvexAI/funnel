import { describe, expect, it } from "vitest";
import { formatCountdown, sanitizePatch, scheduledSlots, sessionStartAt, zonedTimeToEpoch, type Webinar } from "../shared";

const iso = (ms: number) => new Date(ms).toISOString();

function w(over: Partial<Webinar> = {}): Webinar {
  return {
    id: "w1", slug: "s", title: "T", youtubeUrl: "", presenterName: "", presenterTitle: "", theme: "midnight",
    scheduleMode: "fixed", scheduleTimes: ["19:00"], scheduleDays: [0, 1, 2, 3, 4, 5, 6], scheduleTz: "Asia/Kolkata",
    startsInMin: 5, videoLengthSec: 0, baseViewers: 0, requireRegistration: false, rewatchBlockMin: 0, scriptedChat: [],
    offer: { enabled: false, atSec: 0, durationSec: 0, headline: "", description: "", buttonLabel: "", buttonUrl: "" },
    status: "live", createdAt: 0, updatedAt: 0, ...over,
  } as Webinar;
}

describe("zonedTimeToEpoch", () => {
  it("converts wall-clock time in a zone to the right instant", () => {
    expect(iso(zonedTimeToEpoch(2026, 11, 5, 19, 0, "Asia/Kolkata"))).toBe("2026-11-05T13:30:00.000Z"); // UTC+5:30
    expect(iso(zonedTimeToEpoch(2026, 11, 5, 19, 0, "UTC"))).toBe("2026-11-05T19:00:00.000Z");
  });
  it("handles daylight-saving offsets", () => {
    expect(iso(zonedTimeToEpoch(2026, 7, 1, 9, 0, "America/New_York"))).toBe("2026-07-01T13:00:00.000Z"); // EDT = UTC-4
    expect(iso(zonedTimeToEpoch(2026, 12, 1, 9, 0, "America/New_York"))).toBe("2026-12-01T14:00:00.000Z"); // EST = UTC-5
  });
});

describe("fixed schedule: sessionStartAt", () => {
  const at = (s: string) => Date.parse(s);

  it("starts at the scheduled time — not 5 minutes after the visitor arrives", () => {
    const now = at("2026-11-05T09:00:00Z"); // 14:30 in Kolkata
    expect(iso(sessionStartAt(w(), now))).toBe("2026-11-05T13:30:00.000Z"); // today 19:00 IST
  });

  it("rolls to the next day once today's time has passed", () => {
    const now = at("2026-11-05T15:00:00Z"); // 20:30 IST, after 19:00
    expect(iso(sessionStartAt(w(), now))).toBe("2026-11-06T13:30:00.000Z");
  });

  it("picks the earliest upcoming of several times", () => {
    const now = at("2026-11-05T09:00:00Z"); // 14:30 IST
    expect(iso(sessionStartAt(w({ scheduleTimes: ["10:00", "16:00", "21:00"] }), now))).toBe("2026-11-05T10:30:00.000Z"); // 16:00 IST
  });

  it("only uses the chosen days", () => {
    const now = at("2026-11-05T09:00:00Z"); // Thursday
    const monOnly = sessionStartAt(w({ scheduleDays: [1] }), now);
    expect(iso(monOnly)).toBe("2026-11-09T13:30:00.000Z"); // next Monday
  });

  it("joins a session in progress when the video length is known", () => {
    const now = at("2026-11-05T14:00:00Z"); // 19:30 IST, 30 min into a 60-min session
    expect(iso(sessionStartAt(w({ videoLengthSec: 3600 }), now))).toBe("2026-11-05T13:30:00.000Z");
    // …but after it ended, the next day's session
    expect(iso(sessionStartAt(w({ videoLengthSec: 3600 }), at("2026-11-05T15:00:00Z")))).toBe("2026-11-06T13:30:00.000Z");
  });

  it("without a video length it waits for the next session instead of joining mid-way", () => {
    expect(iso(sessionStartAt(w({ videoLengthSec: 0 }), at("2026-11-05T14:00:00Z")))).toBe("2026-11-06T13:30:00.000Z");
  });

  it("falls back to the countdown when no usable times are set", () => {
    const now = at("2026-11-05T09:00:00Z");
    expect(sessionStartAt(w({ scheduleTimes: [] }), now)).toBe(now + 5 * 60_000);
  });
});

describe("instant mode is unchanged", () => {
  it("starts startsInMin after the visitor arrives", () => {
    const now = 1_000_000;
    expect(sessionStartAt(w({ scheduleMode: "instant", startsInMin: 7 }), now)).toBe(now + 7 * 60_000);
    expect(sessionStartAt(w({ scheduleMode: undefined, startsInMin: 5 }), now)).toBe(now + 300_000);
  });
});

describe("scheduledSlots / sanitizePatch / countdown", () => {
  it("lists slots ascending across a window of days", () => {
    const slots = scheduledSlots({ scheduleTimes: ["09:00", "19:00"], scheduleDays: [], scheduleTz: "UTC" }, Date.parse("2026-11-05T12:00:00Z"));
    expect(slots.length).toBeGreaterThan(10);
    expect([...slots].sort((a, b) => a - b)).toEqual(slots);
  });

  it("validates schedule fields from the client", () => {
    const p = sanitizePatch({ scheduleMode: "fixed", scheduleTimes: ["19:00", "7:5", "25:00", "09:30", "19:00"], scheduleDays: [1, 1, 9, -1, 3], scheduleTz: "Asia/Kolkata" });
    expect(p).toEqual({ scheduleMode: "fixed", scheduleTimes: ["09:30", "19:00"], scheduleDays: [1, 3], scheduleTz: "Asia/Kolkata" });
    expect(sanitizePatch({ scheduleTz: "Not/AZone", scheduleMode: "weekly" })).toEqual({});
  });

  it("formats long countdowns in days", () => {
    expect(formatCountdown(3 * 86400 + 4 * 3600 + 5 * 60)).toBe("3d 4h 05m");
    expect(formatCountdown(3725)).toBe("1:02:05");
    expect(formatCountdown(65)).toBe("01:05");
  });
});
