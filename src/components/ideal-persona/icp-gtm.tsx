"use client";

// Ideal Customer Persona dashboard: the go-to-market panel (unique selling points, landing page outline, video sales letter script).
// Proof the owner did not give is a [placeholder] in the text: it is shown as written, never filled in.

import { useState } from "react";
import type { Gtm } from "@/lib/ideal-persona/analysis-shape";

const TABS = [["usps", "USPs"], ["landing", "Landing Page"], ["vsl", "VSL Script"]] as const;
type Tab = (typeof TABS)[number][0];

export function GtmPanel({ gtm, name, onClose }: { gtm: Gtm | null; name: string; onClose: () => void }) {
  const [tab, setTab] = useState<Tab>("usps");
  return (
    <aside className="ip-gtm" aria-label="Go-to-market panel">
      <div className="ip-gtm-top">
        <div><div className="ip-cap">GTM asset panel</div><h3>Messaging &amp; funnel for {name}</h3></div>
        <button className="ip-x" onClick={onClose} aria-label="Close the go-to-market panel">✕</button>
      </div>
      <div className="ip-gtm-tabs" role="tablist" aria-label="Go-to-market assets">
        {TABS.map(([k, label]) => <button key={k} role="tab" aria-selected={tab === k} className="ip-gtm-tab" onClick={() => setTab(k)}>{label}</button>)}
      </div>
      {!gtm ? <p className="ip-muted ip-pad">Write the analysis to get selling points, a landing page outline and a video sales letter script for this persona.</p> : tab === "usps" ? (
        <div className="ip-pad">
          <div className="ip-cap">Unique selling propositions</div>
          {gtm.usps.map((u, i) => <div className="ip-usp" key={i}><span className="ip-mono">U{i + 1}</span><span>{u}</span></div>)}
        </div>
      ) : tab === "landing" ? (
        <div className="ip-pad">
          <div className="ip-cap">Landing page outline</div>
          <h4 className="ip-lp-h">{gtm.landingPage.headline}</h4>
          {gtm.landingPage.subheadline && <p>{gtm.landingPage.subheadline}</p>}
          {gtm.landingPage.bullets.length > 0 && <ul>{gtm.landingPage.bullets.map((b, i) => <li key={i}>{b}</li>)}</ul>}
          {gtm.landingPage.proof.length > 0 && <><div className="ip-cap">Proof</div><ul>{gtm.landingPage.proof.map((b, i) => <li key={i}>{b}</li>)}</ul></>}
          {gtm.landingPage.cta && <span className="ip-cta">{gtm.landingPage.cta}</span>}
        </div>
      ) : (
        <div className="ip-pad">
          <div className="ip-cap">Video sales letter script</div>
          {gtm.vsl.title && <h4 className="ip-lp-h">{gtm.vsl.title}</h4>}
          {gtm.vsl.scenes.map((s, i) => <div className="ip-usp ip-scene" key={i}><span className="ip-mono">{s.label}</span><span>{s.script}</span></div>)}
        </div>
      )}
    </aside>
  );
}
