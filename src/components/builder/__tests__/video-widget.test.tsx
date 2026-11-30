// @vitest-environment jsdom
// Video widget — center Start button behaviour (plan §5.9 conversion widgets).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import type { ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { WIDGETS, type RenderCtx } from "../registry";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ctx: RenderCtx = {
  mode: "live",
  selected: false,
  navigate: () => {},
  onEditText: () => {},
  pipelineId: null,
};

const mounted: Root[] = [];

function mount(node: ReactNode): HTMLElement {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => root.render(node));
  mounted.push(root);
  return container;
}

function startButton(container: HTMLElement): HTMLButtonElement | null {
  return container.querySelector<HTMLButtonElement>('button[aria-label="Start video"]');
}

beforeEach(() => {
  vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(() => Promise.resolve());
});

afterEach(() => {
  vi.restoreAllMocks();
  while (mounted.length) {
    const root = mounted.pop();
    act(() => root?.unmount());
  }
  document.body.innerHTML = "";
});

describe("video center start button", () => {
  it("renders a centered start button over a self-hosted video by default", () => {
    const container = mount(WIDGETS.video.render({ url: "/api/uploads/demo.mp4" }, ctx));
    const button = startButton(container);
    expect(button).toBeTruthy();
    const style = button!.style;
    expect(style.position).toBe("absolute");
    expect(style.top).toBe("0px");
    expect(style.bottom).toBe("0px");
    expect(style.margin).toBe("auto"); // centers the button in the middle
    expect(WIDGETS.video.defaultProps.showPlayButton).toBe(true);
  });

  it("starts the file video and hides the button once playback begins", () => {
    const container = mount(WIDGETS.video.render({ url: "/api/uploads/demo.mp4" }, ctx));
    const button = startButton(container)!;
    const video = container.querySelector("video")!;
    act(() => button.click());
    expect(HTMLMediaElement.prototype.play).toHaveBeenCalled();
    act(() => video.dispatchEvent(new Event("play")));
    expect(startButton(container)).toBeNull();
  });

  it("starts embeds with autoplay=1 and then hides the button", () => {
    const container = mount(WIDGETS.video.render({ url: "https://www.youtube.com/watch?v=abc123" }, ctx));
    const button = startButton(container)!;
    act(() => button.click());
    const iframe = container.querySelector("iframe")!;
    expect(iframe.getAttribute("src")).toContain("autoplay=1");
    expect(startButton(container)).toBeNull();
  });

  it("can be switched off in Content", () => {
    const container = mount(WIDGETS.video.render({ url: "/api/uploads/demo.mp4", showPlayButton: false }, ctx));
    expect(startButton(container)).toBeNull();
    expect(container.querySelector("video")).toBeTruthy();
  });

  it("applies the button design options (color, icon, size, opacity, shadow)", () => {
    const container = mount(
      WIDGETS.video.render(
        {
          url: "/api/uploads/demo.mp4",
          playButtonColor: "rgba(255, 0, 0, 0.8)",
          playButtonIconColor: "#00FF00",
          playButtonSize: 90,
          playButtonOpacity: 60,
          playButtonShadow: false,
        },
        ctx,
      ),
    );
    const style = startButton(container)!.style;
    expect(style.width).toBe("90px");
    expect(style.height).toBe("90px");
    expect(style.background).toMatch(/rgba?\(255,\s*0,\s*0/);
    expect(style.background).not.toContain("linear-gradient");
    expect(style.color).toMatch(/#00ff00|rgb\(0,\s*255,\s*0\)/i);
    expect(style.opacity).toBe("0.6");
    expect(style.boxShadow).toBe("none");
  });

  it("falls back to the accent gradient and clamps the size", () => {
    const tooSmall = mount(WIDGETS.video.render({ url: "/api/uploads/demo.mp4", playButtonSize: 5 }, ctx));
    expect(startButton(tooSmall)!.style.width).toBe("24px");
    expect(startButton(tooSmall)!.style.background).toContain("linear-gradient");

    const tooBig = mount(WIDGETS.video.render({ url: "/api/uploads/demo.mp4", playButtonSize: 900 }, ctx));
    expect(startButton(tooBig)!.style.width).toBe("180px");
    expect(startButton(tooBig)!.style.boxShadow).not.toBe("none");
  });
});
