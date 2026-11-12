import { describe, expect, it } from "vitest";
import {
  activeOffer,
  defaultOffer,
  formatDuration,
  parseDuration,
  parseYouTubeId,
  sanitizePatch,
  slugify,
  viewersAt,
  visibleScripted,
} from "../shared";

describe("parseYouTubeId", () => {
  it("handles the common URL shapes", () => {
    expect(parseYouTubeId("https://www.youtube.com/watch?v=dQw4w9WgXcQ")).toBe("dQw4w9WgXcQ");
    expect(parseYouTubeId("https://www.youtube.com/watch?feature=share&v=dQw4w9WgXcQ")).toBe("dQw4w9WgXcQ");
    expect(parseYouTubeId("https://youtu.be/dQw4w9WgXcQ?t=4")).toBe("dQw4w9WgXcQ");
    expect(parseYouTubeId("https://www.youtube.com/embed/dQw4w9WgXcQ")).toBe("dQw4w9WgXcQ");
    expect(parseYouTubeId("https://www.youtube.com/live/dQw4w9WgXcQ")).toBe("dQw4w9WgXcQ");
  });
  it("rejects non-YouTube input", () => {
    expect(parseYouTubeId("")).toBeNull();
    expect(parseYouTubeId("https://vimeo.com/12345")).toBeNull();
  });
});

describe("durations", () => {
  it("parses mm:ss, h:mm:ss and bare minutes", () => {
    expect(parseDuration("1:30")).toBe(90);
    expect(parseDuration("1:02:03")).toBe(3723);
    expect(parseDuration("45")).toBe(2700);
    expect(parseDuration("0:00")).toBe(0);
  });
  it("rejects invalid input", () => {
    expect(parseDuration("abc")).toBeNull();
    expect(parseDuration("1:75")).toBeNull();
    expect(parseDuration("")).toBeNull();
  });
  it("formats", () => {
    expect(formatDuration(0)).toBe("0:00");
    expect(formatDuration(75)).toBe("1:15");
    expect(formatDuration(3723)).toBe("1:02:03");
  });
});

describe("timeline", () => {
  const chat = [
    { id: "b", atSec: 30, name: "B", text: "second" },
    { id: "a", atSec: 10, name: "A", text: "first" },
  ];
  it("reveals scripted chat in time order", () => {
    expect(visibleScripted(chat, 5)).toHaveLength(0);
    expect(visibleScripted(chat, 10).map((m) => m.id)).toEqual(["a"]);
    expect(visibleScripted(chat, 99).map((m) => m.id)).toEqual(["a", "b"]);
  });
  it("shows the offer only inside its window", () => {
    const offer = { ...defaultOffer(), enabled: true, atSec: 60, durationSec: 30 };
    expect(activeOffer(offer, 59)).toBeNull();
    expect(activeOffer(offer, 60)).not.toBeNull();
    expect(activeOffer(offer, 90)).toBeNull();
    expect(activeOffer({ ...offer, durationSec: 0 }, 99999)).not.toBeNull();
    expect(activeOffer({ ...offer, enabled: false }, 70)).toBeNull();
  });
  it("keeps viewer counts positive and near the base", () => {
    for (const t of [0, 5, 60, 600]) expect(viewersAt(200, t)).toBeGreaterThan(0);
    expect(viewersAt(0, 0)).toBeGreaterThan(0);
  });
});

describe("sanitizePatch", () => {
  it("drops unknown keys and clamps numbers", () => {
    const p = sanitizePatch({ evil: 1, baseViewers: -5, startsInMin: 99999999, theme: "nope", status: "live" });
    expect(p).toEqual({ baseViewers: 0, startsInMin: 10080, status: "live" });
  });
  it("rejects non-http offer links", () => {
    const p = sanitizePatch({ offer: { ...defaultOffer(), buttonUrl: "javascript:alert(1)" } });
    expect(p.offer?.buttonUrl).toBe("");
    expect(sanitizePatch({ offer: { ...defaultOffer(), buttonUrl: "https://x.com/a" } }).offer?.buttonUrl).toBe("https://x.com/a");
  });
  it("drops empty scripted messages and normalises slugs", () => {
    const p = sanitizePatch({ scriptedChat: [{ id: "1", atSec: 3, name: "", text: "hi" }, { id: "2", atSec: 1, name: "x", text: "  " }], slug: " My Webinar!! " });
    expect(p.scriptedChat).toHaveLength(1);
    expect(p.scriptedChat?.[0].name).toBe("Guest");
    expect(p.slug).toBe("my-webinar");
    expect(slugify("--a  b--")).toBe("a-b");
  });
});
