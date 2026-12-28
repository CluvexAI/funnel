"use client";

// Cluvex AI Assistant voice, using the browser's own speech recognition and speech synthesis (no server, no cost).
// Support is found after the page mounts, so the first render is the same on the server and in the browser.
//
// listen():  one turn of listening. When the person stops talking the browser ends the turn and onFinal gets the whole sentence;
//            onSilence runs when nothing was heard, onError when the microphone is blocked or broken.
// speak():   reads a reply aloud; onDone runs when it has finished (or could not start), so the screen can listen again.

import { useCallback, useEffect, useRef, useState } from "react";
import type { Language } from "@/lib/assistant/limits";

interface Recognition {
  lang: string; interimResults: boolean; continuous: boolean;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onend: (() => void) | null; onerror: ((e: { error?: string }) => void) | null;
  start(): void; stop(): void; abort(): void;
}
type RecognitionCtor = new () => Recognition;
type Win = { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };

export const VOICE_LOCALE: Record<Language, string> = { en: "en-IN", hi: "hi-IN", hinglish: "en-IN" };
/** Errors that mean "stop trying", as opposed to "nothing was said". */
export const FATAL_VOICE_ERRORS = ["not-allowed", "service-not-allowed", "audio-capture", "language-not-supported"];

export interface ListenHandlers { onFinal: (text: string) => void; onSilence: () => void; onError: (code: string) => void }

export function useVoice(language: Language) {
  const [canListen, setCanListen] = useState(false);
  const [canSpeak, setCanSpeak] = useState(false);
  const [listening, setListening] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const rec = useRef<Recognition | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const w = window as unknown as Win;
    setCanListen(Boolean(w.SpeechRecognition ?? w.webkitSpeechRecognition));
    setCanSpeak("speechSynthesis" in window);
    return () => { rec.current?.abort(); window.speechSynthesis?.cancel(); if (timer.current) clearTimeout(timer.current); };
  }, []);

  /** Ends the current turn without sending what was heard. */
  const stop = useCallback(() => { const r = rec.current; rec.current = null; r?.abort(); setListening(false); }, []);

  const listen = useCallback((h: ListenHandlers) => {
    const w = window as unknown as Win;
    const Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
    if (!Ctor) { h.onError("unsupported"); return; }
    const r = new Ctor();
    let heard = "", failed = false;
    r.lang = VOICE_LOCALE[language];
    r.interimResults = false;
    r.continuous = false;
    r.onresult = (e) => { heard = Array.from(e.results).map((x) => x[0]?.transcript ?? "").join(" ").trim(); };
    r.onerror = (e) => { const code = e.error ?? "error"; if (code === "aborted") return; if (code === "no-speech") return; failed = true; setListening(false); h.onError(code); };
    r.onend = () => {
      if (rec.current !== r) return; // stopped on purpose: nothing is sent
      rec.current = null;
      setListening(false);
      if (failed) return;
      if (heard) h.onFinal(heard); else h.onSilence();
    };
    rec.current = r;
    setListening(true);
    try { r.start(); } catch { rec.current = null; setListening(false); h.onError("start-failed"); }
  }, [language]);

  const hush = useCallback(() => { window.speechSynthesis?.cancel(); setSpeaking(false); if (timer.current) { clearTimeout(timer.current); timer.current = null; } }, []);

  const speak = useCallback((text: string, onDone?: () => void) => {
    if (!("speechSynthesis" in window)) { onDone?.(); return; }
    hush();
    const say = text.slice(0, 600);
    const u = new SpeechSynthesisUtterance(say);
    u.lang = VOICE_LOCALE[language === "hinglish" ? "en" : language];
    let finished = false;
    const done = () => { if (finished) return; finished = true; if (timer.current) { clearTimeout(timer.current); timer.current = null; } setSpeaking(false); onDone?.(); };
    u.onend = done; u.onerror = done;
    // Some browsers never report the end of a long reply: do not leave the conversation waiting.
    timer.current = setTimeout(done, Math.min(25_000, say.length * 90 + 3000));
    setSpeaking(true);
    window.speechSynthesis.speak(u);
  }, [language, hush]);

  return { canListen, canSpeak, listening, speaking, listen, stop, speak, hush };
}
