"use client";

// Live countdown to a time on the SERVER's clock: the difference between the device clock and the server is taken once, so a wrong device clock
// does not change the time left. Colours come from the page's CSS variables. `frozen` (the editor preview) shows the time at `serverNow` and does not tick.

import { useEffect, useState } from "react";

interface CountdownProps {
  endsAt: number;
  serverNow: number;
  onExpire?: () => void;
  label?: string;
  frozen?: boolean;
}

const pad = (n: number) => String(n).padStart(2, "0");

export function OfferCountdown({ endsAt, serverNow, onExpire, label, frozen }: CountdownProps) {
  const [clockDelta] = useState(() => serverNow - Date.now());
  const left = (now: number) => Math.max(0, endsAt - (frozen ? serverNow : now + clockDelta));
  const [timeLeft, setTimeLeft] = useState(() => left(Date.now()));

  useEffect(() => {
    setTimeLeft(left(Date.now()));
    if (frozen) return;
    const timer = setInterval(() => {
      const remaining = left(Date.now());
      setTimeLeft(remaining);
      if (remaining <= 0) { clearInterval(timer); onExpire?.(); }
    }, 1000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [endsAt, serverNow, frozen, onExpire]);

  const units: [string, number][] = [
    ["DAYS", Math.floor(timeLeft / 86_400_000)], ["HOURS", Math.floor((timeLeft / 3_600_000) % 24)],
    ["MINS", Math.floor((timeLeft / 60_000) % 60)], ["SECS", Math.floor((timeLeft / 1000) % 60)],
  ];

  return (
    <div role="timer" aria-label={label || "Time left"} style={{ display: "flex", flexDirection: "column", alignItems: "center", margin: "1.3rem 0" }}>
      {label ? (
        <div className="offer-mono" style={{ display: "inline-flex", alignItems: "center", gap: 6, color: "var(--accent-2)", background: "color-mix(in srgb, var(--accent-2) 10%, transparent)", border: "1px solid color-mix(in srgb, var(--accent-2) 40%, transparent)", borderRadius: 999, padding: "0.28rem 0.8rem", fontSize: "0.68rem", fontWeight: 700, letterSpacing: "0.04em", marginBottom: "0.9rem", textAlign: "center" }}>
          <span aria-hidden>◔</span>{label}
        </div>
      ) : null}
      <div style={{ display: "flex", gap: "0.35rem", alignItems: "flex-start" }}>
        {units.map(([name, v], i) => (
          <div key={name} style={{ display: "flex", gap: "0.35rem", alignItems: "flex-start" }}>
            <div style={{ textAlign: "center" }}>
              <div className="offer-display" style={{ minWidth: 62, background: "var(--offer-card)", border: "1px solid var(--offer-line)", borderRadius: 10, padding: "0.55rem 0.3rem", fontSize: "2rem", lineHeight: 1.05, color: "var(--offer-text)" }}>{pad(v)}</div>
              <div className="offer-mono" style={{ fontSize: "0.56rem", letterSpacing: "0.12em", color: "var(--offer-faint)", marginTop: 6 }}>{name}</div>
            </div>
            {i < units.length - 1 ? <span aria-hidden className="offer-display" style={{ fontSize: "1.6rem", lineHeight: "2.3rem", color: "var(--offer-muted)" }}>:</span> : null}
          </div>
        ))}
      </div>
    </div>
  );
}
