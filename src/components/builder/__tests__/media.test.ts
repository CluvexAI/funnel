import { describe, expect, it } from "vitest";
import {
  IMAGE_ACCEPT,
  isImageFileUrl,
  isInstagramPostUrl,
  isSelfHostedUrl,
  isVideoFileUrl,
  MAX_UPLOAD_BYTES,
  placeholderImage,
  VIDEO_ACCEPT,
} from "../media";

describe("self-hosted media URLs", () => {
  it("recognises uploaded platform media and data URLs", () => {
    expect(isSelfHostedUrl("/api/uploads/1730000-abc123.mp4")).toBe(true);
    expect(isSelfHostedUrl("data:video/mp4;base64,AAAA")).toBe(true);
    expect(isSelfHostedUrl("data:image/png;base64,AAAA")).toBe(true);
    expect(isSelfHostedUrl("https://cdn.example.com/intro.mp4")).toBe(false);
    expect(isSelfHostedUrl("https://www.youtube.com/watch?v=abc")).toBe(false);
  });

  it("routes video file URLs to the <video> element instead of an embed", () => {
    expect(isVideoFileUrl("/api/uploads/1730000-abc123.mov")).toBe(true);
    expect(isVideoFileUrl("/api/uploads/1730000-abc123.m4v")).toBe(true);
    expect(isVideoFileUrl("https://cdn.example.com/intro.mp4")).toBe(true);
    expect(isVideoFileUrl("https://cdn.example.com/intro.webm?token=1")).toBe(true);
    expect(isVideoFileUrl("https://cdn.example.com/intro.ogv#t=2")).toBe(true);
    expect(isVideoFileUrl("https://player.vimeo.com/video/12345")).toBe(false);
    expect(isVideoFileUrl("https://www.youtube.com/watch?v=abc")).toBe(false);
  });

  it("routes image file URLs to the <img> element", () => {
    expect(isImageFileUrl("/api/uploads/1730000-abc123.png")).toBe(true);
    expect(isImageFileUrl("https://cdn.example.com/hero.avif")).toBe(true);
    expect(isImageFileUrl("https://cdn.example.com/hero.svg")).toBe(false);
  });

  it("recognises Instagram post and reel URLs for embeds", () => {
    expect(isInstagramPostUrl("https://www.instagram.com/p/ABC123xyz/")).toBe(true);
    expect(isInstagramPostUrl("https://instagram.com/reel/ABC123xyz/")).toBe(true);
    expect(isInstagramPostUrl("https://www.instagram.com/yourbrand/")).toBe(false);
    expect(isInstagramPostUrl("https://cdn.example.com/photo.jpg")).toBe(false);
  });

  it("generates offline placeholder artwork", () => {
    const url = placeholderImage("About us");
    expect(url.startsWith("data:image/svg+xml,")).toBe(true);
    expect(decodeURIComponent(url.split(",")[1])).toContain("About us");
  });

  it("keeps the upload limits and accepted types", () => {
    expect(MAX_UPLOAD_BYTES.video).toBe(200 * 1024 * 1024);
    expect(MAX_UPLOAD_BYTES.image).toBe(10 * 1024 * 1024);
    expect(VIDEO_ACCEPT).toContain("video/mp4");
    expect(IMAGE_ACCEPT).toContain("image/png");
  });
});
