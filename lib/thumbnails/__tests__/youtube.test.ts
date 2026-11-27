import { describe, expect, it } from "vitest";
import { isVideoId, listVideos, mapYouTubeError, setThumbnail, YouTubeError } from "../youtube";

const json = (status: number, body: unknown) => (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;
const args = { token: "t", videoId: "abcDEF12345", bytes: new Uint8Array([1, 2, 3]), contentType: "image/jpeg" as const };

describe("YouTube errors in plain words", () => {
  it("maps 401, 403 (unverified channel and quota), 404 and the rest", () => {
    expect(mapYouTubeError(401, null)).toMatchObject({ kind: "reconnect" });
    expect(mapYouTubeError(403, { error: { errors: [{ reason: "forbidden" }] } })).toMatchObject({ kind: "unverified" });
    expect(mapYouTubeError(403, { error: { errors: [{ reason: "quotaExceeded" }] } })).toMatchObject({ kind: "quota" });
    expect(mapYouTubeError(403, null)).toMatchObject({ kind: "unverified" });
    expect(mapYouTubeError(404, null)).toMatchObject({ kind: "not_found" });
    expect(mapYouTubeError(500, null)).toMatchObject({ kind: "failed", status: 500 });
    expect(mapYouTubeError(403, { error: { errors: [{ reason: "forbidden" }] } }).message).toMatch(/verified/i);
  });
});

describe("setThumbnail", () => {
  it("resolves on success and sends the image to the right video", async () => {
    let url = "", auth = "";
    const f = (async (u: string, init: RequestInit) => { url = u; auth = String((init.headers as Record<string, string>).Authorization); return new Response("{}", { status: 200 }); }) as unknown as typeof fetch;
    await expect(setThumbnail(args, f)).resolves.toBeUndefined();
    expect(url).toContain("thumbnails/set?videoId=abcDEF12345");
    expect(auth).toBe("Bearer t");
  });
  it("throws the mapped error for 401, an unverified channel and quota", async () => {
    await expect(setThumbnail(args, json(401, {}))).rejects.toMatchObject({ kind: "reconnect" });
    await expect(setThumbnail(args, json(403, { error: { errors: [{ reason: "forbidden" }] } }))).rejects.toMatchObject({ kind: "unverified" });
    await expect(setThumbnail(args, json(403, { error: { errors: [{ reason: "quotaExceeded" }] } }))).rejects.toMatchObject({ kind: "quota" });
  });
  it("refuses a bad video id and a file over 2 MB without calling YouTube", async () => {
    let called = false;
    const f = (async () => { called = true; return new Response("{}"); }) as unknown as typeof fetch;
    await expect(setThumbnail({ ...args, videoId: "../x?y=1" }, f)).rejects.toBeInstanceOf(YouTubeError);
    await expect(setThumbnail({ ...args, bytes: new Uint8Array(2 * 1024 * 1024 + 1) }, f)).rejects.toBeInstanceOf(YouTubeError);
    expect(called).toBe(false);
    expect(isVideoId("abcDEF12345")).toBe(true);
    expect(isVideoId("a b")).toBe(false);
  });
});

describe("listVideos", () => {
  it("lists the uploads playlist of the channel, newest first, skipping items without a video id", async () => {
    const f = (async (u: string) => new Response(JSON.stringify(u.includes("/channels")
      ? { items: [{ contentDetails: { relatedPlaylists: { uploads: "UU1" } } }] }
      : { items: [{ snippet: { title: "One", publishedAt: "2026-01-01", resourceId: { videoId: "abcDEF12345" }, thumbnails: { medium: { url: "https://i.ytimg.com/a.jpg" } } } }, { snippet: { title: "No id" } }] }), { status: 200 })) as unknown as typeof fetch;
    const v = await listVideos("t", f);
    expect(v).toEqual([{ id: "abcDEF12345", title: "One", thumb: "https://i.ytimg.com/a.jpg", publishedAt: "2026-01-01" }]);
  });
  it("returns nothing when the channel has no uploads, and throws a mapped error when YouTube refuses", async () => {
    expect(await listVideos("t", json(200, { items: [] }))).toEqual([]);
    await expect(listVideos("t", json(401, {}))).rejects.toMatchObject({ kind: "reconnect" });
  });
});
