import { describe, expect, it } from "vitest";
import { ANGLE_PRESETS, SCENE_PRESETS, SHEET_PROMPT, anglePrompt, maxWords, scenePrompt, speechPrompt, subjectOf } from "../prompts";
import { kieEditInput, klingVideoInput } from "@/lib/ai-images/kie-models";

describe("character sheet prompt", () => {
  it("asks for four head shots and three full-body shots of the same person on white, with no text", () => {
    expect(SHEET_PROMPT).toMatch(/exact same person/);
    for (const w of ["front view", "left profile", "right profile", "back of the head", "side view", "back view", "white background", "four head shots", "three full-body"]) expect(SHEET_PROMPT).toContain(w);
    expect(SHEET_PROMPT).toMatch(/No text/);
    expect(SHEET_PROMPT).not.toMatch(/profi le|outfi t|fl at/); // the reference text had broken words
  });
});

describe("scene prompt", () => {
  it("fills the subject from the character instead of hard-coding one", () => {
    expect(subjectOf("female")).toBe("woman");
    expect(subjectOf("male")).toBe("man");
    expect(subjectOf(undefined)).toBe("person");
    const p = scenePrompt(SCENE_PRESETS[0], "explaining the menu", "female", "long wavy brown");
    expect(p).toMatch(/The woman from the reference sheet/);
    expect(p).toMatch(/explaining the menu/);
    expect(p).toMatch(/long wavy brown/);
    expect(p).toMatch(/9:16/);
    expect(p).not.toMatch(/\{\{/);
    expect(scenePrompt(undefined, "", undefined)).toMatch(/Keep the hairstyle exactly as in the reference/);
  });
});

describe("angle prompt", () => {
  it("keeps the pose and colours, and falls back to the first angle", () => {
    expect(anglePrompt("side-right")).toMatch(/far right of the desk/);
    expect(anglePrompt("side-right")).toMatch(/Do not change the pose/);
    expect(anglePrompt("nope")).toBe(anglePrompt(ANGLE_PRESETS[0].key));
    expect(anglePrompt("close", "keep the smile")).toMatch(/keep the smile$/);
  });
});

describe("speechPrompt", () => {
  it("puts the line in quotes with a fixed camera, and cleans quote marks", () => {
    const r = speechPrompt('Hello "friends", welcome', "male", ["slight nod", "not a gesture"], 6);
    expect(r.prompt).toMatch(/^Fixed camera\. The man looks directly at the camera and says: "Hello 'friends', welcome"/);
    expect(r.prompt).toMatch(/slight nod/);
    expect(r.prompt).not.toMatch(/not a gesture/);
    expect(r.tooLong).toBe(false);
  });
  it("caps the line by clip length at about 2.5 words a second", () => {
    expect(maxWords(6)).toBe(15);
    const line = Array.from({ length: 16 }, () => "word").join(" ");
    expect(speechPrompt(line, undefined, [], 6)).toMatchObject({ words: 16, tooLong: true });
    expect(speechPrompt(line, undefined, [], 8).tooLong).toBe(false);
  });
});

describe("Kie inputs for characters", () => {
  it("edit input uses aspect_ratio (image_size is deprecated), at most 10 references, png", () => {
    const i = kieEditInput("p", Array.from({ length: 12 }, (_, k) => `https://x/${k}.png`), "9:16");
    expect(i).toMatchObject({ prompt: "p", output_format: "png", aspect_ratio: "9:16" });
    expect((i.image_urls as string[]).length).toBe(10);
    expect(i).not.toHaveProperty("image_size");
    expect(kieEditInput("p", ["https://x/a.png"], "7:3")).toMatchObject({ aspect_ratio: "auto" });
  });
  it("Kling input: first frame, optional last frame, duration as a string from 3 to 15, sound, single shot", () => {
    expect(klingVideoInput({ prompt: "x", startUrl: "https://a", seconds: 6 })).toEqual({ prompt: "x", image_urls: ["https://a"], duration: "6", mode: "std", sound: true, multi_shots: false });
    expect(klingVideoInput({ prompt: "x", startUrl: "https://a", endUrl: "https://b", seconds: 99, sound: false, mode: "pro", aspect: "9:16" })).toMatchObject({ image_urls: ["https://a", "https://b"], duration: "15", mode: "pro", sound: false, aspect_ratio: "9:16" });
    expect(klingVideoInput({ prompt: "x", startUrl: "https://a", seconds: 1, mode: "weird" })).toMatchObject({ duration: "3", mode: "std" });
  });
});

import { LONG_CLIP_SECONDS, splitScript } from "../prompts";

describe("splitScript", () => {
  it("keeps whole sentences together up to the word cap of the clip", () => {
    const lines = splitScript("Hello there. Welcome to the shop. We open at nine. Come in.", 6); // 15 words a line
    expect(lines.join(" ")).toBe("Hello there. Welcome to the shop. We open at nine. Come in.");
    for (const l of lines) expect(l.split(" ").length).toBeLessThanOrEqual(maxWords(6));
    expect(lines.length).toBe(1);
  });
  it("cuts a sentence that is too long for one clip at word boundaries and loses no word", () => {
    const long = Array.from({ length: 50 }, (_, i) => `w${i}`).join(" ") + ".";
    const lines = splitScript(long, 6);
    expect(lines.length).toBe(4);
    for (const l of lines) expect(l.split(" ").length).toBeLessThanOrEqual(15);
    expect(lines.join(" ")).toBe(long);
  });
  it("starts a new line when the next sentence does not fit, and ignores empty text", () => {
    const lines = splitScript("One two three four five six seven eight. Nine ten eleven twelve thirteen fourteen fifteen sixteen.", 6);
    expect(lines).toEqual(["One two three four five six seven eight.", "Nine ten eleven twelve thirteen fourteen fifteen sixteen."]);
    expect(splitScript("   ", 6)).toEqual([]);
    expect(LONG_CLIP_SECONDS).toContain(8);
  });
});
