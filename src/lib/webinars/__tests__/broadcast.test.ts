import { mkdtempSync, statSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { broadcastElapsed, pauseBroadcast, resumeBroadcast, startBroadcast } from "../shared";
import { broadcastAction, createWebinar, ensureBroadcast, getWebinar, updateWebinar } from "../store";

const MIN = 60_000;

describe("broadcast clock", () => {
  it("starts 'Starts in' minutes after Go live, for everyone", () => {
    const b = startBroadcast(7, 1_000_000);
    expect(b.startAt).toBe(1_000_000 + 7 * MIN);
    expect(broadcastElapsed(b, 1_000_000)).toBe(-420); // counting down: 7:00 left
    expect(broadcastElapsed(b, b.startAt)).toBe(0);
    expect(broadcastElapsed(b, b.startAt + 90_000)).toBe(90);
  });

  it("pause freezes the clock; resume continues from the same moment", () => {
    const b = startBroadcast(0, 0);
    const paused = pauseBroadcast(b, 100_000); // paused at 100 s in
    expect(broadcastElapsed(paused, 100_000)).toBe(100);
    expect(broadcastElapsed(paused, 500_000)).toBe(100); // still 100 s however long we wait
    const resumed = resumeBroadcast(paused, 160_000); // 60 s pause
    expect(resumed.pausedMs).toBe(60_000);
    expect(broadcastElapsed(resumed, 160_000)).toBe(100); // continues from 100 s
    expect(broadcastElapsed(resumed, 190_000)).toBe(130);
  });

  it("several pauses add up", () => {
    let b = startBroadcast(0, 0);
    b = resumeBroadcast(pauseBroadcast(b, 10_000), 20_000); // 10 s pause
    b = resumeBroadcast(pauseBroadcast(b, 50_000), 80_000); // 30 s pause
    expect(b.pausedMs).toBe(40_000);
    expect(broadcastElapsed(b, 100_000)).toBe(60);
  });

  it("pausing during the countdown holds the countdown and pushes the start back", () => {
    const b = startBroadcast(5, 0); // starts at 5:00
    const paused = pauseBroadcast(b, 60_000); // 4:00 still to go
    expect(broadcastElapsed(paused, 999_999)).toBe(-240);
    const resumed = resumeBroadcast(paused, 160_000); // paused for 100 s
    expect(resumed.startAt).toBe(5 * MIN + 100_000);
    expect(broadcastElapsed(resumed, 160_000)).toBe(-240); // still 4:00 to go
  });

  it("pause/resume are idempotent", () => {
    const b = startBroadcast(0, 0);
    const p1 = pauseBroadcast(b, 5_000);
    expect(pauseBroadcast(p1, 9_000)).toBe(p1);
    expect(resumeBroadcast(b, 9_000)).toBe(b);
  });
});

describe("broadcast actions (store)", () => {
  let dir: string;
  let prev: string | undefined;
  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), "webinar-"));
    prev = process.env.WEBINARS_STORE_PATH;
    process.env.WEBINARS_STORE_PATH = path.join(dir, "w.json");
  });
  afterEach(() => {
    if (prev === undefined) delete process.env.WEBINARS_STORE_PATH;
    else process.env.WEBINARS_STORE_PATH = prev;
  });

  it("go live → pause → resume → end", () => {
    const w = createWebinar();
    updateWebinar(w.id, { startsInMin: 3 });
    const live = broadcastAction(w.id, "go_live", 1_000)!;
    expect(live.status).toBe("live");
    expect(live.broadcast).toEqual({ startAt: 1_000 + 3 * MIN, pausedAt: null, pausedMs: 0 });

    const paused = broadcastAction(w.id, "pause", 500_000)!;
    expect(paused.broadcast?.pausedAt).toBe(500_000);
    const resumed = broadcastAction(w.id, "resume", 560_000)!;
    expect(resumed.broadcast?.pausedAt).toBeNull();

    const ended = broadcastAction(w.id, "end", 900_000)!;
    expect(ended.status).toBe("draft");
    expect(ended.broadcast).toBeUndefined();
    expect(getWebinar(w.id)?.broadcast).toBeUndefined();
  });

  it("Go live again restarts from the 'Starts in' time", () => {
    const w = createWebinar();
    updateWebinar(w.id, { startsInMin: 2 });
    broadcastAction(w.id, "go_live", 0);
    broadcastAction(w.id, "pause", 400_000);
    const again = broadcastAction(w.id, "go_live", 1_000_000)!;
    expect(again.broadcast).toEqual({ startAt: 1_000_000 + 2 * MIN, pausedAt: null, pausedMs: 0 });
  });

  it("pause does nothing unless the webinar is live", () => {
    const w = createWebinar();
    expect(broadcastAction(w.id, "pause", 5)!.broadcast).toBeUndefined();
  });

  it("a no-op mutation does not rewrite the store file (dev would recompile + refresh in a loop)", () => {
    const w = createWebinar();
    updateWebinar(w.id, { status: "live", startsInMin: 1 });
    ensureBroadcast(w.slug); // creates the clock once
    const file = process.env.WEBINARS_STORE_PATH!;
    const before = statSync(file).mtimeMs;
    const past = new Date(before - 60_000);
    utimesSync(file, past, past); // pretend the file is a minute old
    for (let i = 0; i < 3; i++) ensureBroadcast(w.slug); // what each 3 s public poll does
    expect(statSync(file).mtimeMs).toBeCloseTo(past.getTime(), -1);
  });

  it("a webinar that went live before the clock existed gets one on first public read", () => {
    const w = createWebinar();
    updateWebinar(w.id, { status: "live", startsInMin: 1 });
    const got = ensureBroadcast(w.slug)!;
    expect(got.broadcast).toBeDefined();
    expect(ensureBroadcast(w.slug)!.broadcast?.startAt).toBe(got.broadcast!.startAt); // created once, not on every read
  });
});
