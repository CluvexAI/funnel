"use client";

// The AI Meeting bot's camera in Zoom, Meet and Teams: a 1280x720 page that Recall shows as the bot's video (Output Media camera).
// It shows the persona's photo and moves the jaw while the AI speaks. The page plays the voice itself, so what people hear and what they see are the same
// moment, and it reads how loud the voice is to open the mouth. Everything it needs comes from a signed, expiring address (see /api/ai-stage/[id]/[token]/[action]).
import { useEffect, useRef } from "react";
import { DEFAULT_MOUTH, jawDrop, levelFromSamples, nextOpening, type Mouth } from "@/lib/ai-meeting/face-math";

const W = 1280, H = 720;

interface Item { seq: number; clip: string; ms: number }
interface Feed { ok: boolean; name: string; mouth: Mouth; seq: number; items: Item[] }

export function FacePage({ id, token }: { id: string; token: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    let stop = false;
    const base = `/api/ai-stage/${encodeURIComponent(id)}/${encodeURIComponent(token)}`;

    // The photo, and a dark blurred copy of it that fills the sides when the photo is not 16:9.
    const img = new Image();
    let ready = false;
    let backdrop: HTMLCanvasElement | null = null;
    img.onload = () => {
      const b = document.createElement("canvas");
      b.width = W; b.height = H;
      const bc = b.getContext("2d");
      if (bc) {
        const k = Math.max(W / img.width, H / img.height);
        bc.filter = "blur(28px) brightness(0.5)";
        bc.drawImage(img, (W - img.width * k) / 2, (H - img.height * k) / 2, img.width * k, img.height * k);
        backdrop = b;
      }
      ready = true;
    };
    img.src = `${base}/photo`;

    // The voice: each clip is played through an analyser, whose loudness drives the mouth. If the browser gives no audio levels, a soft talking motion is used instead.
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    const ac = AC ? new AC() : null;
    const analyser = ac ? ac.createAnalyser() : null;
    if (ac && analyser) { analyser.fftSize = 1024; analyser.connect(ac.destination); }
    const samples = new Uint8Array(analyser?.fftSize ?? 0);
    let speaking = false;
    let silentSince = 0;
    let level = 0;

    let mouth: Mouth = DEFAULT_MOUTH;
    let since = 0;
    const queue: Item[] = [];
    let playing = false;

    const play = async (): Promise<void> => {
      if (playing) return;
      playing = true;
      while (queue.length && !stop) {
        const item = queue.shift()!;
        try {
          await ac?.resume().catch(() => undefined);
          const a = new Audio(`${base}/clip?id=${encodeURIComponent(item.clip)}`);
          a.crossOrigin = "anonymous";
          if (ac && analyser && ac.state === "running") ac.createMediaElementSource(a).connect(analyser);
          await new Promise<void>((resolve) => {
            const guard = window.setTimeout(() => { speaking = false; resolve(); }, item.ms + 4000);
            const done = () => { window.clearTimeout(guard); speaking = false; resolve(); };
            a.onended = done; a.onerror = done;
            speaking = true; silentSince = performance.now();
            a.play().catch(done);
          });
        } catch { speaking = false; }
      }
      playing = false;
    };

    const poll = async (): Promise<void> => {
      let wait = 800;
      try {
        const r = await fetch(`${base}/feed?since=${since}`, { cache: "no-store" });
        if (r.ok) {
          const j = (await r.json()) as Feed;
          mouth = j.mouth ?? DEFAULT_MOUTH;
          for (const it of j.items) { if (it.seq > since) { since = it.seq; queue.push(it); } }
          if (queue.length) void play();
        } else wait = 2500; // the meeting is not ready yet, or is over
      } catch { wait = 2500; }
      if (!stop) window.setTimeout(poll, wait);
    };
    void poll();

    let opening = 0;
    let last = performance.now();
    let raf = 0;
    const frame = (now: number): void => {
      if (stop) return;
      const dt = Math.min(100, now - last);
      last = now;

      let lvl = 0;
      if (speaking) {
        if (analyser) { analyser.getByteTimeDomainData(samples); lvl = levelFromSamples(samples); }
        // No sound reaching the analyser for a while (the browser may not expose it): move the mouth in a soft, uneven rhythm so the face still talks.
        if (lvl > 0.02) silentSince = now;
        else if (now - silentSince > 700) lvl = 0.3 + 0.3 * Math.abs(Math.sin(now / 95)) * (0.6 + 0.4 * Math.sin(now / 410));
      }
      level = lvl;
      opening = nextOpening(opening, level, dt);

      ctx.fillStyle = "#0b0d10";
      ctx.fillRect(0, 0, W, H);
      if (!ready) {
        ctx.fillStyle = "#94a3b8"; ctx.font = "600 28px system-ui, sans-serif"; ctx.textAlign = "center";
        ctx.fillText("AI", W / 2, H / 2);
      } else {
        if (backdrop) ctx.drawImage(backdrop, 0, 0);
        const k = Math.min(W / img.width, H / img.height);
        const dw = img.width * k, dh = img.height * k;
        const dx = (W - dw) / 2, dy = (H - dh) / 2;
        // Breathing and a slight sway, so the face is never perfectly still.
        const breath = 1 + 0.004 * Math.sin(now / 1400);
        ctx.save();
        ctx.translate(W / 2 + 1.5 * Math.sin(now / 2300), H / 2);
        ctx.scale(breath, breath);
        ctx.translate(-W / 2, -H / 2);
        // The upper face stays; the part below the mouth is stretched down a little, so the jaw drops. A dark opening is drawn at the lips.
        const cutSrc = img.height * mouth.y;
        const cutDst = dh * mouth.y;
        const drop = jawDrop(opening, dh);
        ctx.drawImage(img, 0, 0, img.width, cutSrc, dx, dy, dw, cutDst);
        ctx.drawImage(img, 0, cutSrc, img.width, img.height - cutSrc, dx, dy + cutDst, dw, dh - cutDst + drop);
        if (drop > 0.6) {
          const mx = dx + dw * mouth.x, my = dy + cutDst;
          const rx = dw * 0.045 * (0.7 + 0.5 * opening);
          const g = ctx.createRadialGradient(mx, my + drop * 0.45, 1, mx, my + drop * 0.45, rx);
          g.addColorStop(0, "rgba(40,8,12,0.92)"); g.addColorStop(1, "rgba(40,8,12,0.55)");
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.ellipse(mx, my + drop * 0.45, rx, drop * 0.75 + 1, 0, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);

    return () => { stop = true; cancelAnimationFrame(raf); void ac?.close().catch(() => undefined); };
  }, [id, token]);

  return (
    <div style={{ position: "fixed", inset: 0, background: "#0b0d10", overflow: "hidden" }}>
      <canvas ref={canvasRef} width={W} height={H} style={{ display: "block", width: W, height: H }} />
    </div>
  );
}
