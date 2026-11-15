"use client";

import { useEffect, useState } from "react";

interface CountdownProps {
  endsAt: number;
  serverNow: number;
  onExpire?: () => void;
  label?: string;
}

export function OfferCountdown({ endsAt, serverNow, onExpire, label = "BATCH EXPIRES IN" }: CountdownProps) {
  // Compute initial delta between server and client clock
  const [clockDelta] = useState(() => serverNow - Date.now());
  const [timeLeft, setTimeLeft] = useState(() => Math.max(0, endsAt - (Date.now() + clockDelta)));

  useEffect(() => {
    const timer = setInterval(() => {
      const remaining = Math.max(0, endsAt - (Date.now() + clockDelta));
      setTimeLeft(remaining);
      if (remaining <= 0) {
        clearInterval(timer);
        onExpire?.();
      }
    }, 1000);

    return () => clearInterval(timer);
  }, [endsAt, clockDelta, onExpire]);

  const days = Math.floor(timeLeft / (1000 * 60 * 60 * 24));
  const hours = Math.floor((timeLeft / (1000 * 60 * 60)) % 24);
  const minutes = Math.floor((timeLeft / (1000 * 60)) % 60);
  const seconds = Math.floor((timeLeft / 1000) % 60);

  const pad = (n: number) => String(n).padStart(2, "0");

  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", margin: "1.5rem 0" }}>
      {label ? (
        <div
          style={{
            fontSize: "0.72rem",
            fontWeight: 800,
            letterSpacing: "0.15em",
            color: "var(--red-400, #f87171)",
            marginBottom: "0.6rem",
            textTransform: "uppercase",
            display: "flex",
            alignItems: "center",
            gap: 6,
          }}
        >
          <span style={{ width: 6, height: 6, borderRadius: "50%", background: "currentColor", display: "inline-block" }} />
          {label}
        </div>
      ) : null}

      <div style={{ display: "flex", gap: "0.6rem", alignItems: "center" }}>
        {[
          { label: "DAYS", value: pad(days) },
          { label: "HOURS", value: pad(hours) },
          { label: "MINS", value: pad(minutes) },
          { label: "SECS", value: pad(seconds) },
        ].map((item, idx) => (
          <div key={idx} style={{ display: "flex", flexDirection: "column", alignItems: "center" }}>
            <div
              style={{
                width: 58,
                height: 56,
                background: "rgba(10, 15, 30, 0.85)",
                border: "1px solid rgba(132, 204, 22, 0.4)",
                boxShadow: "0 0 15px rgba(132, 204, 22, 0.15), inset 0 1px 0 rgba(255, 255, 255, 0.1)",
                borderRadius: 8,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                fontSize: "1.65rem",
                fontWeight: 900,
                fontFamily: "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace",
                color: "#f8fafc",
                letterSpacing: "0.02em",
              }}
            >
              {item.value}
            </div>
            <span
              style={{
                fontSize: "0.62rem",
                fontWeight: 700,
                color: "rgba(148, 163, 184, 0.8)",
                letterSpacing: "0.1em",
                marginTop: 4,
              }}
            >
              {item.label}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
