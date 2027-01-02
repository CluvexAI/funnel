// @vitest-environment jsdom
// The YouTube and Vimeo adapters, against stand-in players: what they report for playing, skipping, pausing and ending.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { rangeTracker, type Range } from "@/lib/websites/funnels/watch";
import { embedProviderOf, embedUrl } from "../media";
import { watchEmbed } from "../video-players";

const players = window as unknown as Record<string, unknown>;
const sent: Range[][] = [];
const sink = () => {
  const tracker = rangeTracker();
  return { tracker, send: () => { const r = tracker.take(); if (r.length) sent.push(r); } };
};
/** Every second reported, as [first, last]. */
const span = (): [number, number] => [Math.min(...sent.flat().map((r) => r[0])), Math.max(...sent.flat().map((r) => r[1]))];

beforeEach(() => { sent.length = 0; vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); delete players.YT; delete players.Vimeo; document.head.innerHTML = ""; });

describe("which embeds can be followed", () => {
  it("knows YouTube and Vimeo, and nothing else", () => {
    expect(embedProviderOf(embedUrl("https://www.youtube.com/watch?v=abcdefghijk"))).toBe("youtube");
    expect(embedProviderOf(embedUrl("https://youtu.be/abcdefghijk"))).toBe("youtube");
    expect(embedProviderOf(embedUrl("https://vimeo.com/123456"))).toBe("vimeo");
    expect(embedProviderOf("https://www.youtube.com/embed/videoseries?list=PL1")).toBeNull();
    expect(embedProviderOf("https://evil.example/https://www.youtube.com/embed/abcdefghijk")).toBeNull();
    expect(embedProviderOf(embedUrl("https://example.com/video"))).toBeNull();
  });
});

describe("YouTube", () => {
  it("counts from the start, leaves out a skip, and reports on ending", () => {
    const video = { state: -1, time: 0 };
    players.YT = { Player: class { getPlayerState = () => video.state; getCurrentTime = () => video.time; getDuration = () => 100; getPlaybackRate = () => 1; } };
    const stop = watchEmbed("youtube", document.createElement("iframe"), sink());
    const play = (from: number, to: number) => { for (let t = from; t <= to; t += 0.5) { video.state = 1; video.time = t; vi.advanceTimersByTime(500); } };
    play(1, 12); // first seen a second in
    play(90, 99.5); // skipped ahead
    video.state = 0; video.time = 100; vi.advanceTimersByTime(500);
    stop();
    expect(sent.flat()[0][0]).toBe(0);
    expect(span()).toEqual([0, 100]);
    expect(sent.flat().some(([from, to]) => from < 50 && to > 50)).toBe(false);
  });

  it("loads the player script once and starts when it is there", () => {
    const made = vi.fn();
    watchEmbed("youtube", document.createElement("iframe"), sink());
    watchEmbed("youtube", document.createElement("iframe"), sink());
    expect(document.querySelectorAll("script")).toHaveLength(1);
    players.YT = { Player: class { constructor() { made(); } } };
    vi.advanceTimersByTime(200);
    expect(made).toHaveBeenCalledTimes(2);
  });
});

describe("leaving the page", () => {
  it("reports what played even before the first 10 seconds are up", () => {
    players.YT = { Player: class { getPlayerState = () => 1; time = 0; getCurrentTime = () => (this.time += 0.5); getDuration = () => 100; } };
    const stop = watchEmbed("youtube", document.createElement("iframe"), sink());
    vi.advanceTimersByTime(3000);
    expect(sent).toHaveLength(0);
    window.dispatchEvent(new Event("pagehide"));
    expect(span()).toEqual([0, 3]);
    stop();
  });
});

describe("Vimeo", () => {
  it("reports on pause and end, and does not fill a skip", () => {
    const on = new Map<string, (d: object) => void>();
    players.Vimeo = { Player: class { on = (n: string, f: (d: object) => void) => void on.set(n, f); off = (n: string) => void on.delete(n); } };
    const stop = watchEmbed("vimeo", document.createElement("iframe"), sink());
    const play = (from: number, to: number) => { for (let t = from; t <= to; t += 0.25) on.get("timeupdate")!({ seconds: t, duration: 60 }); };
    play(0.25, 5);
    on.get("pause")!({});
    expect(sent).toEqual([[[0, 5]]]);
    on.get("seeking")!({});
    play(50, 59.75);
    on.get("ended")!({});
    expect(sent[1]).toEqual([[50, 60]]);
    stop();
    expect(on.size).toBe(0);
  });
});
