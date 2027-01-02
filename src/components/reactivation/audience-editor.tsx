"use client";

// "Who to contact": AND conditions inside a group, OR between groups.

import type { Options, Choice } from "@/lib/reactivation/options";
import { FIELDS, LIMITS, OPERATORS, SOURCES, fieldKind, inactiveAudience, type Audience, type Condition, type FieldKey } from "@/lib/reactivation/types";
import { muted, row } from "./ui";

const blank = (): Condition => ({ field: "last_activity", op: "older_than", value: "90" });

function choices(field: FieldKey, o: Options): readonly Choice[] {
  if (field === "pipeline") return o.pipelines;
  if (field === "stage") return o.stages;
  if (field === "tag") return o.tags;
  return field === "source" ? SOURCES : [];
}

export function AudienceEditor({ value, options, onChange }: { value: Audience; options: Options; onChange: (a: Audience) => void }) {
  const groups = value.any;
  const setGroup = (gi: number, group: Condition[]) => onChange({ any: groups.map((g, i) => (i === gi ? group : g)).filter((g) => g.length) });
  return (
    <>
      {groups.map((group, gi) => (
        <div key={gi} style={{ display: "grid", gap: "0.5rem" }}>
          {gi > 0 ? <p style={{ ...muted, fontWeight: 700 }}>OR</p> : null}
          {group.map((c, ci) => {
            const kind = fieldKind(c.field) ?? "text";
            const ops = OPERATORS[kind];
            const needsValue = ops.find((o) => o.key === c.op)?.needsValue ?? true;
            const set = (patch: Partial<Condition>) => setGroup(gi, group.map((x, i) => (i === ci ? { ...x, ...patch } : x)));
            return (
              <div key={ci} style={row}>
                {ci > 0 ? <span style={muted}>and</span> : null}
                <select className="input" aria-label="Field" value={c.field} style={{ width: "auto" }}
                  onChange={(e) => { const field = e.target.value as FieldKey; set({ field, op: OPERATORS[fieldKind(field) ?? "text"][0].key, value: "" }); }}>
                  {FIELDS.map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}
                </select>
                <select className="input" aria-label="Condition" value={c.op} style={{ width: "auto" }} onChange={(e) => set({ op: e.target.value })}>
                  {ops.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
                </select>
                {!needsValue ? null : kind === "choice" || kind === "tag" ? (
                  <select className="input" aria-label="Value" value={c.value} style={{ width: "auto", maxWidth: 260 }} onChange={(e) => set({ value: e.target.value })}>
                    <option value="">Choose…</option>
                    {choices(c.field, options).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                  </select>
                ) : (
                  <input className="input" aria-label="Value" type={kind === "date" ? "number" : "text"} min={0} maxLength={LIMITS.value} value={c.value} style={{ width: kind === "date" ? 100 : 220 }} onChange={(e) => set({ value: e.target.value })} />
                )}
                <button type="button" className="btn-ghost" aria-label="Remove condition" onClick={() => setGroup(gi, group.filter((_, i) => i !== ci))}>✕</button>
              </div>
            );
          })}
          <div><button type="button" className="btn-ghost" disabled={group.length >= LIMITS.conditions} onClick={() => setGroup(gi, [...group, blank()])}>+ And</button></div>
        </div>
      ))}
      {groups.length === 0 ? <p style={muted}>Add a condition. With none, nobody is contacted.</p> : null}
      <div style={row}>
        <button type="button" className="btn-secondary" disabled={groups.length >= LIMITS.groups} onClick={() => onChange({ any: [...groups, [blank()]] })}>{groups.length ? "+ Or" : "+ Add a condition"}</button>
        <button type="button" className="btn-secondary" onClick={() => onChange(inactiveAudience())}>No activity in 90 days</button>
      </div>
      <p style={muted}>People marked do-not-contact, people who opted out and people without a usable number or email are always left out.</p>
    </>
  );
}
