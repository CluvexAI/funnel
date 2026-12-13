"use client";

// The schedules of the Campaigns page: create, change and delete the weekly timetables campaigns run in.

import { useState } from "react";
import { describeSchedule } from "@/lib/outreach/schedule";
import type { Schedule } from "@/lib/outreach/model";
import { hint, row, type Act, type Snap } from "./api";
import { ScheduleDialog } from "./schedule-dialog";
import { confirmDialog } from "@/components/ui/dialogs";

export function SchedulesPanel({ snap, act, onClose }: { snap: Snap; act: Act; onClose: () => void }) {
  const [editing, setEditing] = useState<Schedule | null | undefined>(undefined); // undefined: closed, null: a new one
  const [msg, setMsg] = useState("");
  const uses = (id: string) => snap.campaigns.filter((c) => c.scheduleId === id).length;
  return (
    <div className="card" style={{ marginBottom: 14 }}>
      <div style={{ ...row, justifyContent: "space-between" }}>
        <div>
          <strong>Schedules</strong>
          <div style={hint}>A schedule says on which days and between which times a campaign may run, in a time zone. Choose one in the campaign, under Schedule.</div>
        </div>
        <span style={row}>
          <button className="btn btn-primary" onClick={() => setEditing(null)}>+ New schedule</button>
          <button className="btn btn-ghost" onClick={onClose}>Close</button>
        </span>
      </div>
      {msg ? <p role="status" style={{ ...hint, color: "var(--text-primary)" }}>{msg}</p> : null}
      {!snap.schedules.length ? <p style={hint}>No schedules yet. Without one, a campaign runs in the working window set in its own Schedule section.</p> : (
        <div style={{ display: "grid", gap: 8, marginTop: 8 }}>
          {snap.schedules.map((s) => (
            <div key={s.id} style={{ ...row, justifyContent: "space-between", border: "1px solid var(--border)", borderRadius: 10, padding: "10px 12px" }}>
              <div style={{ minWidth: 0 }}>
                <strong>{s.name}</strong>
                <div style={hint}>{describeSchedule(s)} · {s.timezone}</div>
              </div>
              <span style={row}>
                <span style={hint}>{uses(s.id) ? `${uses(s.id)} campaign${uses(s.id) === 1 ? "" : "s"}` : "not used yet"}</span>
                <button className="btn btn-secondary" onClick={() => setEditing(s)}>Edit</button>
                <button className="btn btn-ghost" style={{ color: "#EF4444" }} onClick={async () => { if (!(await confirmDialog(`Delete “${s.name}”?${uses(s.id) ? " The campaigns using it go back to their own working window." : ""}`))) return; const r = await act({ action: "deleteSchedule", id: s.id }); setMsg(r.ok ? "Deleted." : r.error); }}>Delete</button>
              </span>
            </div>
          ))}
        </div>
      )}
      {editing !== undefined ? <ScheduleDialog act={act} initial={editing} onClose={(saved) => { setEditing(undefined); if (saved) setMsg(`Saved “${saved.name}”.`); }} /> : null}
    </div>
  );
}
