"use client";

import { useRef } from "react";

/** Six boxes in two groups of three. Typing advances, Backspace goes back, pasting a whole code fills every box. */
export function CodeInput({ value, onChange, onComplete, disabled }: { value: string; onChange: (v: string) => void; onComplete?: (v: string) => void; disabled?: boolean }) {
  const refs = useRef<Array<HTMLInputElement | null>>([]);
  const digits = value.padEnd(6, " ").split("");

  const commit = (next: string) => {
    const clean = next.replace(/\D/g, "").slice(0, 6);
    onChange(clean);
    if (clean.length === 6) onComplete?.(clean);
  };
  const focus = (i: number) => refs.current[Math.max(0, Math.min(5, i))]?.focus();

  return (
    <div role="group" aria-label="6-digit code" className="lg-codes">
      {digits.map((d, i) => (
        <span key={i} style={{ display: "contents" }}>
          {i === 3 ? <span aria-hidden="true" className="lg-dash" /> : null}
          <input
            ref={(el) => { refs.current[i] = el; }}
            className="lg-box"
            inputMode="numeric"
            autoComplete={i === 0 ? "one-time-code" : "off"}
            aria-label={`Digit ${i + 1}`}
            maxLength={1}
            disabled={disabled}
            autoFocus={i === 0}
            value={d.trim()}
            onFocus={(e) => e.target.select()}
            onChange={(e) => {
              const typed = e.target.value.replace(/\D/g, "");
              if (!typed) { commit(value.slice(0, i) + value.slice(i + 1)); return; }
              commit(value.slice(0, i) + typed.slice(-1) + value.slice(i + 1));
              focus(i + 1);
            }}
            onKeyDown={(e) => {
              if (e.key === "Backspace" && !d.trim()) { e.preventDefault(); commit(value.slice(0, Math.max(0, i - 1))); focus(i - 1); }
              if (e.key === "ArrowLeft") focus(i - 1);
              if (e.key === "ArrowRight") focus(i + 1);
            }}
            onPaste={(e) => {
              const text = e.clipboardData.getData("text").replace(/\D/g, "");
              if (!text) return;
              e.preventDefault();
              commit(text);
              focus(Math.min(text.length, 5));
            }}
          />
        </span>
      ))}
    </div>
  );
}
