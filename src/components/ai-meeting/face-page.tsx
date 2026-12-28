"use client";

// The AI Meeting bot's camera in Zoom, Meet and Teams: a 1280x720 page that Recall shows as the bot's video (Output Media camera).
// It shows the persona and makes it look alive. While the AI is quiet, the persona's photo breathes, sways, nods and blinks (see faceMotion).
// While it speaks, the persona's own recorded face video takes over (a soft cross-fade), so people see the real head, hand and body movement of that
// person, and it goes back to the photo when the line ends. The video's own mouth says what was said when it was recorded, so a closed mouth from a quiet frame of
// the same video is laid over it (following the head) and opens and closes to the AI's voice (see lipsync-live.ts). With no video, the photo's jaw moves to the voice instead. The page plays the voice itself,
// so what people hear and what they see are the same moment. Everything it needs comes from a signed, expiring address (see /api/ai-stage/[id]/[token]/[action]).
import { useEffect, useRef } from "react";
import { drawMouthInside, type MouthPlate } from "@/lib/ai-meeting/mouth-draw";
import { GESTURE_KEYS, gestureAt, type PoseKey } from "@/lib/ai-meeting/poses";
import { bestShift, followShift, openness, patchRect, toGray, trackRect } from "@/lib/ai-meeting/lipsync-live";
import { DEFAULT_MOUTH, EYES_ABOVE_MOUTH, EYE_HALF_GAP, faceMotion, jawDrop, levelFromSamples, nextOpening, type Eyes, type Motion, type Mouth } from "@/lib/ai-meeting/face-math";

const W = 1280, H = 720;

interface Item { seq: number; clip: string; ms: number }
interface Feed { ok: boolean; name: string; mouth: Mouth; vmouth: Mouth | null; pmouth: Mouth | null; poses: { key: PoseKey; at: number }[]; eyes: Eyes | null; hasPhoto: boolean; video: number | null; seq: number; items: Item[] }
type Drawable = { el: CanvasImageSource; w: number; h: number };

export function FacePage({ id, token }: { id: string; token: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    let stop = false;
    const base = `/api/ai-stage/${encodeURIComponent(id)}/${encodeURIComponent(token)}`;

    // The photo, if there is one. The recorded video (if there is one) is added as soon as the first feed says so.
    const img = new Image();
    let photoOk = false;
    img.onload = () => { photoOk = true; backdrop = null; };
    img.onerror = () => { photoOk = false; };
    img.src = `${base}/photo`;

    let video: HTMLVideoElement | null = null;
    let videoReady = false;
    let backdrop: HTMLCanvasElement | null = null;
    let skin: string | null = null;
    const trackCanvas = document.createElement("canvas");
    const openVideo = (at: number): void => {
      if (video || stop) return;
      const v = document.createElement("video");
      v.muted = true; v.loop = true; v.playsInline = true; v.preload = "auto"; v.crossOrigin = "anonymous";
      v.onloadeddata = () => { if (!photoOk) v.currentTime = 0.2; videoReady = true; backdrop = null; };
      v.onerror = () => { videoReady = false; };
      v.src = `${base}/video?v=${at}`;
      video = v;
    };

    /** The picture shown while the AI is quiet: the photo, or a still from the video when there is no photo. */
    // The avatar postures made from the persona's character: a relaxed base, body gestures, a smile and an open mouth. They share one framing, so the person can change
    // posture without jumping; each is lined up with the base by following the still part of the face, and its mouth is placed from the same marking.
    type PoseImg = { img: HTMLImageElement; ok: boolean; shift: { dx: number; dy: number } | null };
    const poseImgs = new Map<PoseKey, PoseImg>();
    const poseMouthBase = (): Mouth => pmouth ?? DEFAULT_MOUTH;
    const alignPoses = (): void => {
      const rest = poseImgs.get("rest");
      if (!rest?.ok || !rest.img.naturalWidth) return;
      rest.shift = { dx: 0, dy: 0 };
      const w = rest.img.naturalWidth, h = rest.img.naturalHeight;
      const tr = trackRect(poseMouthBase(), w, h);
      const restGray = grab(rest.img, tr, TW, TH, document.createElement("canvas"));
      for (const e of poseImgs.values()) {
        if (!e.ok || e.shift) continue;
        if (e.img.naturalWidth !== w || e.img.naturalHeight !== h) { e.shift = { dx: 0, dy: 0 }; continue; }
        const sh = bestShift(restGray, grab(e.img, tr, TW, TH, document.createElement("canvas")), TW, TH, RANGE);
        e.shift = { dx: sh.dx * (tr.w / TW), dy: sh.dy * (tr.h / TH) };
      }
    };
    const openPose = (key: PoseKey, at: number): void => {
      if (poseImgs.has(key) || stop) return;
      const e: PoseImg = { img: new Image(), ok: false, shift: null };
      e.img.onload = () => { e.ok = true; alignPoses(); backdrop = null; };
      e.img.onerror = () => { e.ok = false; };
      e.img.src = `${base}/pose?key=${key}&v=${at}`;
      poseImgs.set(key, e);
    };
    const poseOn = (): boolean => { const r = poseImgs.get("rest"); return Boolean(r?.ok && r.shift); };
    const poseDrawable = (k: PoseKey): Drawable | null => { const e = poseImgs.get(k); return e?.ok && e.img.naturalWidth ? { el: e.img, w: e.img.naturalWidth, h: e.img.naturalHeight } : null; };
    /** Where the mouth is in a posture picture: the placed mouth, moved by how far this picture's face sits from the base. */
    const poseMouth = (k: PoseKey): Mouth => { const e = poseImgs.get(k), m = poseMouthBase(); return e?.ok && e.shift ? { x: m.x + e.shift.dx / e.img.naturalWidth, y: m.y + e.shift.dy / e.img.naturalHeight } : m; };
    /** The persona's own open mouth, for the animated mouth's real teeth and tongue. */
    const plateOf = (): MouthPlate | null => {
      const e = poseImgs.get("open");
      if (!e?.ok || !e.shift) return null;
      const m = poseMouth("open"), w = e.img.naturalWidth, h = e.img.naturalHeight;
      return { el: e.img, sx: w * (m.x - 0.06), sy: h * (m.y - 0.04), sw: w * 0.12, sh: h * 0.08 };
    };
    let curPose: PoseKey = "rest", prevPose: PoseKey = "rest", blend = 1;
    let speakStart = 0, wasSpeaking = false, smileUntil = 0;
    const seed = Math.floor(Math.random() * 1000);
    /** The posture to show now: the base while quiet, a smile as a line starts and ends, and a new gesture every few seconds while it talks. */
    const wantPose = (now: number): PoseKey => {
      if (speaking && !wasSpeaking) speakStart = now;
      if (!speaking && wasSpeaking) smileUntil = now + 1000;
      wasSpeaking = speaking;
      const has = (k: PoseKey) => Boolean(poseDrawable(k));
      if (speaking) {
        const t = now - speakStart;
        if (t < 1000 && has("smile")) return "smile";
        const g = gestureAt(t - 1000, GESTURE_KEYS.filter(has), seed);
        return g ?? "rest";
      }
      return now < smileUntil && has("smile") ? "smile" : "rest";
    };

    const still = (): Drawable | null => {
      const rp = poseDrawable("rest");
      if (rp && poseOn()) return rp; // the persona's avatar postures replace the photo and the video
      if (photoOk && img.width) return { el: img, w: img.width, h: img.height };
      if (lip && lipState === "ready") return { el: lip.ref, w: lip.vw, h: lip.vh }; // no photo: the quiet frame, kept as a picture, so the playing video is never drawn twice
      if (video && videoReady && lipState !== "busy" && video.videoWidth) return { el: video, w: video.videoWidth, h: video.videoHeight };
      return null;
    };
    // A dark blurred copy of the picture fills the sides when it is not 16:9.
    const makeBackdrop = (s: Drawable): HTMLCanvasElement | null => {
      const b = document.createElement("canvas");
      b.width = W; b.height = H;
      const bc = b.getContext("2d");
      if (!bc) return null;
      const k = Math.max(W / s.w, H / s.h);
      bc.filter = "blur(28px) brightness(0.5)";
      bc.drawImage(s.el, (W - s.w * k) / 2, (H - s.h * k) / 2, s.w * k, s.h * k);
      return b;
    };
    // The eyelid colour is skin from the cheek, read from the picture itself.
    const readSkin = (s: Drawable, at: { x: number; y: number }): string => {
      try {
        const c = document.createElement("canvas"); c.width = 1; c.height = 1;
        const cc = c.getContext("2d");
        if (cc) { cc.drawImage(s.el, s.w * at.x - 3, s.h * at.y - 3, 6, 6, 0, 0, 1, 1); const d = cc.getImageData(0, 0, 1, 1).data; return `rgb(${d[0]},${d[1]},${d[2]})`; }
      } catch { /* a picture the browser will not let us read keeps the default skin tone */ }
      return "rgb(205,165,140)";
    };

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
    let vmouth: Mouth | null = null;
    let pmouth: Mouth | null = null;
    let eyes: Eyes | null = null;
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
          vmouth = j.vmouth;
          pmouth = j.pmouth;
          for (const d of j.poses ?? []) openPose(d.key, d.at);
          eyes = j.eyes ?? null;
          if (j.video != null) openVideo(j.video);
          for (const it of j.items) { if (it.seq > since) { since = it.seq; queue.push(it); } }
          if (queue.length) void play();
        } else wait = 2500; // the meeting is not ready yet, or is over
      } catch { wait = 2500; }
      if (!stop) window.setTimeout(poll, wait);
    };
    void poll();

    // Live lip-sync on the video: a closed mouth from the quietest frame of the video itself, and a small grey picture of the still part of the face to follow the head.
    const TW = 64, TH = 48, RANGE = 10;
    type Lip = { ref: HTMLCanvasElement; refGray: Uint8Array; tr: { x: number; y: number; w: number; h: number }; m: Mouth; vw: number; vh: number; patch: HTMLCanvasElement; mask: HTMLCanvasElement };
    let lip: Lip | null = null;
    let lipState: "none" | "busy" | "ready" | "failed" = "none";
    let shift = { dx: 0, dy: 0 };
    const seek = (v: HTMLVideoElement, t: number) => new Promise<void>((resolve) => {
      const done = () => { v.removeEventListener("seeked", done); window.clearTimeout(g); resolve(); };
      const g = window.setTimeout(done, 1500);
      v.addEventListener("seeked", done);
      v.currentTime = t;
    });
    const grab = (v: CanvasImageSource, r: { x: number; y: number; w: number; h: number }, w: number, h: number, c: HTMLCanvasElement): Uint8Array => {
      c.width = w; c.height = h;
      const x = c.getContext("2d", { willReadFrequently: true })!;
      x.drawImage(v, r.x, r.y, r.w, r.h, 0, 0, w, h);
      return toGray(x.getImageData(0, 0, w, h).data);
    };
    const prepareLip = async (v: HTMLVideoElement): Promise<void> => {
      lipState = "busy";
      try {
        const m0 = vmouth ?? (photoOk ? mouth : DEFAULT_MOUTH);
        const vw = v.videoWidth, vh = v.videoHeight, dur = v.duration;
        // The owner marked the mouth on the picture at half a second; the quiet frame may have the head a little elsewhere, so note where the face is in both.
        const tr = trackRect(m0, vw, vh);
        await seek(v, Math.min(0.5, Math.max(0, (Number.isFinite(dur) ? dur : 1) - 0.1)));
        const placedGray = grab(v, tr, TW, TH, document.createElement("canvas"));
        const core = { x: vw * (m0.x - 0.07), y: vh * (m0.y - 0.035), w: vw * 0.14, h: vh * 0.07 };
        const probe = document.createElement("canvas");
        const n = Number.isFinite(dur) && dur > 4 ? Math.min(14, Math.floor(dur / 1.5)) : 1;
        let bestT = 0.2, bestO = Infinity;
        for (let i = 0; i < n && !stop; i++) {
          const t = n === 1 ? 0.2 : 0.4 + (i * (dur - 0.8)) / (n - 1);
          await seek(v, t);
          const o = openness(grab(v, core, 48, 24, probe));
          if (o < bestO) { bestO = o; bestT = t; }
        }
        await seek(v, bestT);
        const ref = document.createElement("canvas");
        ref.width = vw; ref.height = vh;
        ref.getContext("2d")!.drawImage(v, 0, 0);
        const refGray = grab(v, tr, TW, TH, document.createElement("canvas"));
        const moved = bestShift(placedGray, refGray, TW, TH, RANGE);
        const m: Mouth = { x: m0.x + (moved.dx * (tr.w / TW)) / vw, y: m0.y + (moved.dy * (tr.h / TH)) / vh };
        const pr = patchRect(m, vw, vh);
        const patch = document.createElement("canvas"); patch.width = Math.round(pr.w); patch.height = Math.round(pr.h);
        // A soft-edged oval: the patch fades into the video around it instead of showing a hard border.
        const mask = document.createElement("canvas"); mask.width = patch.width; mask.height = patch.height;
        const mc = mask.getContext("2d")!;
        mc.save(); mc.scale(mask.width / mask.height, 1);
        const gr = mc.createRadialGradient(mask.height / 2, mask.height / 2, 0, mask.height / 2, mask.height / 2, mask.height / 2);
        gr.addColorStop(0, "rgba(0,0,0,1)"); gr.addColorStop(0.68, "rgba(0,0,0,1)"); gr.addColorStop(1, "rgba(0,0,0,0)");
        mc.fillStyle = gr; mc.fillRect(0, 0, mask.height, mask.height); mc.restore();
        lip = { ref, refGray, tr, m, vw, vh, patch, mask };
        lipState = "ready";
        if (!photoOk) v.currentTime = bestT; // with no photo, the quiet frame is also the picture shown while the AI is not speaking
      } catch { lipState = "failed"; }
    };

    let opening = 0;
    let mix = 0; // 0 = the photo, 1 = the recorded video
    let lastSpoke = 0;
    let last = performance.now();
    let raf = 0;

    /** Starts the video when the AI starts to speak: somewhere in the middle of the recording, where the person is already talking and gesturing. */
    const startVideo = (now: number): void => {
      const v = video;
      if (!v || !videoReady || !v.paused) return;
      const fresh = now - lastSpoke > 4000; // lines close together carry on from where the video was
      if (fresh && Number.isFinite(v.duration) && v.duration > 12) v.currentTime = 0.5 + Math.random() * (v.duration - 10);
      void v.play().catch(() => undefined);
    };

    /** One picture of the person with the head moving, the jaw dropping to the voice (when `animate`), the mouth opening and the eyes blinking. `off` slides a posture picture so its face sits where the base's does. */
    const drawPerson = (s: Drawable, m: Mouth, alpha: number, mo: Motion, animate: boolean, eyesAt: Eyes | null, plate: MouthPlate | null, off: { dx: number; dy: number }): void => {
      const { dw, dh, dx: dx0, dy: dy0 } = fit(s);
      const k = dw / s.w, dx = dx0 - off.dx * k, dy = dy0 - off.dy * k;
      ctx.globalAlpha = alpha;
      // Breathing, swaying, turning and nodding like a person on camera: the picture tilts about the neck (low in the frame) and moves with the voice.
      ctx.save();
      ctx.translate(W / 2 + mo.dx, H * 0.98 + mo.dy);
      ctx.rotate(mo.rot);
      ctx.scale(mo.scale * 1.03, mo.scale * 1.03); // a touch larger, so a tilt never shows the edge of the picture
      ctx.translate(-W / 2, -H * 0.98);
      // The upper face stays; the part below the mouth is stretched down a little, so the jaw drops. The opening is drawn at the lips.
      const cutSrc = s.h * m.y, cutDst = dh * m.y;
      const drop = animate ? jawDrop(opening, dh) : 0;
      ctx.drawImage(s.el, 0, 0, s.w, cutSrc, dx, dy, dw, cutDst);
      ctx.drawImage(s.el, 0, cutSrc, s.w, s.h - cutSrc, dx, dy + cutDst, dw, dh - cutDst + drop);
      if (drop > 0.6) drawMouthInside(ctx, dx + dw * m.x, dy + cutDst + drop * 0.45, dw * 0.045 * (0.7 + 0.5 * opening), drop * 0.9 + 1, opening, plate);
      // Blinking: a lid the colour of the cheek closes over each eye for a moment, where the owner placed the eyes (else estimated from the mouth).
      if (mo.blink > 0.05 && mix < 0.5) {
        const ex0 = eyesAt?.x ?? m.x, ey0 = eyesAt?.y ?? m.y - EYES_ABOVE_MOUTH, gap = eyesAt?.gap ?? EYE_HALF_GAP;
        if (!skin) skin = readSkin(s, { x: ex0, y: (ey0 + m.y) / 2 });
        ctx.fillStyle = skin;
        ctx.globalAlpha = alpha * 0.92;
        for (const side of [-1, 1]) {
          ctx.beginPath();
          ctx.ellipse(dx + dw * (ex0 + side * gap), dy + dh * ey0, dw * gap * 0.5, dh * 0.016 * mo.blink + 0.5, 0, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.restore();
      ctx.globalAlpha = 1;
    };

    const fit = (s: Drawable) => { const k = Math.min(W / s.w, H / s.h); const dw = s.w * k, dh = s.h * k; return { dw, dh, dx: (W - dw) / 2, dy: (H - dh) / 2 }; };

    const frame = (now: number): void => {
      if (stop) return;
      const dt = Math.min(100, now - last);
      last = now;
      if (speaking) lastSpoke = now;

      if (videoReady && lipState === "none" && video && video.videoWidth) void prepareLip(video);
      const wantVideo = speaking && videoReady && (lipState === "ready" || lipState === "failed") && !poseOn();
      if (wantVideo) startVideo(now);
      mix += ((wantVideo ? 1 : 0) - mix) * Math.min(1, dt / 70); // a quick fade: two different poses blended for long look like a ghost
      if (!wantVideo && mix < 0.02 && video && !video.paused) video.pause();

      // With the real video on screen its own mouth moves, so ours stays shut; without it, the voice opens the jaw.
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
      const s = still();
      if (!s) {
        ctx.fillStyle = "#94a3b8"; ctx.font = "600 28px system-ui, sans-serif"; ctx.textAlign = "center";
        ctx.fillText("AI", W / 2, H / 2);
      } else {
        if (!backdrop) backdrop = makeBackdrop(s);
        if (backdrop) ctx.drawImage(backdrop, 0, 0);
        const mo = faceMotion(now, speaking, level);
        if (poseOn()) {
          // Avatar postures: one picture for the base, another for each gesture, changed with a quick cross-fade.
          const want = wantPose(now);
          if (want !== curPose) { prevPose = curPose; curPose = want; blend = 0; }
          blend = Math.min(1, blend + dt / 140);
          const draw = (k: PoseKey, alpha: number) => { const d = poseDrawable(k); if (d) drawPerson(d, poseMouth(k), alpha, mo, k !== "smile", null, plateOf(), poseImgs.get(k)?.shift ?? { dx: 0, dy: 0 }); };
          if (blend < 1) draw(prevPose, 1);
          draw(curPose, blend);
        } else drawPerson(s, mouth, 1, mo, true, eyes, null, { dx: 0, dy: 0 });
        // The recorded video, faded in over the photo while the AI speaks. It carries its own movement, so it is drawn as it is.
        if (video && videoReady && mix > 0.01 && video.videoWidth) {
          const v = { el: video as CanvasImageSource, w: video.videoWidth, h: video.videoHeight };
          const f = fit(v);
          ctx.globalAlpha = Math.min(1, mix);
          ctx.drawImage(video, f.dx, f.dy, f.dw, f.dh);
          if (lip && lipState === "ready" && lip.vw === video.videoWidth) {
            // Follow the head: how far the still part of the face has moved since the quiet frame was taken.
            const tr = lip.tr;
            const cur = grab(video, tr, TW, TH, trackCanvas);
            const s = bestShift(lip.refGray, cur, TW, TH, RANGE);
            shift = followShift(shift, { dx: s.dx * (tr.w / TW), dy: s.dy * (tr.h / TH) });
            // The quiet mouth, opened by the voice, laid over the video's own mouth.
            const pr = patchRect(lip.m, lip.vw, lip.vh);
            const pc = lip.patch.getContext("2d")!;
            const cut = lip.m.y * lip.vh - pr.y, drop = jawDrop(opening, lip.vh);
            pc.globalCompositeOperation = "source-over";
            pc.clearRect(0, 0, lip.patch.width, lip.patch.height);
            pc.drawImage(lip.ref, pr.x, pr.y, pr.w, cut, 0, 0, lip.patch.width, cut);
            pc.drawImage(lip.ref, pr.x, pr.y + cut, pr.w, pr.h - cut, 0, cut, lip.patch.width, pr.h - cut + drop);
            if (drop > 0.6) drawMouthInside(pc, lip.m.x * lip.vw - pr.x, cut + drop * 0.45, lip.vw * 0.045 * (0.7 + 0.5 * opening), drop * 0.9 + 1, opening);
            pc.globalCompositeOperation = "destination-in";
            pc.drawImage(lip.mask, 0, 0);
            pc.globalCompositeOperation = "source-over";
            const k = f.dw / lip.vw;
            ctx.drawImage(lip.patch, f.dx + (pr.x + shift.dx) * k, f.dy + (pr.y + shift.dy) * k, pr.w * k, pr.h * k);
          }
          ctx.globalAlpha = 1;
        }
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);

    return () => { stop = true; cancelAnimationFrame(raf); video?.pause(); void ac?.close().catch(() => undefined); };
  }, [id, token]);

  return (
    <div style={{ position: "fixed", inset: 0, background: "#0b0d10", overflow: "hidden" }}>
      <canvas ref={canvasRef} width={W} height={H} style={{ display: "block", width: W, height: H }} />
    </div>
  );
}
