import { describe, expect, it } from "vitest";
import { blankLesson } from "../shared";
import { uploadedVideos } from "../uploads";

const L = (videoUrl: string) => ({ ...blankLesson("x"), videoUrl });

describe("uploadedVideos", () => {
  it("lists only our own uploaded files, in sections and loose lessons", () => {
    const c = {
      sections: [{ id: "s", title: "S", lessons: [L("/api/uploads/1-abc.mp4"), L("https://youtu.be/dQw4w9WgXcQ")] }],
      looseLessons: [L("/api/uploads/2-def.webm"), L("")],
    };
    expect([...uploadedVideos(c)].sort()).toEqual(["1-abc.mp4", "2-def.webm"]);
  });
  it("also tracks uploaded downloadable files (File lessons)", () => {
    const c = { sections: [], looseLessons: [{ ...blankLesson("f"), kind: "file" as const, fileUrl: "/api/uploads/3-ghi.pdf" }, { ...blankLesson("g"), fileUrl: "https://example.com/a.pdf" }] };
    expect([...uploadedVideos(c)]).toEqual(["3-ghi.pdf"]);
  });
  it("ignores traversal and odd paths", () => {
    const c = { sections: [], looseLessons: [L("/api/uploads/../secret.json"), L("/api/uploads/a/b.mp4"), L("/api/uploads/..%2Fx")] };
    expect(uploadedVideos(c).size).toBe(0);
  });
});
