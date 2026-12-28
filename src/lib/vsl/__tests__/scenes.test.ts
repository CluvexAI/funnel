import { describe, expect, it } from "vitest";
import { ANCHOR_PLAN, ANCHOR_PROPOSAL, ANCHOR_SCORE } from "../anchors";
import { anchorsNeeded, chargedMinutes, pickShot, planScenes } from "../scenes";
import { splitForSpeech, voiceIdOf } from "../voice";
import { motionArgs, concatAudioArgs } from "../compose";
import { reportUrl, renderOrigin } from "../capture";
import type { Offer } from "../offers";
import type { VslScript } from "../script";

const offer = { id: "off_1", name: "Plan", promise: "", solves: ["gmb"], howItWorks: "We do it.", benefits: [{ id: "ben_1", text: "A thing" }], price: "", bookingUrl: "", createdAt: 1, updatedAt: 1 } as Offer;
const seg = (n: number, offerId: string | null, solution = "We fix it.") => ({ id: `seg_${n}`, issueId: `local-${n}`, anchor: `finding-local-${n}`, severity: "warning" as const, title: "t", problem: `Problem ${n}.`, impact: "It hurts.", solution, benefits: offerId ? "You get a thing." : "", offerId, benefitIds: [], narration: "", seconds: 10 });
const script = (segments: ReturnType<typeof seg>[]): VslScript => ({ intro: "Hello.", overview: "Overview.", segments, closing: "Bye.", offerId: null, cta: { text: "Go", url: "" }, planner: "builtin", totalSeconds: 100 });

describe("the scenes of the video", () => {
  it("shows each problem on the report and each fix on the service card", () => {
    const scenes = planScenes(script([seg(0, "off_1"), seg(1, null)]), [offer]);
    expect(scenes.map((s) => s.id)).toEqual(["intro", "overview", "seg_0-problem", "seg_0-fix", "seg_1-problem", "seg_1-fix", "closing"]);
    expect(scenes[2].visual).toEqual({ kind: "audit", anchor: "finding-local-0" });
    expect(scenes[3].visual).toEqual({ kind: "service", offerId: "off_1", fallback: "finding-local-0" });
    expect(scenes[5].visual).toEqual({ kind: "audit", anchor: "finding-local-1" }); // no service: the report stays on screen
    expect(scenes[2].text).toBe("Problem 0. It hurts.");
    expect(scenes[6].visual).toEqual({ kind: "audit", anchor: ANCHOR_PROPOSAL });
  });

  it("falls back to the report when the service was deleted since the script was written", () => {
    const scenes = planScenes(script([seg(0, "off_gone")]), []);
    expect(scenes.find((s) => s.id === "seg_0-fix")!.visual.kind).toBe("audit");
  });

  it("drops a scene with nothing to say", () => {
    const scenes = planScenes(script([{ ...seg(0, null), solution: "", benefits: "" }]), []);
    expect(scenes.some((s) => s.id === "seg_0-fix")).toBe(false);
  });

  it("asks for a picture of every element it needs, and uses a stand-in when one is missing", () => {
    const scenes = planScenes(script([seg(0, "off_1")]), [offer]);
    const need = anchorsNeeded(scenes);
    expect(need).toEqual(expect.arrayContaining([ANCHOR_SCORE, ANCHOR_PLAN, "finding-local-0"]));
    const a = Buffer.from("a"), p = Buffer.from("p"), top = Buffer.from("t");
    expect(pickShot(new Map([["x", a]]), "x")).toBe(a);
    expect(pickShot(new Map([[ANCHOR_PLAN, p], [ANCHOR_SCORE, top]]), "missing")).toBe(p);
    expect(pickShot(new Map([[ANCHOR_SCORE, top]]), "missing")).toBe(top);
    expect(pickShot(new Map(), "missing")).toBeNull();
  });

  it("charges whole minutes, at least one, with the end card counted", () => {
    expect(chargedMinutes(10)).toBe(1);
    expect(chargedMinutes(57)).toBe(1);
    expect(chargedMinutes(58)).toBe(2);
    expect(chargedMinutes(263)).toBe(5);
  });
});

describe("the presenter's voice", () => {
  it("cuts long text at sentence ends and keeps every piece within the limit", () => {
    const text = Array.from({ length: 30 }, (_, i) => `This is sentence number ${i} of a long script.`).join(" ");
    const parts = splitForSpeech(text, 200);
    expect(parts.length).toBeGreaterThan(3);
    for (const p of parts) expect(p.length).toBeLessThanOrEqual(200);
    expect(parts.join(" ")).toBe(text);
    expect(splitForSpeech("x".repeat(500), 200).every((p) => p.length <= 200)).toBe(true);
    expect(splitForSpeech("   ")).toEqual([]);
  });

  it("refuses a browser voice and prefers the library or cloned voice", () => {
    expect(voiceIdOf({ voiceChoice: { mode: "browser" }, voiceId: "abc12345" }, {})).toBeNull();
    expect(voiceIdOf({ voiceChoice: { mode: "library", id: "lib12345" }, voiceId: "own12345" }, {})).toBe("lib12345");
    expect(voiceIdOf({ voiceId: "own12345" }, {})).toBe("own12345");
    expect(voiceIdOf({}, {})).toBeNull();
    expect(voiceIdOf({}, { VSL_DEFAULT_VOICE_ID: "def12345" })).toBe("def12345");
  });
});

describe("the capture and the filters", () => {
  it("opens the public report in presenter view on this server", () => {
    expect(renderOrigin({})).toBe("http://localhost:3000");
    expect(renderOrigin({ PORT: "4000" })).toBe("http://localhost:4000");
    expect(renderOrigin({ VSL_RENDER_ORIGIN: "https://app.example.com/" })).toBe("https://app.example.com");
    expect(reportUrl("https://app.example.com", "my slug")).toBe("https://app.example.com/audit/my%20slug?present=1");
  });

  it("makes a moving picture that lasts as long as the speech, and joins a scene's lines", () => {
    const a = motionArgs("pic.png", "voice.m4a", "out.mp4", 12.5, 0);
    expect(a).toContain("12.50");
    expect(a.join(" ")).toContain("crop=1280:720");
    expect(a.join(" ")).toContain("apad=pad_dur=0.45");
    expect(motionArgs("pic.png", "voice.m4a", "out.mp4", 12.5, 1).join(" ")).toContain("(12.50-t)"); // the next scene drifts the other way
    expect(concatAudioArgs("l.txt", "o.m4a")).toEqual(expect.arrayContaining(["-f", "concat", "l.txt", "o.m4a"]));
  });
});
