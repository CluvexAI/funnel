"use client";

// Ideal customers (ICP): the profiles a company defines before any connection request or LinkedIn campaign. Each is a company, a product, the
// persona to reach, a connection note, and the people search that finds that persona.

import { useState } from "react";
import type { Icp } from "@/lib/outreach/model";
import { hint, row, type Act, type Snap } from "./api";
import { IcpWizard } from "./icp-wizard";
import { confirmDialog } from "@/components/ui/dialogs";

export function IcpList({ snap, act }: { snap: Snap; act: Act }) {
  const [editing, setEditing] = useState<Icp | null | undefined>(undefined); // undefined: closed, null: a new one
  const [msg, setMsg] = useState("");
  const uses = (id: string) => snap.campaigns.filter((c) => c.icpId === id).length;
  return (
    <div>
      <div style={{ ...row, justifyContent: "space-between", alignItems: "flex-start" }}>
        <div>
          <h2 style={{ margin: "0 0 2px", fontSize: "1.4rem" }}>Ideal customers (ICP)</h2>
          <p style={{ ...hint, marginTop: 0 }}>Who your company wants to reach. Before the AI Employee sends connection requests, or any LinkedIn campaign starts, it needs an ideal customer profile to work to.</p>
        </div>
        <button className="btn btn-primary" onClick={() => setEditing(null)}>+ Add ideal customer</button>
      </div>
      {msg ? <p role="status" style={{ ...hint, color: "var(--text-primary)" }}>{msg}</p> : null}
      {!snap.icps.length ? (
        <div className="card" style={{ padding: 24, textAlign: "center" }}>
          <strong>No ideal customer profile yet</strong>
          <p style={hint}>Add your company and describe who you want to reach. It takes three short steps, and the AI Employee can fill in the first two from your website.</p>
          <button className="btn btn-primary" onClick={() => setEditing(null)}>Add your company</button>
        </div>
      ) : (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(320px, 1fr))", gap: 12 }}>
          {snap.icps.map((i) => (
            <div key={i.id} className="card" style={{ padding: 14 }}>
              <div style={{ ...row, justifyContent: "space-between", alignItems: "flex-start", flexWrap: "nowrap" }}>
                <div><strong>{i.name}</strong><div style={hint}>{i.product} · {i.company}</div></div>
                <span style={{ ...hint, whiteSpace: "nowrap" }}>{uses(i.id) ? `${uses(i.id)} campaign${uses(i.id) === 1 ? "" : "s"}` : "not used yet"}</span>
              </div>
              <p style={{ ...hint, margin: "8px 0" }}>{i.description.slice(0, 160)}{i.description.length > 160 ? "…" : ""}</p>
              <div style={{ fontSize: "0.8rem" }}>
                {([["Job titles", i.persona.titles], ["Levels", i.persona.levels], ["Industry", i.persona.industryText ? [i.persona.industryText] : i.persona.industries], ["Company size", i.persona.sizeText ? [i.persona.sizeText] : i.persona.sizes], ["Locations", i.persona.locations]] as const).filter(([, v]) => v.length).map(([k, v]) => <div key={k}><span style={{ color: "var(--text-muted)" }}>{k}:</span> {v.slice(0, 4).join(", ")}{v.length > 4 ? ` +${v.length - 4}` : ""}</div>)}
              </div>
              <div style={{ ...row, marginTop: 10 }}>
                <button className="btn btn-secondary" onClick={() => setEditing(i)}>Edit</button>
                <button className="btn btn-ghost" style={{ color: "#EF4444" }} onClick={async () => { if (!(await confirmDialog(`Delete “${i.name}”?`))) return; const r = await act({ action: "deleteIcp", id: i.id }); setMsg(r.ok ? "Deleted." : r.error); }}>Delete</button>
              </div>
            </div>
          ))}
        </div>
      )}
      {editing !== undefined ? <IcpWizard act={act} initial={editing} onClose={(saved) => { setEditing(undefined); if (saved?.length) setMsg(saved.length === 1 ? `Saved “${saved[0].name}”.` : `Saved ${saved.length} ideal customer profiles.`); }} /> : null}
    </div>
  );
}
