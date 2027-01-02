// YouTube and Vimeo play inside their own iframes, so their positions come from each provider's player script. Both are turned into the same
// calls on a range tracker. The scripts are loaded only on a page whose funnel tracks video.

import type { rangeTracker } from "@/lib/websites/funnels/watch";
import type { EmbedProvider } from "./media";

export interface WatchSink {
  tracker: ReturnType<typeof rangeTracker>;
  /** Report what has played so far; `duration` is the whole video's length in seconds. */
  send(duration: number): void;
  /** The position while playing, in seconds. */
  onTime?(seconds: number): void;
}

const SEND_EVERY_S = 10;
const POLL_MS = 500;

interface YouTubePlayer { getCurrentTime?(): number; getDuration?(): number; getPlayerState?(): number; getPlaybackRate?(): number }
interface VimeoPlayer { on(event: string, fn: (data: { seconds?: number; duration?: number; playbackRate?: number }) => void): void; off(event: string): void; getDuration(): Promise<number> }
type Players = Window & {
  YT?: { Player?: new (el: HTMLIFrameElement) => YouTubePlayer };
  Vimeo?: { Player?: new (el: HTMLIFrameElement) => VimeoPlayer };
};

const SCRIPTS: Record<EmbedProvider, { src: string; ready: () => boolean }> = {
  youtube: { src: "https://www.youtube.com/iframe_api", ready: () => !!(window as Players).YT?.Player },
  vimeo: { src: "https://player.vimeo.com/api/player.js", ready: () => !!(window as Players).Vimeo?.Player },
};

/** Adds the provider's script once and calls back when its player is usable. A script that is blocked simply never calls back. */
function whenReady(provider: EmbedProvider, then: () => void): () => void {
  const { src, ready } = SCRIPTS[provider];
  if (ready()) { then(); return () => undefined; }
  if (!document.querySelector(`script[src="${src}"]`)) {
    const script = document.createElement("script");
    script.src = src;
    script.async = true;
    document.head.appendChild(script);
  }
  // YouTube announces itself through one global callback that other code may also want, so look for it instead.
  let tries = 0;
  const timer = window.setInterval(() => {
    if (ready()) { window.clearInterval(timer); then(); } else if (++tries > 100) window.clearInterval(timer);
  }, 200);
  return () => window.clearInterval(timer);
}

function watchYouTube(frame: HTMLIFrameElement, sink: WatchSink): () => void {
  const player = new (window as Players).YT!.Player!(frame);
  let playing = false;
  let duration = 0;
  const poll = window.setInterval(() => {
    const state = player.getPlayerState?.(); // absent until the player has answered
    const time = player.getCurrentTime?.();
    duration = player.getDuration?.() || duration;
    if (state === undefined || time === undefined || !duration) return;
    if (state === 1) {
      sink.onTime?.(time);
      if (!playing) sink.tracker.begin(time);
      playing = true;
      sink.tracker.tick(time, player.getPlaybackRate?.() ?? 1);
      if (sink.tracker.seconds() >= SEND_EVERY_S) sink.send(duration);
    } else if (playing && state !== 3) { // 3 is buffering: still the same run
      playing = false;
      sink.tracker.tick(time, player.getPlaybackRate?.() ?? 1); // the last moments before it paused or ended
      sink.send(duration);
    }
  }, POLL_MS);
  const leave = () => { if (duration) sink.send(duration); };
  window.addEventListener("pagehide", leave);
  return () => {
    window.clearInterval(poll);
    window.removeEventListener("pagehide", leave);
    leave();
  };
}

function watchVimeo(frame: HTMLIFrameElement, sink: WatchSink): () => void {
  const player = new (window as Players).Vimeo!.Player!(frame);
  let duration = 0;
  let rate = 1;
  let running = false;
  const stopped = () => { running = false; if (duration) sink.send(duration); };
  player.on("timeupdate", (d) => {
    if (d.seconds !== undefined) sink.onTime?.(d.seconds);
    if (d.seconds === undefined || !d.duration) return;
    duration = d.duration;
    if (!running) sink.tracker.begin(d.seconds);
    running = true;
    sink.tracker.tick(d.seconds, rate);
    if (sink.tracker.seconds() >= SEND_EVERY_S) sink.send(duration);
  });
  player.on("playbackratechange", (d) => { rate = d.playbackRate ?? 1; });
  player.on("seeking", () => sink.tracker.cut());
  player.on("pause", stopped);
  player.on("ended", () => { if (duration) sink.tracker.tick(duration, rate); stopped(); });
  const leave = () => { if (duration) sink.send(duration); };
  window.addEventListener("pagehide", leave);
  return () => {
    window.removeEventListener("pagehide", leave);
    for (const name of ["timeupdate", "playbackratechange", "seeking", "pause", "ended"]) player.off(name);
    leave();
  };
}

/** Follows one embedded player until the returned function is called. */
export function watchEmbed(provider: EmbedProvider, frame: HTMLIFrameElement, sink: WatchSink): () => void {
  let stop: (() => void) | null = null;
  const cancel = whenReady(provider, () => { stop = (provider === "youtube" ? watchYouTube : watchVimeo)(frame, sink); });
  return () => { cancel(); stop?.(); };
}
