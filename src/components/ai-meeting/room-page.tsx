"use client";

// A Cluvex meeting room, in the guest's browser. Calls between people are WebRTC (peer to peer); the server only passes the set-up messages and
// the AI's events (see lib/ai-meeting/room.ts). Everything a person types or says is shown as plain text, never as HTML.
import { useCallback, useEffect, useRef, useState } from "react";
import { BlockedAlert } from "@/components/ai-meeting/blocked-alert";
import { langOfText, sentencePieces } from "@/lib/ai-meeting/speech-text";
import type { BlockedKind } from "@/lib/ai-meeting/browser";
import type { DemoView, RoomEvent, SlideView } from "@/lib/ai-meeting/room";

interface PeerInfo { id: string; name: string; sharing?: string }
interface ChatLine { who: string; text: string; ai?: boolean }
interface Conn { pc: RTCPeerConnection; polite: boolean; making: boolean; ignore: boolean; streams: Map<string, MediaStream>; senders: RTCRtpSender[] }
interface JoinOk { ok: true; peer: string; name: string; seq: number; aiName: string; peers: PeerInfo[]; slide: SlideView | null; demo: DemoView | null; chat: RoomEvent[]; title: string; language: string; hasPhoto: boolean; iceServers: RTCIceServer[] }
const SPEECH_LANG: Record<string, string> = { English: "en-IN", Hinglish: "en-IN", Hindi: "hi-IN", Bengali: "bn-IN", Marathi: "mr-IN", Gujarati: "gu-IN", Tamil: "ta-IN", Telugu: "te-IN", Kannada: "kn-IN", Malayalam: "ml-IN", Punjabi: "pa-IN", Odia: "or-IN", Urdu: "ur-IN" };
type SpeechRec = { lang: string; continuous: boolean; interimResults: boolean; onresult: ((e: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null; onend: (() => void) | null; onerror: ((e: { error: string }) => void) | null; start(): void; stop(): void; abort(): void };
const panel: React.CSSProperties = { background: "#14141c", border: "1px solid #2a2a38", borderRadius: 12 };
const btn: React.CSSProperties = { background: "#232333", color: "#f4f4f8", border: "1px solid #3a3a4e", borderRadius: 10, padding: "8px 14px", cursor: "pointer", font: "inherit" };

/** The voices of this browser; they can load a moment after the page does. */
function loadVoices(synth: SpeechSynthesis): Promise<SpeechSynthesisVoice[]> {
  const have = synth.getVoices();
  if (have.length) return Promise.resolve(have);
  return new Promise((resolve) => {
    const done = () => { synth.removeEventListener("voiceschanged", done); resolve(synth.getVoices()); };
    synth.addEventListener("voiceschanged", done);
    setTimeout(done, 1500);
  });
}
function Video({ stream, muted, mirror, cover }: { stream: MediaStream | null; muted?: boolean; mirror?: boolean; cover?: boolean }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => { const v = ref.current; if (v && v.srcObject !== stream) { v.srcObject = stream; if (stream) void v.play().catch(() => undefined); } }, [stream]);
  return <video ref={ref} autoPlay playsInline muted={muted} style={{ width: "100%", height: "100%", objectFit: cover ? "cover" : "contain", transform: mirror ? "scaleX(-1)" : undefined, background: "#000" }} />;
}

export function RoomPage({ id, token }: { id: string; token: string }) {
  const base = `/api/ai-room/${encodeURIComponent(id)}/${encodeURIComponent(token)}`;
  const [phase, setPhase] = useState<"name" | "joining" | "in" | "ended" | "error">("name");
  const [access, setAccess] = useState<"unknown" | "live" | "waiting" | "ended">("unknown");
  const [waitingToJoin, setWaitingToJoin] = useState(false);
  const [name, setName] = useState("");
  const [err, setErr] = useState("");
  const [title, setTitle] = useState("Meeting");
  const [aiName, setAiName] = useState("AI");
  const [hasPhoto, setHasPhoto] = useState(false);
  const [peers, setPeers] = useState<PeerInfo[]>([]);
  const [chat, setChat] = useState<ChatLine[]>([]);
  const [text, setText] = useState("");
  const [slide, setSlide] = useState<SlideView | null>(null);
  const [demo, setDemo] = useState<DemoView | null>(null);
  const [shot, setShot] = useState<string | null>(null);
  const [aiSpeaking, setAiSpeaking] = useState(false);
  const [micOn, setMicOn] = useState(true);
  const [camOn, setCamOn] = useState(true);
  const [sharing, setSharing] = useState(false);
  const [blocked, setBlocked] = useState<BlockedKind | null>(null);
  const [voiceNote, setVoiceNote] = useState("");
  const [note, setNote] = useState("");
  const [, bump] = useState(0);
  const [local, setLocal] = useState<MediaStream | null>(null);
  const [screen, setScreen] = useState<MediaStream | null>(null);

  const me = useRef({ peer: "", name: "", lang: "en-IN", ice: [] as RTCIceServer[] });
  const conns = useRef(new Map<string, Conn>());
  const localRef = useRef<MediaStream | null>(null);
  const screenRef = useRef<MediaStream | null>(null);
  const peersRef = useRef<PeerInfo[]>([]);
  const alive = useRef(false);
  const micRef = useRef(true);
  const aiBusy = useRef(false);
  const aiQueue = useRef<{ text: string; clip?: string }[]>([]);
  const rec = useRef<SpeechRec | null>(null);
  const chatEnd = useRef<HTMLDivElement>(null);
  const sinceRef = useRef(0);
  const shotTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  const [askShare, setAskShare] = useState(false);
  const [reconnecting, setReconnecting] = useState(false);
  const nameRef = useRef("");
  const stopShots = useCallback(() => { if (shotTimer.current) { clearInterval(shotTimer.current); shotTimer.current = null; } }, []);

  const post = useCallback(async (action: string, body: object): Promise<{ ok?: boolean; [k: string]: unknown } | null> => {
    try { const r = await fetch(`${base}/${action}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }); return (await r.json()) as { ok?: boolean }; }
    catch { return null; }
  }, [base]);

  // ── The AI's voice: its audio when it has one, else this browser's own voice. One line at a time, and the microphone's transcriber waits meanwhile. ──
  // Browser speech is known to stop without ever saying it has finished (long text, a background tab, a missing voice). Every line therefore
  // has a time limit, is read in short pieces, and the room tells the server when it is speaking, so a stuck line can never silence the rest.
  const utterRef = useRef<SpeechSynthesisUtterance | null>(null);
  const reportSpeech = useCallback((busy: boolean) => { void post("speech", { peer: me.current.peer, busy }); }, [post]);
  const playClip = useCallback((id: string): Promise<void> => new Promise((resolve) => {
    const a = new Audio(`${base}/clip?id=${encodeURIComponent(id)}`);
    let over = false;
    let dog: ReturnType<typeof setTimeout> | null = null;
    const fin = () => { if (over) return; over = true; if (dog) clearTimeout(dog); resolve(); };
    const arm = (ms: number) => { if (dog) clearTimeout(dog); dog = setTimeout(() => { try { a.pause(); } catch { /* gone */ } fin(); }, ms); };
    arm(45_000);
    a.onloadedmetadata = () => arm((Number.isFinite(a.duration) ? a.duration : 30) * 1000 + 5000);
    a.onended = fin; a.onerror = fin;
    a.play().catch((e) => { if (e instanceof DOMException && e.name === "NotAllowedError") setBlocked("audio"); fin(); });
  }), [base]);
  const speakText = useCallback(async (text: string): Promise<void> => {
    const synth = typeof window !== "undefined" ? window.speechSynthesis : undefined;
    if (!synth) return;
    const lang = langOfText(text, me.current.lang);
    const voices = await loadVoices(synth);
    const want = lang.slice(0, 2).toLowerCase();
    const voice = voices.find((x) => x.lang.toLowerCase().replace("_", "-").startsWith(want));
    if (!voice && want !== "en") setVoiceNote(`This browser has no ${want === "hi" ? "Hindi" : lang} voice installed, so the AI may be silent. Install one in your system's language settings, or give the persona its own voice.`);
    else setVoiceNote("");
    for (const piece of sentencePieces(text)) {
      await new Promise<void>((resolve) => {
        const u = new SpeechSynthesisUtterance(piece);
        utterRef.current = u; // some browsers drop an utterance (and its end event) once it is garbage collected
        u.lang = voice ? voice.lang : lang;
        if (voice) u.voice = voice;
        let over = false;
        const fin = () => { if (over) return; over = true; clearTimeout(dog); resolve(); };
        const dog = setTimeout(() => { try { synth.cancel(); } catch { /* gone */ } fin(); }, Math.max(6000, piece.length * 120 + 4000));
        u.onend = fin; u.onerror = fin;
        try { if (synth.speaking || synth.pending) synth.cancel(); synth.resume(); synth.speak(u); } catch { fin(); }
      });
    }
  }, []);
  const playNext = useCallback(async () => {
    if (aiBusy.current) return;
    const item = aiQueue.current.shift();
    if (!item) { setAiSpeaking(false); reportSpeech(false); return; }
    aiBusy.current = true; setAiSpeaking(true); reportSpeech(true); rec.current?.abort();
    try {
      await Promise.race([item.clip ? playClip(item.clip) : speakText(item.text), new Promise<void>((r) => setTimeout(r, 90_000))]);
    } catch { /* one bad line must not stop the next */ }
    aiBusy.current = false;
    void playNext();
  }, [playClip, speakText, reportSpeech]);
  useEffect(() => { // while it is speaking, tell the server every few seconds, so a demo waits for the voice
    if (!aiSpeaking) return;
    const t = setInterval(() => reportSpeech(true), 10_000);
    return () => clearInterval(t);
  }, [aiSpeaking, reportSpeech]);

  // ── Calls between people ──
  const sendSignal = useCallback((to: string, data: unknown) => { void post("signal", { peer: me.current.peer, to, data }); }, [post]);
  const makeConn = useCallback((other: string): Conn => {
    const have = conns.current.get(other);
    if (have) return have;
    const pc = new RTCPeerConnection({ iceServers: me.current.ice });
    const c: Conn = { pc, polite: me.current.peer < other, making: false, ignore: false, streams: new Map(), senders: [] };
    conns.current.set(other, c);
    const lv = localRef.current;
    if (lv && lv.getTracks().length) for (const t of lv.getTracks()) pc.addTrack(t, lv);
    else { pc.addTransceiver("audio", { direction: "recvonly" }); pc.addTransceiver("video", { direction: "recvonly" }); }
    const sv = screenRef.current;
    if (sv) for (const t of sv.getVideoTracks()) c.senders.push(pc.addTrack(t, sv));
    pc.onicecandidate = (e) => { if (e.candidate) sendSignal(other, { candidate: e.candidate.toJSON() }); };
    pc.onnegotiationneeded = async () => {
      try { c.making = true; await pc.setLocalDescription(); sendSignal(other, { description: pc.localDescription }); }
      catch { /* the other side will retry */ } finally { c.making = false; }
    };
    pc.ontrack = (e) => { const s = e.streams[0]; if (s) { c.streams.set(s.id, s); s.onremovetrack = () => bump((n) => n + 1); bump((n) => n + 1); } };
    let retry: ReturnType<typeof setTimeout> | null = null;
    pc.onconnectionstatechange = () => {
      if (retry) { clearTimeout(retry); retry = null; }
      if (pc.connectionState === "failed") { try { pc.restartIce(); } catch { /* closed */ } }
      else if (pc.connectionState === "disconnected") retry = setTimeout(() => { if (pc.connectionState === "disconnected") { try { pc.restartIce(); } catch { /* closed */ } } }, 4000); // a short drop often heals itself; if not, try new routes
      bump((n) => n + 1);
    };
    return c;
  }, [sendSignal]);
  const handleSignal = useCallback(async (from: string, data: { description?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit }) => {
    const c = makeConn(from);
    const pc = c.pc;
    try {
      if (data.description) {
        const collision = data.description.type === "offer" && (c.making || pc.signalingState !== "stable");
        c.ignore = !c.polite && collision;
        if (c.ignore) return;
        await pc.setRemoteDescription(data.description);
        if (data.description.type === "offer") { await pc.setLocalDescription(); sendSignal(from, { description: pc.localDescription }); }
      } else if (data.candidate) {
        try { await pc.addIceCandidate(data.candidate); } catch (e) { if (!c.ignore) throw e; }
      }
    } catch { /* a bad message from one peer must not stop the room */ }
  }, [makeConn, sendSignal]);
  const dropConn = useCallback((other: string) => { const c = conns.current.get(other); if (c) { try { c.pc.close(); } catch { /* closed */ } conns.current.delete(other); } bump((n) => n + 1); }, []);

  // ── What the server tells us ──
  const apply = useCallback((ev: RoomEvent) => {
    if (ev.kind === "chat") setChat((c) => [...c.slice(-150), { who: ev.from, text: ev.text, ai: ev.ai }]);
    else if (ev.kind === "ai-say") { if (!ev.mute) { aiQueue.current.push({ text: ev.text, clip: ev.clip }); void playNext(); } }
    else if (ev.kind === "slide") setSlide(ev.slide);
    else if (ev.kind === "demo") setDemo(ev.demo);
    else if (ev.kind === "leave") dropConn(ev.peer);
    else if (ev.kind === "ended") { alive.current = false; setPhase("ended"); }
  }, [dropConn, playNext]);

  useEffect(() => {
    if (phase !== "in") return;
    alive.current = true;
    let since = sinceRef.current;
    /** The server forgot us (it restarted, or our connection was cut for a while): come back into the same meeting and call everyone again. */
    const rejoin = async (): Promise<"ok" | "ended" | "later"> => {
      const j = (await post("join", { name: nameRef.current })) as (JoinOk | { ok: false; error?: string; [k: string]: unknown }) | null;
      if (!j) return "later";
      if (!j.ok) return /ended/i.test(String(j.error ?? "")) ? "ended" : "later";
      for (const id of [...conns.current.keys()]) dropConn(id);
      me.current.peer = j.peer; me.current.ice = j.iceServers; setDemo(j.demo);
      sinceRef.current = j.seq; since = j.seq;
      peersRef.current = j.peers; setPeers(j.peers); setSlide(j.slide);
      for (const p of j.peers) makeConn(p.id);
      if (screenRef.current) void post("share", { peer: j.peer, on: true, streamId: screenRef.current.id });
      return "ok";
    };
    void (async () => {
      let failSince = 0;
      while (alive.current) {
        try {
          const r = await fetch(`${base}/poll?peer=${encodeURIComponent(me.current.peer)}&since=${since}`, { cache: "no-store" });
          if (r.status === 410 || r.status === 404) {
            setReconnecting(true);
            if (!failSince) failSince = Date.now();
            const res = await rejoin();
            if (res === "ended") { alive.current = false; setPhase("ended"); return; }
            if (res === "ok") { failSince = 0; setReconnecting(false); continue; }
            if (Date.now() - failSince > 180_000) { setErr("The connection to the room was lost."); alive.current = false; setPhase("error"); return; }
            await new Promise((x) => setTimeout(x, 2000));
            continue;
          }
          const j = (await r.json()) as { ok: boolean; events: RoomEvent[]; signals: { from: string; data: { description?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit } }[]; peers: PeerInfo[]; seq: number; ended: boolean };
          failSince = 0; setReconnecting(false);
          since = j.seq; sinceRef.current = j.seq;
          peersRef.current = j.peers; setPeers(j.peers);
          for (const s of j.signals) await handleSignal(s.from, s.data);
          for (const ev of j.events) apply(ev);
          if (j.ended) { alive.current = false; setPhase("ended"); return; }
        } catch {
          // Our own connection dropped (wifi, a tunnel restart). Keep trying for up to three minutes before giving up.
          setReconnecting(true);
          if (!failSince) failSince = Date.now();
          if (Date.now() - failSince > 180_000) { setErr("The connection to the room was lost."); alive.current = false; setPhase("error"); return; }
          await new Promise((x) => setTimeout(x, 1500));
        }
      }
    })();
    return () => { alive.current = false; };
  }, [phase, base, apply, handleSignal, post, dropConn, makeConn]);

  // The AI's live demo: pictures of the app it is running, fetched as soon as a newer one exists.
  const demoOn = Boolean(demo) && phase === "in";
  useEffect(() => {
    if (!demoOn) { setShot(null); return; }
    let stop = false, since = 0, last: string | null = null;
    void (async () => {
      while (!stop) {
        try {
          const r = await fetch(`${base}/demoframe?peer=${encodeURIComponent(me.current.peer)}&since=${since}`, { cache: "no-store" });
          if (stop) return;
          if (r.status === 200) { since = Number(r.headers.get("X-Frame-Seq")) || since + 1; const u = URL.createObjectURL(await r.blob()); setShot(u); if (last) URL.revokeObjectURL(last); last = u; }
          else if (r.status !== 204) await new Promise((x) => setTimeout(x, 1500));
        } catch { await new Promise((x) => setTimeout(x, 1500)); }
      }
    })();
    return () => { stop = true; if (last) URL.revokeObjectURL(last); };
  }, [demoOn, base]);
  useEffect(() => { chatEnd.current?.scrollIntoView({ block: "nearest" }); }, [chat.length]);

  // ── Your voice, turned into text by your browser and passed to the AI ──
  const startRec = useCallback(() => {
    const W = window as unknown as { SpeechRecognition?: new () => SpeechRec; webkitSpeechRecognition?: new () => SpeechRec };
    const Ctor = W.SpeechRecognition ?? W.webkitSpeechRecognition;
    if (!Ctor) { setNote("This browser can't turn your voice into text for the AI. Type in the chat to talk to it (Chrome, Edge and Safari can listen)."); return; }
    if (rec.current) return;
    const r = new Ctor();
    r.lang = me.current.lang; r.continuous = true; r.interimResults = false;
    r.onresult = (e) => {
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const res = e.results[i];
        if (res.isFinal && !aiBusy.current) { const t = res[0].transcript.trim(); if (t) void post("say", { peer: me.current.peer, text: t }); }
      }
    };
    r.onerror = (e) => { if (e.error === "not-allowed" || e.error === "service-not-allowed") { setBlocked("mic"); micRef.current = false; } };
    r.onend = () => { rec.current = null; if (alive.current && micRef.current && !aiBusy.current) setTimeout(startRec, 300); };
    rec.current = r;
    try { r.start(); } catch { rec.current = null; }
  }, [post]);
  useEffect(() => { // restart the transcriber after the AI finishes speaking
    if (phase === "in" && !aiSpeaking && micOn && !rec.current) startRec();
  }, [aiSpeaking, micOn, phase, startRec]);

  const getMedia = async (): Promise<MediaStream | null> => {
    if (!navigator.mediaDevices?.getUserMedia) { setBlocked("mic"); return null; }
    try { return await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true }, video: { width: { ideal: 640 }, height: { ideal: 360 } } }); }
    catch {
      try { const a = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); setBlocked("video"); setCamOn(false); return a; }
      catch { setBlocked("mic"); return null; }
    }
  };

  // Before anyone is asked for a microphone: is the meeting waiting for its host, running, or over? Checked again every few seconds until a person is in.
  useEffect(() => {
    if (phase !== "name") return;
    let stop = false;
    const look = async (): Promise<void> => {
      try {
        const r = await fetch(`${base}/status`, { cache: "no-store" });
        const j = (await r.json()) as { ok?: boolean; state?: "live" | "waiting" | "ended" };
        if (!stop && j.ok && j.state) setAccess(j.state);
        else if (!stop && r.status === 404) setErr("This meeting link is not valid or has expired. Ask the host for a new one.");
      } catch { /* a bad moment on the network: try again */ }
    };
    void look();
    const t = setInterval(() => void look(), 3000);
    return () => { stop = true; clearInterval(t); };
  }, [phase, base]);

  const join = async () => {
    const nm = name.trim();
    nameRef.current = nm;
    if (!nm) { setErr("Enter your name."); return; }
    if (access === "ended") return;
    if (access === "waiting") { setErr(""); setWaitingToJoin(true); return; } // let the person in by themselves when the host starts
    setWaitingToJoin(false);
    setErr(""); setPhase("joining");
    const stream = await getMedia();
    localRef.current = stream; setLocal(stream);
    const j = (await post("join", { name: nm })) as (JoinOk | { ok: false; error?: string }) | null;
    if (!j || !j.ok) { setErr((j as { error?: string } | null)?.error ?? "Could not join. Check the link."); stream?.getTracks().forEach((t) => t.stop()); localRef.current = null; setLocal(null); setPhase("name"); return; }
    me.current = { peer: j.peer, name: j.name, lang: SPEECH_LANG[j.language] ?? "en-IN", ice: j.iceServers };
    sinceRef.current = j.seq;
    setTitle(j.title); setAiName(j.aiName); setHasPhoto(j.hasPhoto); setSlide(j.slide); setDemo(j.demo);
    peersRef.current = j.peers; setPeers(j.peers);
    setChat(j.chat.filter((e): e is Extract<RoomEvent, { kind: "chat" }> => e.kind === "chat").map((e) => ({ who: e.from, text: e.text, ai: e.ai })));
    for (const p of j.peers) makeConn(p.id); // the newcomer calls everyone already in
    setPhase("in");
  };

  useEffect(() => { if (waitingToJoin && access === "live" && phase === "name") void join(); }); // the host started: join without another click

  const leave = useCallback(() => {
    alive.current = false;
    if (me.current.peer) navigator.sendBeacon?.(`${base}/leave`, new Blob([JSON.stringify({ peer: me.current.peer })], { type: "application/json" }));
    rec.current?.abort(); rec.current = null;
    for (const id of [...conns.current.keys()]) dropConn(id);
    localRef.current?.getTracks().forEach((t) => t.stop());
    screenRef.current?.getTracks().forEach((t) => t.stop());
    stopShots();
    window.speechSynthesis?.cancel();
  }, [base, dropConn, stopShots]);
  useEffect(() => { const f = () => leave(); window.addEventListener("pagehide", f); return () => { window.removeEventListener("pagehide", f); }; }, [leave]);
  const hangUp = () => { leave(); setPhase("ended"); };

  const toggleMic = () => { const on = !micOn; setMicOn(on); micRef.current = on; localRef.current?.getAudioTracks().forEach((t) => { t.enabled = on; }); if (!on) { rec.current?.abort(); rec.current = null; } };
  const toggleCam = async () => {
    const on = !camOn;
    const tracks = localRef.current?.getVideoTracks() ?? [];
    if (on && !tracks.length) { // the camera was blocked at the start: try again, and send it to everyone
      try {
        const v = await navigator.mediaDevices.getUserMedia({ video: true });
        const t = v.getVideoTracks()[0];
        if (!localRef.current) { localRef.current = new MediaStream(); setLocal(localRef.current); }
        localRef.current.addTrack(t);
        for (const c of conns.current.values()) c.pc.addTrack(t, localRef.current);
        setBlocked(null);
      } catch { setBlocked("video"); return; }
    }
    tracks.forEach((t) => { t.enabled = on; });
    setCamOn(on); bump((n) => n + 1);
  };
  const stopShare = useCallback(() => {
    stopShots();
    const s = screenRef.current;
    if (!s) return;
    s.getTracks().forEach((t) => t.stop());
    for (const c of conns.current.values()) { for (const snd of c.senders) { try { c.pc.removeTrack(snd); } catch { /* closed */ } } c.senders = []; }
    screenRef.current = null; setScreen(null); setSharing(false);
    void post("share", { peer: me.current.peer, on: false });
  }, [post, stopShots]);
  /** The AI looks at a shared screen: every few seconds a small picture of it goes to the server (never stored), the AI's model reads the latest one when it answers. */
  const startShots = (s: MediaStream) => {
    stopShots();
    const v = document.createElement("video");
    v.muted = true; v.playsInline = true; v.srcObject = s;
    void v.play().catch(() => undefined);
    const canvas = document.createElement("canvas");
    const snap = () => {
      if (!v.videoWidth || !v.videoHeight) return;
      for (const [maxW, q] of [[1280, 0.6], [960, 0.5], [720, 0.45]] as const) {
        const k = Math.min(1, maxW / v.videoWidth);
        canvas.width = Math.round(v.videoWidth * k); canvas.height = Math.round(v.videoHeight * k);
        canvas.getContext("2d")?.drawImage(v, 0, 0, canvas.width, canvas.height);
        const url = canvas.toDataURL("image/jpeg", q);
        if (url.length < 400_000) { void post("frame", { peer: me.current.peer, image: url }); return; }
      }
    };
    setTimeout(snap, 800);
    shotTimer.current = setInterval(snap, 5000);
  };
  const startShare = async () => {
    if (!navigator.mediaDevices?.getDisplayMedia) { setNote("This browser can't share a screen."); return; }
    try {
      const s = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
      screenRef.current = s; setScreen(s); setSharing(true);
      for (const c of conns.current.values()) for (const t of s.getVideoTracks()) c.senders.push(c.pc.addTrack(t, s));
      s.getVideoTracks()[0].onended = () => stopShare();
      void post("share", { peer: me.current.peer, on: true, streamId: s.id });
      startShots(s);
    } catch { /* cancelled by the person */ }
  };
  const send = () => { const t = text.trim(); if (!t) return; setText(""); void post("say", { peer: me.current.peer, text: t, typed: true }); };

  // ── What is on the big stage ──
  const sharer = peers.find((p) => p.sharing && p.id !== me.current.peer);
  const remoteOf = (peerId: string): { camera: MediaStream | null; shared: MediaStream | null } => {
    const c = conns.current.get(peerId);
    const info = peers.find((p) => p.id === peerId);
    let camera: MediaStream | null = null, shared: MediaStream | null = null;
    for (const [sid, s] of c?.streams ?? []) { if (info?.sharing && sid === info.sharing) shared = s; else camera = s; }
    return { camera, shared };
  };
  const sharedStream = sharer ? remoteOf(sharer.id).shared : null;
  const initial = (n: string) => (n.trim()[0] ?? "?").toUpperCase();

  if (phase === "ended" || phase === "error") {
    return <main style={{ minHeight: "100vh", display: "grid", placeItems: "center", background: "#0b0b10", color: "#f4f4f8", fontFamily: "system-ui, sans-serif", padding: 24, textAlign: "center" }}><div><h1 style={{ fontSize: 28 }}>{phase === "ended" ? "The meeting has ended" : "Disconnected"}</h1><p style={{ opacity: 0.7 }}>{err || "You can close this tab."}</p></div></main>;
  }
  if ((phase === "name" || phase === "joining") && access === "ended") {
    return (
      <main style={{ minHeight: "100vh", display: "grid", placeItems: "center", background: "#0b0b10", color: "#f4f4f8", fontFamily: "system-ui, sans-serif", padding: 16 }}>
        <div role="alert" style={{ ...panel, padding: 24, width: 380, maxWidth: "100%", display: "flex", flexDirection: "column", gap: 10 }}>
          <h1 style={{ fontSize: 22, margin: 0 }}>This meeting has ended</h1>
          <p style={{ margin: 0, opacity: 0.75, fontSize: 14 }}>This link belongs to a meeting that is over, so it can not be joined again. Ask the host for the link of the new meeting.</p>
        </div>
      </main>
    );
  }
  if (phase === "name" || phase === "joining") {
    return (
      <main style={{ minHeight: "100vh", display: "grid", placeItems: "center", background: "#0b0b10", color: "#f4f4f8", fontFamily: "system-ui, sans-serif", padding: 16 }}>
        <form onSubmit={(e) => { e.preventDefault(); void join(); }} style={{ ...panel, padding: 24, width: 380, maxWidth: "100%", display: "flex", flexDirection: "column", gap: 12 }}>
          <h1 style={{ fontSize: 22, margin: 0 }}>Join the meeting</h1>
          <p style={{ margin: 0, opacity: 0.7, fontSize: 14 }}>Your browser will ask to use your microphone and camera. An AI takes part in this meeting, and what is said is transcribed.</p>
          <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 14 }}>Your name
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} autoFocus placeholder="Your name" style={{ background: "#0b0b10", color: "#f4f4f8", border: "1px solid #3a3a4e", borderRadius: 8, padding: "10px 12px", font: "inherit" }} />
          </label>
          {access === "waiting" ? <div role="status" style={{ fontSize: 14, color: "#fbbf24" }}>{waitingToJoin ? "Waiting for the host to start the meeting. You will be let in as soon as it starts, so stay on this page." : "The host has not started this meeting yet. Enter your name and press Join: you will be let in as soon as it starts."}</div> : null}
          {err ? <div role="alert" style={{ color: "#f87171", fontSize: 14 }}>{err}</div> : null}
          {blocked ? <BlockedAlert kind={blocked} onClose={() => setBlocked(null)} /> : null}
          {voiceNote ? <div role="status" style={{ fontSize: 12, color: "#fbbf24", padding: "4px 0" }}>{voiceNote}</div> : null}
          <button type="submit" disabled={phase === "joining" || waitingToJoin} style={{ ...btn, background: "#4f46e5", borderColor: "#4f46e5" }}>{phase === "joining" ? "Joining…" : waitingToJoin ? "Waiting for the host…" : "Join"}</button>
        </form>
      </main>
    );
  }

  const tiles: { key: string; label: string; node: React.ReactNode; glow?: boolean }[] = [];
  tiles.push({ key: "ai", label: aiName, glow: aiSpeaking, node: hasPhoto
    // eslint-disable-next-line @next/next/no-img-element
    ? <img src={`${base}/photo`} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
    : <div style={{ display: "grid", placeItems: "center", height: "100%", fontSize: 44, background: "#2b2b44" }}>{initial(aiName)}</div> });
  tiles.push({ key: "me", label: `${me.current.name} (you)`, node: local && camOn && local.getVideoTracks().length ? <Video stream={local} muted mirror cover /> : <div style={{ display: "grid", placeItems: "center", height: "100%", fontSize: 40, background: "#232333" }}>{initial(me.current.name)}</div> });
  for (const p of peers) { if (p.id === me.current.peer) continue; const r = remoteOf(p.id); tiles.push({ key: p.id, label: p.name, node: r.camera ? <Video stream={r.camera} cover /> : <div style={{ display: "grid", placeItems: "center", height: "100%", fontSize: 40, background: "#232333" }}>{initial(p.name)}</div> }); }

  return (
    <main style={{ height: "100vh", display: "flex", flexDirection: "column", background: "#0b0b10", color: "#f4f4f8", fontFamily: "system-ui, sans-serif" }}>
      <header style={{ padding: "10px 16px", display: "flex", gap: 12, alignItems: "center", borderBottom: "1px solid #2a2a38" }}>
        <b style={{ flex: 1 }}>{title}</b>
        <span style={{ fontSize: 13, opacity: 0.7 }}>{peers.length} {peers.length === 1 ? "person" : "people"} + {aiName}</span>
      </header>
      {reconnecting ? <div role="status" style={{ padding: "6px 16px", fontSize: 13, color: "#fbbf24" }}>Reconnecting… the meeting is still on. Your call will come back by itself.</div> : null}
      {blocked ? <div style={{ padding: "8px 16px" }}><BlockedAlert kind={blocked} onClose={() => setBlocked(null)} /></div> : null}
      {askShare ? (
        <div role="dialog" aria-label="Share your screen" style={{ margin: "8px 16px", ...panel, padding: 12, display: "grid", gap: 8, fontSize: 14 }}>
          <b>{aiName} will look at what you share</b>
          <span style={{ opacity: 0.8 }}>While you share, a small picture of your screen is sent every few seconds to the AI&apos;s model so it can answer questions about it. Pictures are not saved. Close anything private first, and choose a single window or tab if you can.</span>
          <div style={{ display: "flex", gap: 8 }}><button type="button" style={{ ...btn, background: "#4f46e5", borderColor: "#4f46e5" }} onClick={() => { setAskShare(false); void startShare(); }}>Share my screen</button><button type="button" style={btn} onClick={() => setAskShare(false)}>Cancel</button></div>
        </div>
      ) : null}
      {sharer || sharing ? <div role="status" style={{ padding: "4px 16px", fontSize: 13, color: "#34d399" }}>{aiName} can see {sharing ? "your" : `${sharer?.name}'s`} shared screen and answer questions about it.</div> : null}
      {note ? <div role="status" style={{ padding: "6px 16px", fontSize: 13, opacity: 0.8 }}>{note}</div> : null}
      <div style={{ flex: 1, display: "flex", gap: 12, padding: 12, minHeight: 0, flexWrap: "wrap" }}>
        <section style={{ flex: "1 1 520px", minWidth: 0, display: "flex", flexDirection: "column", gap: 10 }}>
          <div style={{ ...panel, flex: 1, minHeight: 260, overflow: "hidden", display: "grid", placeItems: "center" }}>
            {demo ? (
              <div style={{ position: "relative", width: "100%", height: "100%", background: "#000" }}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {shot ? <img src={shot} alt={`Live demo: ${demo.title}`} style={{ width: "100%", height: "100%", objectFit: "contain", display: "block" }} /> : <div style={{ display: "grid", placeItems: "center", height: "100%", opacity: 0.7 }}>Starting the demo…</div>}
                <span style={{ position: "absolute", left: 10, top: 8, fontSize: 12, background: "rgba(0,0,0,.65)", padding: "2px 8px", borderRadius: 6 }}>Live demo: {demo.title} · step {Math.min(demo.step + 1, demo.total)} of {demo.total}{demo.state === "paused" ? " · paused" : demo.state === "done" ? " · finished" : ""}</span>
              </div>
            )
              : sharedStream ? <Video stream={sharedStream} />
              : screen ? <div style={{ opacity: 0.75, textAlign: "center" }}>You are sharing your screen.</div>
              : slide ? (
                <div style={{ width: "100%", height: "100%", padding: "4% 6%", display: "flex", flexDirection: "column", boxSizing: "border-box", background: "#0b0b10" }}>
                  <h2 style={{ fontSize: "clamp(20px, 3.2vw, 44px)", margin: "0 0 16px" }}>{slide.title}</h2>
                  <ul style={{ margin: 0, paddingLeft: 28, fontSize: "clamp(14px, 2vw, 28px)", lineHeight: 1.45, display: "flex", flexDirection: "column", gap: 10 }}>{slide.bullets.map((b, i) => <li key={i}>{b}</li>)}</ul>
                  <footer style={{ marginTop: "auto", display: "flex", justifyContent: "space-between", fontSize: 14, opacity: 0.55 }}><span>{slide.deck}</span><span>{slide.index + 1} / {slide.total}</span></footer>
                </div>
              ) : <div style={{ opacity: 0.6 }}>Nothing is being shared</div>}
          </div>
          <div style={{ display: "flex", gap: 8, overflowX: "auto" }}>
            {tiles.map((t) => (
              <div key={t.key} style={{ ...panel, width: 160, height: 100, flex: "0 0 auto", overflow: "hidden", position: "relative", outline: t.glow ? "3px solid #34d399" : undefined }}>
                {t.node}
                <span style={{ position: "absolute", left: 6, bottom: 4, fontSize: 12, background: "rgba(0,0,0,.6)", padding: "1px 6px", borderRadius: 6 }}>{t.label}</span>
              </div>
            ))}
          </div>
          <div style={{ display: "flex", gap: 8, justifyContent: "center", flexWrap: "wrap" }}>
            <button type="button" style={{ ...btn, background: micOn ? "#232333" : "#7f1d1d" }} onClick={toggleMic}>{micOn ? "Mute" : "Unmute"}</button>
            <button type="button" style={{ ...btn, background: camOn ? "#232333" : "#7f1d1d" }} onClick={() => void toggleCam()}>{camOn ? "Camera off" : "Camera on"}</button>
            <button type="button" style={btn} onClick={() => (sharing ? stopShare() : setAskShare(true))}>{sharing ? "Stop sharing" : "Share screen"}</button>
            <button type="button" style={{ ...btn, background: "#b91c1c", borderColor: "#b91c1c" }} onClick={hangUp}>Leave</button>
          </div>
        </section>
        <aside style={{ ...panel, flex: "0 0 300px", width: 300, maxWidth: "100%", minHeight: 240, display: "flex", flexDirection: "column" }}>
          <div style={{ padding: "8px 12px", borderBottom: "1px solid #2a2a38", fontWeight: 600 }}>Chat</div>
          <div style={{ flex: 1, overflowY: "auto", padding: 10, display: "flex", flexDirection: "column", gap: 8, fontSize: 14 }}>
            {chat.length === 0 ? <div style={{ opacity: 0.5 }}>Say something or type below. {aiName} is listening.</div> : null}
            {chat.map((c, i) => <div key={i}><b style={{ color: c.ai ? "#34d399" : "#a5b4fc" }}>{c.who}</b><div style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{c.text}</div></div>)}
            <div ref={chatEnd} />
          </div>
          <form onSubmit={(e) => { e.preventDefault(); send(); }} style={{ display: "flex", gap: 6, padding: 8, borderTop: "1px solid #2a2a38" }}>
            <input value={text} onChange={(e) => setText(e.target.value)} maxLength={500} placeholder="Type a message" aria-label="Message" style={{ flex: 1, minWidth: 0, background: "#0b0b10", color: "#f4f4f8", border: "1px solid #3a3a4e", borderRadius: 8, padding: "8px 10px", font: "inherit" }} />
            <button type="submit" style={btn}>Send</button>
          </form>
        </aside>
      </div>
    </main>
  );
}
