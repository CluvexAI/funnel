"use client";

// Cluvex AI Assistant: "Your tools" beside the chat. The agency-track tools in step order, then the other apps, each marked open or locked by
// the same rule the Apps page uses (lib/nav/registry.ts isUnlocked), so what shows here is what the reseller can really open.

import { useEffect, useState } from "react";
import { useUnlockFacts } from "@/components/nav/use-unlock-facts";
import { APPS, isOpenable, isUnlocked, type AppEntry } from "@/lib/nav/registry";

const byStep = (a: AppEntry, b: AppEntry) => (a.stepOrder ?? 99) - (b.stepOrder ?? 99);

export function ToolsPanel() {
  const facts = useUnlockFacts();
  const [off, setOff] = useState<string[]>([]); // apps the admin has turned off for the assistant
  useEffect(() => { void fetch("/api/assistant/access").then((r) => r.json()).then((j: { offApps?: string[] }) => setOff(Array.isArray(j.offApps) ? j.offApps : [])).catch(() => {}); }, []);
  const track = APPS.filter((a) => a.category === "agency").sort(byStep);
  const others = APPS.filter((a) => a.category !== "agency" && a.key !== "payments");
  const open = track.filter((a) => isUnlocked(a, facts)).length;

  return (
    <aside className="ca-tools" aria-label="Your tools">
      <div className="ca-tools-head">
        <span className="ca-count" aria-label={`${open} of ${track.length} unlocked`}>{open}/{track.length} UNLOCKED</span>
        <div className="ca-kicker" style={{ color: "rgba(255,255,255,.75)" }}>TOOLS</div>
        <h2>Your tools</h2>
        <p>Ask the assistant to use a tool, or open it yourself.</p>
      </div>
      <div className="ca-tools-body">
        {track.map((a) => {
          const adminOff = off.includes(a.key);
          const ok = isOpenable(a, facts) && !adminOff;
          const state = a.comingSoon ? "SOON" : adminOff ? "OFF" : isUnlocked(a, facts) ? "OPEN" : "LOCKED";
          const inner = (
            <>
              <span className="ca-ico" aria-hidden>{isUnlocked(a, facts) && !a.comingSoon && !adminOff ? a.emoji : "🔒"}</span>
              <span style={{ minWidth: 0 }}>
                <h3>{a.name}{a.stepOrder ? <span className="ca-step">STEP {String(a.stepOrder).padStart(2, "0")}</span> : null}</h3>
                <p>{adminOff ? "Turned off by your admin." : !isUnlocked(a, facts) && a.unlockReason ? a.unlockReason : a.description}</p>
              </span>
              <span className={`ca-state${state === "OPEN" ? " open" : ""}`}>{state}</span>
            </>
          );
          return ok ? <a key={a.key} className="ca-tool" href={a.href} aria-label={`Open ${a.name}`}>{inner}</a> : <div key={a.key} className="ca-tool locked" aria-label={`${a.name}, ${state.toLowerCase()}`}>{inner}</div>;
        })}

        <div className="ca-kicker" style={{ margin: "8px 2px 0" }}>MORE APPS</div>
        <div className="ca-apps">
          {others.map((a) => {
            const ok = isOpenable(a, facts) && !off.includes(a.key);
            const inner = (<><span aria-hidden>{a.emoji}</span><span>{a.name}</span></>);
            return ok ? <a key={a.key} className="ca-app" href={a.href}>{inner}</a> : <div key={a.key} className="ca-app locked" title={a.comingSoon ? "Coming soon" : off.includes(a.key) ? "Turned off by your admin" : a.unlockReason ?? "Locked"}>{inner}</div>;
          })}
        </div>
      </div>
    </aside>
  );
}
