"use client";

// Shared "Install app" behaviour for the owner Store Studio and the public shop.
// Chrome / Edge / Samsung Internet (laptop + Android) fire `beforeinstallprompt`;
// calling prompt() on it opens the browser's own "Install app" dialog
// (Install → "Installing app…"). The event can fire before a component mounts,
// so it's captured once at module level. iOS Safari and browsers without the
// event get a short Add-to-Home-Screen / browser-menu guide instead.

import { useEffect, useState } from "react";

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform?: string }>;
}

let deferred: BeforeInstallPromptEvent | null = null;
let installed = false;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());

if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferred = e as BeforeInstallPromptEvent;
    notify();
  });
  window.addEventListener("appinstalled", () => {
    deferred = null;
    installed = true;
    notify();
  });
}

export type InstallResult = "accepted" | "dismissed" | "unavailable";

function isStandalone(): boolean {
  if (typeof window === "undefined") return false;
  return (
    window.matchMedia?.("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

export function isIOSDevice(): boolean {
  return typeof navigator !== "undefined" && /iPhone|iPad|iPod/i.test(navigator.userAgent);
}

export function isAndroidDevice(): boolean {
  return typeof navigator !== "undefined" && /Android/i.test(navigator.userAgent);
}

/** Opens the browser's native install dialog when one is available. */
export async function promptInstall(): Promise<InstallResult> {
  const ev = deferred;
  if (!ev) return "unavailable";
  deferred = null; // a prompt event can only be used once
  notify();
  await ev.prompt();
  const choice = await ev.userChoice;
  if (choice.outcome === "dismissed") return "dismissed";
  installed = true;
  notify();
  return "accepted";
}

export function useInstallState(): { canPrompt: boolean; installed: boolean } {
  const [, force] = useState(0);
  useEffect(() => {
    const l = () => force((n) => n + 1);
    listeners.add(l);
    return () => {
      listeners.delete(l);
    };
  }, []);
  return { canPrompt: deferred !== null, installed: installed || isStandalone() };
}

/** Fallback guide when the browser can't show its own install dialog. */
export function InstallGuide({ name, onClose, apkUrl }: { name: string; onClose: () => void; apkUrl?: string }) {
  const ios = isIOSDevice();
  const android = isAndroidDevice();
  const steps = ios
    ? ["Tap the Share button in Safari.", "Scroll and choose “Add to Home Screen”.", "Tap Add — the app appears on your home screen."]
    : android
      ? ["Tap the ⋮ menu in Chrome.", "Choose “Install app” (or “Add to Home screen”).", "Tap Install."]
      : [
          "Click the install icon at the right end of the address bar, or open the ⋮ menu.",
          "Choose “Install app”.",
          "Click Install — the app opens in its own window.",
        ];
  return (
    <div
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      style={{ position: "fixed", inset: 0, zIndex: 2000, background: "rgba(2,6,23,0.6)", display: "grid", placeItems: "center", padding: "1rem" }}
    >
      <div
        role="dialog"
        aria-label="Install app"
        style={{ width: "100%", maxWidth: 380, background: "#FFFFFF", color: "#1F2937", borderRadius: 18, padding: "1.25rem 1.4rem", boxShadow: "0 20px 50px rgba(0,0,0,0.35)" }}
      >
        <div style={{ fontSize: "1.05rem", fontWeight: 700 }}>Install {name}</div>
        <div style={{ fontSize: "0.8rem", color: "#6B7280", marginTop: 4 }}>
          Your browser needs a couple of taps to add this app.
        </div>
        <ol style={{ margin: "0.9rem 0 0", paddingLeft: "1.2rem", fontSize: "0.85rem", lineHeight: 1.7 }}>
          {steps.map((s) => (
            <li key={s}>{s}</li>
          ))}
        </ol>
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: "1.2rem" }}>
          {android && apkUrl ? (
            <a
              href={apkUrl}
              style={{ padding: "0.5rem 1rem", borderRadius: 999, border: "1px solid #CBD5E1", color: "#1F2937", fontSize: "0.82rem", fontWeight: 600, textDecoration: "none" }}
            >
              Download APK
            </a>
          ) : null}
          <button
            type="button"
            onClick={onClose}
            style={{ padding: "0.5rem 1.2rem", borderRadius: 999, border: "none", background: "#2563EB", color: "#FFFFFF", fontSize: "0.82rem", fontWeight: 700, cursor: "pointer" }}
          >
            Got it
          </button>
        </div>
      </div>
    </div>
  );
}
