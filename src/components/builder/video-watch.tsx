"use client";

import { createContext, useContext, useEffect, useMemo, useState, type RefObject } from "react";
import { rangeTracker, type Range } from "@/lib/websites/funnels/watch";
import type { EmbedProvider } from "./media";
import { watchEmbed } from "./video-players";

/** Present only on a published page whose funnel follows video, for its own records or for ad events. Never in the editor or exports. */
export const VideoWatchContext = createContext<{
  report(nodeId: string, duration: number, ranges: Range[]): void;
  /** The visitor pressed the button under the video. */
  click(nodeId: string): void;
  /** Watching is saved on our server, so the visitor is told under the video. */
  recorded: boolean;
} | null>(null);

const SEND_EVERY_S = 10;

/**
 * Follows this <video> or YouTube/Vimeo frame: reports what plays when the page tracks video, and says when playback has reached the
 * offer button's time (`offerAt` in seconds, null for no offer). Reached stays reached.
 */
export function useVideoWatch(videoRef: RefObject<HTMLVideoElement | null>, frameRef: RefObject<HTMLIFrameElement | null>, nodeId: string, url: string, provider: EmbedProvider | null, offerAt: number | null = null): { tracked: boolean; recorded: boolean; offerReached: boolean; clicked(): void } {
  const context = useContext(VideoWatchContext);
  const report = context?.report ?? null;
  const tracker = useMemo(() => rangeTracker(), []);
  const [reachedFor, setReachedFor] = useState("");
  const offerKey = offerAt === null ? "" : `${offerAt}|${url}`;

  useEffect(() => {
    const video = videoRef.current;
    if ((!report && offerAt === null) || !video || !nodeId) return;
    const send = () => {
      const ranges = tracker.take();
      if (ranges.length && Number.isFinite(video.duration)) report?.(nodeId, video.duration, ranges);
    };
    const onTime = () => {
      if (offerAt !== null && video.currentTime >= offerAt && !video.paused) setReachedFor(offerKey);
      if (video.seeking) return;
      tracker.tick(video.currentTime, video.playbackRate);
      if (tracker.seconds() >= SEND_EVERY_S) send();
    };
    const onSeek = () => tracker.cut();
    const events: [string, () => void][] = [["timeupdate", onTime], ["seeking", onSeek], ["pause", send], ["ended", send]];
    for (const [name, fn] of events) video.addEventListener(name, fn);
    window.addEventListener("pagehide", send);
    return () => {
      send();
      tracker.cut();
      for (const [name, fn] of events) video.removeEventListener(name, fn);
      window.removeEventListener("pagehide", send);
    };
  }, [report, videoRef, nodeId, url, tracker, offerAt, offerKey]);

  useEffect(() => {
    const frame = frameRef.current;
    if ((!report && offerAt === null) || !frame || !nodeId || !provider) return;
    const send = (duration: number) => {
      const ranges = tracker.take();
      if (ranges.length) report?.(nodeId, duration, ranges);
    };
    const onTime = (seconds: number) => { if (offerAt !== null && seconds >= offerAt) setReachedFor(offerKey); };
    const stop = watchEmbed(provider, frame, { tracker, send, onTime });
    return () => {
      stop();
      tracker.cut();
    };
  }, [report, frameRef, nodeId, url, provider, tracker, offerAt, offerKey]);

  return { tracked: !!report, recorded: !!context?.recorded, offerReached: !!offerKey && reachedFor === offerKey, clicked: () => context?.click(nodeId) };
}
