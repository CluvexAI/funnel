"use client";

// Apps > Reactivation: the list, the editor and launching.
// Everything is loaded after mount, so the first render never depends on the browser.

import { useCallback, useEffect, useState } from "react";
import type { Options } from "@/lib/reactivation/options";
import { defaultDraft, type Reactivation } from "@/lib/reactivation/types";
import { Detail } from "./detail";
import { Editor } from "./editor";
import { Launch, type Prices } from "./launch";
import { api, card, muted } from "./ui";

const STATUS: Record<Reactivation["status"], string> = { draft: "Draft", running: "Running", paused: "Paused", finished: "Finished" };

export function ReactivationApp() {
  const [items, setItems] = useState<Reactivation[] | null>(null);
  const [options, setOptions] = useState<Options | null>(null);
  const [open, setOpen] = useState<Reactivation | "new" | null>(null);
  const [error, setError] = useState("");
  const [counts, setCounts] = useState<Record<string, Record<string, number>>>({});
  const [outcomes, setOutcomes] = useState<Record<string, Record<string, number>>>({});
  const [sendingOn, setSendingOn] = useState(true);
  const [launching, setLaunching] = useState<string | null>(null);
  const [viewing, setViewing] = useState<Reactivation | null>(null);
  const [prices, setPrices] = useState<Prices | null>(null);
  const [mailErrors, setMailErrors] = useState<{ id: string; error: string }[]>([]);

  const load = useCallback(async () => {
    const j = await api("");
    if (j.ok) { setItems(j.items as Reactivation[]); setOptions(j.options as Options); setCounts((j.counts as Record<string, Record<string, number>>) ?? {}); setSendingOn(j.sendingOn !== false); setPrices((j.prices as Prices) ?? null); setOutcomes((j.outcomes as Record<string, Record<string, number>>) ?? {}); setMailErrors((j.mailErrors as { id: string; error: string }[]) ?? []); setError(""); } else setError(j.error ?? "Could not load.");
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function remove(item: Reactivation) {
    if (!window.confirm(`Delete "${item.name}"? This cannot be undone.`)) return;
    const j = await api(`/${item.id}`, "DELETE");
    if (!j.ok) setError(j.error ?? "Could not delete.");
    await load();
  }

  async function pause(item: Reactivation) {
    const j = await api(`/${item.id}/status`, "POST", { action: "pause" });
    await load();
    if (!j.ok) setError(j.error ?? "Could not pause.");
  }

  if (viewing) return <Detail item={viewing} close={() => { setViewing(null); void load(); }} />;

  if (open && options) {
    // The draft takes the owner's time zone; `open` is only ever set by a click, so this runs in the browser.
    const initial = open === "new" ? defaultDraft(Intl.DateTimeFormat().resolvedOptions().timeZone) : open;
    return <Editor key={open === "new" ? "new" : open.id} id={open === "new" ? null : open.id} initial={initial} options={options} close={() => { setOpen(null); void load(); }} />;
  }

  return (
    <div style={{ display: "grid", gap: "1rem", maxWidth: 900 }}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: "1rem", flexWrap: "wrap", alignItems: "center" }}>
        <div>
          <h1 style={{ margin: 0, fontSize: "1.3rem" }}>Reactivation</h1>
          <p style={muted}>Win back people you have not heard from. Follow-ups stop as soon as someone replies or taps a link.</p>
        </div>
        {items?.length ? <button type="button" className="btn-primary" onClick={() => setOpen("new")}>New reactivation</button> : null}
      </div>
      {sendingOn ? null : <p style={muted}>Sending is off on this server, so nothing will go out from here.</p>}
      {error ? <p role="alert" style={{ ...muted, color: "var(--red-400, #f87171)" }}>{error}</p> : null}
      {items === null ? (error ? null : <p style={muted}>Loading…</p>) : items.length === 0 ? (
        <div style={{ ...card, textAlign: "center", padding: "2.5rem 1.5rem" }}>
          <h2 style={{ margin: 0, fontSize: "1.05rem" }}>Bring quiet leads back</h2>
          <p style={{ ...muted, maxWidth: 440, margin: "0.5rem auto 1.1rem" }}>Pick who to contact and what you want from them. We prepare a few friendly messages you can edit.</p>
          <button type="button" className="btn-primary" onClick={() => setOpen("new")}>New reactivation</button>
        </div>
      ) : items.map((item) => (
        <div key={item.id} style={{ ...card, display: "grid", gap: "0.6rem" }}>
          <div style={{ display: "flex", gap: "0.75rem", alignItems: "center", flexWrap: "wrap" }}>
            <div style={{ flex: 1, minWidth: 200 }}>
              <strong>{item.name}</strong>
              <div style={muted}>{STATUS[item.status]} · {item.steps.length} message{item.steps.length === 1 ? "" : "s"} · changed {new Date(item.updatedAt).toLocaleDateString()}</div>
              {counts[item.id] ? <div style={muted}>{counts[item.id].total} people · {counts[item.id].contacted} contacted · {counts[item.id].replied ?? 0} replied · {counts[item.id].clicked ?? 0} tapped a link · {counts[item.id].opted_out ?? 0} opted out · {counts[item.id].failed ?? 0} failed</div> : null}
            </div>
            {item.launchedAt ? <button type="button" className="btn-secondary" onClick={() => setViewing(item)}>Results</button> : null}
            {item.status === "running" ? <button type="button" className="btn-secondary" onClick={() => void pause(item)}>Pause</button> : (
              <>
                {item.status !== "finished" ? <button type="button" className="btn-primary" onClick={() => setLaunching(item.id)}>{item.status === "paused" ? "Resume" : "Launch"}</button> : null}
                {item.status !== "finished" ? <button type="button" className="btn-secondary" onClick={() => setOpen(item)}>Edit</button> : null}
                <button type="button" className="btn-ghost" onClick={() => void remove(item)}>Delete</button>
              </>
            )}
          </div>
          {outcomes[item.id] ? <p style={muted}>{Object.entries(outcomes[item.id]).map(([label, n]) => `${label}: ${n}`).join(" · ")}</p> : null}
          {counts[item.id]?.needsYou ? <p style={{ ...muted, color: "var(--accent)" }}>{counts[item.id].needsYou} need you. Open Results to answer them.</p> : null}
          {item.status === "paused" && item.pausedFor ? <p role="alert" style={{ ...muted, color: "var(--red-400, #f87171)" }}>Paused: {item.pausedFor}</p> : null}
          {item.status === "running" && item.waitingFor ? <p style={muted}>Waiting: {item.waitingFor}</p> : null}
          {mailErrors.filter((m) => m.id === item.emailSenderId).map((m) => <p key={m.id} role="alert" style={{ ...muted, color: "var(--red-400, #f87171)" }}>{m.error} Sending is held until this is fixed.</p>)}
          {launching === item.id && item.status !== "running" ? <Launch item={item} prices={prices} close={() => setLaunching(null)} done={() => { setLaunching(null); void load(); }} /> : null}
        </div>
      ))}
    </div>
  );
}
