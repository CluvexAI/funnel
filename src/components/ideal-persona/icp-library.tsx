"use client";

// "Saved ICP Library": every saved persona as a card, with filters by business and a search box. Each card opens that persona's full profile.

import { useMemo, useState } from "react";
import { PersonaAvatar } from "./persona-avatar";

export interface LibraryCard { setId: string; index: number; business: string; createdAt: number; name: string; tagline: string; role: string; age: string; summary: string; channels: string[] }

const MAX_FILTERS = 6;

function Ico({ d }: { d: string }) {
  return <svg className="ip-ico" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={d} /></svg>;
}

/** `onRemove` deletes the saved session the card belongs to (after the person confirms on the card). */
export function IcpLibrary({ cards, onOpen, onRemove }: { cards: LibraryCard[]; onOpen: (c: LibraryCard) => void; onRemove?: (c: LibraryCard) => Promise<void> | void }) {
  const [business, setBusiness] = useState("");
  const [q, setQ] = useState("");
  const [asking, setAsking] = useState<string | null>(null); // the card whose Remove is waiting for a yes
  const [removing, setRemoving] = useState(false);
  const businesses = useMemo(() => [...new Set(cards.map((c) => c.business))].slice(0, MAX_FILTERS), [cards]);
  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return cards.filter((c) => (!business || c.business === business) && (!needle || `${c.name} ${c.tagline} ${c.role} ${c.summary} ${c.business} ${c.channels.join(" ")}`.toLowerCase().includes(needle)));
  }, [cards, business, q]);

  return (
    <section aria-label="Saved ICP Library" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <div className="ip-lib-head">
        <h2>Saved ICP Library</h2>
        <span className="ip-mono">{cards.length} persona{cards.length === 1 ? "" : "s"}</span>
        <div className="ip-filters">
          <button className="ip-fchip" aria-pressed={business === ""} onClick={() => setBusiness("")}>All businesses</button>
          {businesses.map((b) => <button key={b} className="ip-fchip" aria-pressed={business === b} onClick={() => setBusiness(b)}>{b}</button>)}
          <input className="ip-search" type="search" aria-label="Search personas" placeholder="Search name, role or pain…" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
      </div>
      {cards.length === 0 ? <div className="ip-empty">No personas yet. Answer the agent&apos;s questions above and your first persona appears here.</div>
        : shown.length === 0 ? <div className="ip-empty">No persona matches that search.</div>
          : (
            <div className="ip-grid">
              {shown.map((c) => (
                <article key={`${c.setId}-${c.index}`} className="ip-pcard" aria-label={`Persona ${c.name}`}>
                  <div className="ip-phead">
                    <span className="ip-badge"><Ico d="M8 2v3M16 2v3M3 9h18M5 4h14a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z" />{new Date(c.createdAt).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}</span>
                    <div className="ip-pwho">
                      <PersonaAvatar p={{ name: c.name, tagline: c.tagline, demographics: { age: c.age, role: c.role } }} size={64} />
                      <div style={{ minWidth: 0 }}>
                        <b>{c.name}</b>
                        <span className="ip-role"><Ico d="M3 8h18v11H3zM9 8V5h6v3" />{c.role || c.business}</span>
                      </div>
                    </div>
                  </div>
                  <div className="ip-pbody">
                    <p className="ip-psum"><span className="ip-qm" aria-hidden>“</span>{c.tagline ? `${c.tagline} ` : ""}{c.summary}</p>
                    <div className="ip-ptags">
                      <span className="ip-tag"><Ico d="M3 5h18v11H3zM8 20h8" />{c.business}</span>
                      {c.channels.map((ch) => <span key={ch} className="ip-tag"><Ico d="M4 11v2a1 1 0 0 0 1 1h2l5 4V6L7 10H5a1 1 0 0 0-1 1zM16 9a4 4 0 0 1 0 6" />{ch}</span>)}
                    </div>
                  </div>
                  {onRemove && (asking === `${c.setId}-${c.index}` ? (
                    <div className="ip-pact ip-pask" role="group" aria-label={`Remove ${c.name}?`}>
                      <span className="ip-muted">{cards.filter((x) => x.setId === c.setId).length > 1 ? "Remove this persona and the others saved with it? This cannot be undone." : "Remove this persona for good? This cannot be undone."}</span>
                      <button className="ip-btn ip-btn-del" disabled={removing} onClick={async () => { setRemoving(true); try { await onRemove(c); } finally { setRemoving(false); setAsking(null); } }}>{removing ? "Removing…" : "Yes, remove"}</button>
                      <button className="ip-btn" disabled={removing} onClick={() => setAsking(null)}>Keep it</button>
                    </div>
                  ) : (
                    <div className="ip-pact">
                      <button className="ip-viewbtn" onClick={() => onOpen(c)} aria-label={`View profile of ${c.name}`}><Ico d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z" />View Profile →</button>
                      <button className="ip-btn ip-btn-del" onClick={() => setAsking(`${c.setId}-${c.index}`)} aria-label={`Remove ${c.name} from the library`}><Ico d="M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM8 12h8" />Remove</button>
                    </div>
                  ))}
                </article>
              ))}
            </div>
          )}
    </section>
  );
}
