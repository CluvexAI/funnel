"use client";

import { useEffect, useState } from "react";
import type { Options } from "@/lib/reactivation/options";
import {
  GOALS, LIMITS, VARIABLES, suggestedInstructions,
  type Channel, type Draft, type Goal, type GoalKind, type Outcome, type Question, type Step,
} from "@/lib/reactivation/types";
import { AudiencePreview, SiteWriter } from "./assist";
import { AudienceEditor } from "./audience-editor";
import { TestSend } from "./launch";
import { Section, api, label, muted, row } from "./ui";

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const clock = (min: number) => `${String(Math.floor(min / 60) % 24).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;
const minutes = (v: string) => { const [h, m] = v.split(":").map(Number); return Number.isFinite(h) && Number.isFinite(m) ? h * 60 + m : 0; };
const draftOf = (d: Draft): Draft => ({ name: d.name, audience: d.audience, smsFrom: d.smsFrom, emailSenderId: d.emailSenderId, steps: d.steps, window: d.window, perHour: d.perHour, goal: d.goal, assistant: d.assistant });

export function Editor({ id: firstId, initial, options, close }: { id: string | null; initial: Draft; options: Options; close: () => void }) {
  const [id, setId] = useState(firstId);
  const [d, setD] = useState<Draft>(() => draftOf(initial));
  const [saved, setSaved] = useState(() => (firstId ? JSON.stringify(draftOf(initial)) : ""));
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const dirty = JSON.stringify(d) !== saved;

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const set = (patch: Partial<Draft>) => { setD((x) => ({ ...x, ...patch })); setMsg(""); };
  const setGoal = (patch: Partial<Goal>) => set({ goal: { ...d.goal, ...patch } });
  const setStep = (i: number, patch: Partial<Step>) => set({ steps: d.steps.map((s, n) => (n === i ? { ...s, ...patch } : s)) });
  const pickGoal = (kind: GoalKind) => {
    // Swap the suggested text with the goal, but never overwrite what the owner wrote.
    const untouched = d.assistant.instructions === suggestedInstructions(d.goal.kind);
    set({ goal: { ...d.goal, kind }, assistant: untouched ? { ...d.assistant, instructions: suggestedInstructions(kind) } : d.assistant });
  };

  async function save() {
    setBusy(true); setMsg("");
    const j = await api(id ? `/${id}` : "", id ? "PUT" : "POST", d);
    setBusy(false);
    if (!j.ok) { setMsg(j.error ?? "Could not save."); return; }
    const item = j.item as Draft & { id: string };
    setId(item.id); setD(draftOf(item)); setSaved(JSON.stringify(draftOf(item))); setMsg("Saved.");
  }
  const leave = () => { if (!dirty || window.confirm("Leave without saving? Your changes will be lost.")) close(); };
  const addStep = () => set({ steps: [...d.steps, { id: `s${Date.now()}`, channel: d.steps.at(-1)?.channel ?? "sms", delayMin: 2 * 24 * 60, subject: "", body: "" }] });

  return (
    <div style={{ display: "grid", gap: "1rem", maxWidth: 900 }}>
      <div><button type="button" className="btn-ghost" onClick={leave}>← Reactivations</button></div>
      <label style={label}>Name
        <input className="input" value={d.name} maxLength={LIMITS.name} onChange={(e) => set({ name: e.target.value })} />
      </label>

      <SiteWriter steps={d.steps} onWritten={(messages) => { setD((x) => ({ ...x, steps: x.steps.map((s, i) => ({ ...s, ...messages[i] })) })); setMsg(""); }} />

      <Section title="Who to contact" hint="The leads this reactivation reaches out to.">
        <AudienceEditor value={d.audience} options={options} onChange={(audience) => set({ audience })} />
        <AudiencePreview draft={d} id={id} />
      </Section>

      <Section title="Send from" hint="The number and address your messages come from.">
        <label style={label}>Text messages
          <select className="input" value={d.smsFrom} onChange={(e) => set({ smsFrom: e.target.value })}>
            <option value="">Don&apos;t send texts</option>
            {options.smsNumbers.map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </label>
        {options.smsNumbers.length === 0 ? <p style={muted}>No number yet. Connect Twilio and choose a number in AI Voice Assistant.</p> : null}
        <label style={label}>Email
          <select className="input" value={d.emailSenderId} onChange={(e) => set({ emailSenderId: e.target.value })}>
            <option value="">Don&apos;t send email</option>
            {options.emailSenders.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </label>
        {options.emailSenders.length === 0 ? <p style={muted}>No mailbox yet. Add one in Outreach.</p> : null}
      </Section>

      <Section title="Messages" hint={`What is sent, and when. Variables: ${VARIABLES.map((v) => `${v.token} (${v.label.toLowerCase()})`).join(", ")}.`}>
        {d.steps.map((s, i) => {
          const inDays = s.delayMin % (24 * 60) === 0;
          const unit = inDays ? 24 * 60 : 60;
          return (
            <div key={s.id} style={{ display: "grid", gap: "0.4rem", borderTop: i ? "1px solid var(--border)" : "none", paddingTop: i ? "0.75rem" : 0 }}>
              <div style={row}>
                <strong>{i + 1}.</strong>
                {i === 0 ? <span style={muted}>Right away</span> : (
                  <>
                    <span style={muted}>After</span>
                    <input className="input" aria-label="Wait" type="number" min={1} value={Math.round(s.delayMin / unit)} style={{ width: 80 }} onChange={(e) => setStep(i, { delayMin: Math.max(1, Number(e.target.value) || 1) * unit })} />
                    <select className="input" aria-label="Wait unit" value={unit} style={{ width: "auto" }} onChange={(e) => setStep(i, { delayMin: Math.max(1, Math.round(s.delayMin / unit)) * Number(e.target.value) })}>
                      <option value={60}>hours</option><option value={24 * 60}>days</option>
                    </select>
                  </>
                )}
                <select className="input" aria-label="Send as" value={s.channel} style={{ width: "auto" }} onChange={(e) => setStep(i, { channel: e.target.value as Channel })}>
                  <option value="sms">Text</option><option value="email">Email</option>
                </select>
                <button type="button" className="btn-ghost" disabled={d.steps.length === 1} onClick={() => set({ steps: d.steps.filter((_, n) => n !== i) })}>Remove</button>
              </div>
              {s.channel === "email" ? <input className="input" aria-label="Subject" placeholder="Subject" value={s.subject} maxLength={LIMITS.subject} onChange={(e) => setStep(i, { subject: e.target.value })} /> : null}
              <textarea className="input" aria-label={`Message ${i + 1}`} rows={s.channel === "email" ? 7 : 3} value={s.body} maxLength={s.channel === "email" ? LIMITS.emailBody : LIMITS.smsBody} onChange={(e) => setStep(i, { body: e.target.value })} />
            </div>
          );
        })}
        <div><button type="button" className="btn-secondary" disabled={d.steps.length >= LIMITS.steps} onClick={addStep}>+ Add a follow-up</button></div>
        <TestSend id={id} steps={d.steps} unsaved={dirty} />

        <label style={row}><input type="checkbox" checked={d.window.on} onChange={(e) => set({ window: { ...d.window, on: e.target.checked } })} /> Only send during the day</label>
        {d.window.on ? (
          <div style={row}>
            <label style={label}>From<input className="input" type="time" value={clock(d.window.start)} onChange={(e) => set({ window: { ...d.window, start: minutes(e.target.value) } })} /></label>
            <label style={label}>Until<input className="input" type="time" value={clock(d.window.end)} onChange={(e) => set({ window: { ...d.window, end: minutes(e.target.value) } })} /></label>
            {DAYS.map((name, n) => {
              const on = d.window.days.includes(n);
              return <button key={name} type="button" aria-pressed={on} className={on ? "btn-primary" : "btn-secondary"} style={{ padding: "0.35rem 0.6rem" }} onClick={() => set({ window: { ...d.window, days: on ? d.window.days.filter((x) => x !== n) : [...d.window.days, n].sort() } })}>{name}</button>;
            })}
            <span style={muted}>{d.window.timezone}</span>
          </div>
        ) : null}
        <label style={label}>People contacted each hour
          <input className="input" type="number" min={1} max={LIMITS.perHour} value={d.perHour} style={{ width: 120 }} onChange={(e) => set({ perHour: Number(e.target.value) || 1 })} />
        </label>
      </Section>

      <Section title="When they reply" hint="What the assistant should get from people who answer.">
        <div style={row} role="radiogroup" aria-label="Goal">
          {GOALS.map((g) => (
            <button key={g.kind} type="button" role="radio" aria-checked={d.goal.kind === g.kind} className={d.goal.kind === g.kind ? "btn-primary" : "btn-secondary"} title={g.hint} onClick={() => pickGoal(g.kind)}>{g.label}</button>
          ))}
        </div>
        {d.goal.kind === "book" ? (
          <label style={label}>What people can book
            <select className="input" value={d.goal.calendarId} onChange={(e) => setGoal({ calendarId: e.target.value })}>
              <option value="">{options.calendars.length ? "Choose a calendar…" : "No calendar yet. Create one in Calendar."}</option>
              {options.calendars.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
        ) : d.goal.kind === "collect" ? (
          <Questions value={d.goal.questions} onChange={(questions) => setGoal({ questions })} />
        ) : (
          <Outcomes value={d.goal.outcomes} onChange={(outcomes) => setGoal({ outcomes })} />
        )}
        <label style={label}>Instructions
          <textarea className="input" rows={7} value={d.assistant.instructions} maxLength={LIMITS.instructions} onChange={(e) => set({ assistant: { ...d.assistant, instructions: e.target.value } })} />
        </label>
        <div><button type="button" className="btn-ghost" onClick={() => set({ assistant: { ...d.assistant, instructions: suggestedInstructions(d.goal.kind) } })}>Use the suggested instructions</button></div>
        <label style={label}>Facts it can answer from (prices, opening hours, services)
          <textarea className="input" rows={4} value={d.assistant.knowledge} maxLength={LIMITS.knowledge} onChange={(e) => set({ assistant: { ...d.assistant, knowledge: e.target.value } })} />
        </label>
      </Section>

      <div style={{ ...row, justifyContent: "flex-end" }}>
        <span role="status" style={muted}>{msg}</span>
        <button type="button" className="btn-secondary" onClick={leave}>Close</button>
        <button type="button" className="btn-primary" disabled={busy || !dirty} onClick={() => void save()}>{busy ? "Saving…" : "Save"}</button>
      </div>
    </div>
  );
}

function Questions({ value, onChange }: { value: Question[]; onChange: (v: Question[]) => void }) {
  const set = (i: number, patch: Partial<Question>) => onChange(value.map((q, n) => (n === i ? { ...q, ...patch } : q)));
  return (
    <div style={{ display: "grid", gap: "0.5rem" }}>
      {value.map((q, i) => (
        <div key={i} style={row}>
          <input className="input" aria-label={`Question ${i + 1}`} placeholder="What would you like to ask?" value={q.text} maxLength={LIMITS.value} style={{ flex: 1, minWidth: 220 }} onChange={(e) => set(i, { text: e.target.value })} />
          <select className="input" aria-label="Save the answer to" value={q.field} style={{ width: "auto" }} onChange={(e) => set(i, { field: e.target.value })}>
            <option value="">Keep with the conversation only</option>
            <option value="email">Save to email</option><option value="city">Save to city</option><option value="website">Save to website</option>
          </select>
          <button type="button" className="btn-ghost" aria-label="Remove question" onClick={() => onChange(value.filter((_, n) => n !== i))}>✕</button>
        </div>
      ))}
      <div><button type="button" className="btn-secondary" disabled={value.length >= LIMITS.questions} onClick={() => onChange([...value, { text: "", field: "" }])}>+ Add a question</button></div>
    </div>
  );
}

function Outcomes({ value, onChange }: { value: Outcome[]; onChange: (v: Outcome[]) => void }) {
  const set = (i: number, patch: Partial<Outcome>) => onChange(value.map((o, n) => (n === i ? { ...o, ...patch } : o)));
  return (
    <div style={{ display: "grid", gap: "0.5rem" }}>
      {value.map((o, i) => (
        <div key={i} style={row}>
          <input className="input" aria-label="Outcome" placeholder="Outcome" value={o.label} maxLength={40} style={{ width: 160 }} onChange={(e) => set(i, { label: e.target.value })} />
          <input className="input" aria-label="Tag to add" placeholder="Tag to add" value={o.tag} maxLength={40} style={{ width: 200 }} onChange={(e) => set(i, { tag: e.target.value })} />
          <input className="input" aria-label="When it applies" placeholder="When it applies" value={o.description} maxLength={LIMITS.value} style={{ flex: 1, minWidth: 220 }} onChange={(e) => set(i, { description: e.target.value })} />
          <button type="button" className="btn-ghost" aria-label="Remove outcome" onClick={() => onChange(value.filter((_, n) => n !== i))}>✕</button>
        </div>
      ))}
      <div><button type="button" className="btn-secondary" disabled={value.length >= LIMITS.outcomes} onClick={() => onChange([...value, { label: "", tag: "", description: "" }])}>+ Add an outcome</button></div>
    </div>
  );
}
