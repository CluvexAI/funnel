"use client";

// AI Voice Agent → Phone & SMS: use the connected Twilio account to buy numbers, place calls and send SMS / WhatsApp.
// Everything here costs money or contacts a real person, so every action asks for confirmation first.

import { useCallback, useEffect, useState } from "react";
import { CALL_LANGUAGES, COUNTRIES, MAX_CALL_MESSAGE, MAX_SMS_BODY, NUMBER_TYPES, type Channel, type NumberType } from "@/lib/twilio/validate";
import type { VoiceKeys } from "./agent-api-keys";
import { confirmDialog } from "@/components/ui/dialogs";

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
async function api(url: string, body?: unknown) {
  const res = await fetch(url, { cache: "no-store", ...(body !== undefined ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : {}) });
  const d: Json = await res.json().catch(() => ({}));
  return { ok: res.ok && d.ok !== false, d };
}

interface Owned { sid: string; phoneNumber: string; friendlyName: string; capabilities: { voice: boolean; sms: boolean; mms: boolean } }
interface Found { phoneNumber: string; friendlyName: string; locality: string; region: string; capabilities: { voice: boolean; sms: boolean; mms: boolean } }
interface Overview { connected: boolean; error?: string; balance: { balance: number; currency: string } | null; numbers: Owned[]; config: { phoneNumber: string; messagingServiceSid: string; whatsappSender: string } }
interface Activity { id: string; kind: string; ok: boolean; to: string; from: string; sid: string; detail: string; at: number }

const hint: React.CSSProperties = { fontSize: "0.66rem", color: "var(--text-muted)", lineHeight: 1.5, margin: 0 };
const lab: React.CSSProperties = { display: "grid", gap: 5, fontSize: "0.7rem", fontWeight: 700, color: "var(--text-label)" };
const box: React.CSSProperties = { background: "color-mix(in srgb, var(--white) 3%, transparent)", border: "1px solid color-mix(in srgb, var(--white) 7%, transparent)", borderRadius: 12, padding: "0.8rem 0.9rem", display: "grid", gap: "0.6rem" };
const money = (n: number, unit: string) => `${unit === "USD" ? "$" : `${unit} `}${n.toFixed(2)}`;
const KIND: Record<string, string> = { buy: "Bought number", release: "Released number", call: "Call", sms: "SMS", whatsapp: "WhatsApp" };

const Caps = ({ c }: { c: Owned["capabilities"] }) => (
  <span style={{ display: "inline-flex", gap: 4 }}>
    {c.voice && <span className="badge badge-neutral" style={{ fontSize: "0.56rem" }}>voice</span>}
    {c.sms && <span className="badge badge-neutral" style={{ fontSize: "0.56rem" }}>SMS</span>}
    {c.mms && <span className="badge badge-neutral" style={{ fontSize: "0.56rem" }}>MMS</span>}
  </span>
);

export function PhoneMessagingPanel({ keys, onAddKey }: { keys: VoiceKeys; onAddKey: () => void }) {
  const [tab, setTab] = useState<"numbers" | "call" | "message" | "activity">("numbers");
  const [ov, setOv] = useState<Overview | null>(null);
  const [note, setNote] = useState<{ tone: "ok" | "bad"; text: string } | null>(null);

  const load = useCallback(async () => {
    const r = await api("/api/twilio/overview");
    if (r.ok) setOv(r.d as unknown as Overview);
  }, []);
  useEffect(() => { void load(); }, [load, keys.statuses.twilio?.savedAt]);

  const result = (ok: boolean, text: string) => setNote({ tone: ok ? "ok" : "bad", text });

  // ── not connected ──
  if (ov && !ov.connected) {
    return (
      <div id="voice-phone" style={{ display: "grid", gap: "0.7rem" }}>
        <Header />
        <div style={{ ...box, justifyItems: "start" }}>
          <b style={{ fontSize: "0.85rem" }}>Connect Twilio first</b>
          <p style={hint}>Add your Twilio Account SID and Auth token in API Keys. Then you can buy numbers, place calls and send SMS or WhatsApp from here.</p>
          <button type="button" className="btn-primary" onClick={onAddKey}>Add Twilio key</button>
        </div>
      </div>
    );
  }

  return (
    <div id="voice-phone" style={{ display: "grid", gap: "0.7rem" }}>
      <Header />
      {!ov ? <p style={hint}>Loading…</p> : (
        <>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            {ov.balance ? <span className="badge badge-success" style={{ fontSize: "0.66rem" }}>Twilio balance {money(ov.balance.balance, ov.balance.currency)}</span> : null}
            <span className="badge badge-neutral" style={{ fontSize: "0.66rem" }}>{ov.numbers.length} number{ov.numbers.length === 1 ? "" : "s"}</span>
            <button type="button" className="btn-ghost" style={{ fontSize: "0.66rem" }} onClick={() => void load()}>↻ Refresh</button>
          </div>
          {ov.error ? (
            <div role="alert" style={{ ...box, borderColor: "color-mix(in srgb, var(--red-400) 40%, transparent)" }}>
              <span style={{ color: "var(--red-400)", fontSize: "0.74rem" }}>⚠ {ov.error}</span>
              <button type="button" className="btn-secondary" style={{ justifySelf: "start" }} onClick={onAddKey}>Check the Twilio key</button>
            </div>
          ) : null}

          <div role="tablist" aria-label="Phone and messaging" style={{ display: "flex", gap: "1.1rem", borderBottom: "1px solid var(--border)" }}>
            {([["numbers", "Numbers"], ["call", "Place a call"], ["message", "Send message"], ["activity", "Activity"]] as const).map(([id, label]) => (
              <button key={id} role="tab" aria-selected={tab === id} onClick={() => { setTab(id); setNote(null); }} style={{ background: "none", border: 0, borderBottom: `2px solid ${tab === id ? "var(--accent)" : "transparent"}`, color: tab === id ? "var(--text-primary)" : "var(--text-muted)", fontWeight: 700, fontSize: "0.74rem", padding: "0.5rem 0", cursor: "pointer", fontFamily: "inherit" }}>{label}</button>
            ))}
          </div>

          {note ? <div role="status" style={{ fontSize: "0.74rem", lineHeight: 1.5, color: note.tone === "ok" ? "var(--emerald-400)" : "var(--red-400)" }}>{note.tone === "ok" ? "✓ " : "⚠ "}{note.text}</div> : null}

          {tab === "numbers" ? <Numbers ov={ov} reload={load} result={result} /> : null}
          {tab === "call" ? <CallForm ov={ov} reload={load} result={result} /> : null}
          {tab === "message" ? <MessageForm ov={ov} result={result} reload={load} /> : null}
          {tab === "activity" ? <ActivityList /> : null}
        </>
      )}
    </div>
  );
}

function Header() {
  return (
    <div>
      <h2 style={{ margin: 0, fontSize: "0.95rem", fontWeight: 800 }}>Phone &amp; SMS</h2>
      <p style={{ ...hint, marginTop: "0.2rem" }}>Buy numbers, place calls and send SMS or WhatsApp through your Twilio account. These are real actions: numbers are billed monthly, calls per minute and messages per message.</p>
    </div>
  );
}

// ─── Numbers ─────────────────────────────────────────────────────────────────

function Numbers({ ov, reload, result }: { ov: Overview; reload: () => Promise<void>; result: (ok: boolean, text: string) => void }) {
  const [country, setCountry] = useState("US");
  const [type, setType] = useState<NumberType>("Local");
  const [areaCode, setAreaCode] = useState("");
  const [contains, setContains] = useState("");
  const [busy, setBusy] = useState<string>("");
  const [found, setFound] = useState<{ numbers: Found[]; price: { monthly: number; unit: string } | null } | null>(null);

  const search = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy("search"); setFound(null);
    const r = await api("/api/twilio/numbers/search", { country, type, areaCode, contains });
    setBusy("");
    if (r.ok) { setFound({ numbers: r.d.numbers, price: r.d.price }); result(true, r.d.numbers.length ? `${r.d.numbers.length} number${r.d.numbers.length === 1 ? "" : "s"} available.` : "No numbers match — try another area code or type."); }
    else result(false, r.d.error ?? "Search failed.");
  };

  const buy = async (n: Found) => {
    const cost = found?.price ? `about ${money(found.price.monthly, found.price.unit)} per month` : "a monthly fee (see Twilio's pricing)";
    if (!(await confirmDialog(`Buy ${n.phoneNumber}?\n\nTwilio will charge ${cost} to your Twilio account until you release the number. Some countries also need a regulatory bundle before the number works.`))) return;
    setBusy(n.phoneNumber);
    const r = await api("/api/twilio/numbers/buy", { phoneNumber: n.phoneNumber, confirm: true });
    setBusy("");
    if (r.ok) { setFound((f) => (f ? { ...f, numbers: f.numbers.filter((x) => x.phoneNumber !== n.phoneNumber) } : f)); await reload(); result(true, `${r.d.phoneNumber} is now yours.`); }
    else result(false, r.d.error ?? "Couldn't buy that number.");
  };

  const release = async (n: Owned) => {
    if (!(await confirmDialog(`Release ${n.phoneNumber}?\n\nYou will stop being billed for it, but you can't get this number back.`))) return;
    setBusy(n.sid);
    const r = await api("/api/twilio/numbers/release", { sid: n.sid, confirm: true });
    setBusy("");
    if (r.ok) { await reload(); result(true, `${n.phoneNumber} was released.`); } else result(false, r.d.error ?? "Couldn't release that number.");
  };

  return (
    <div style={{ display: "grid", gap: "0.8rem" }}>
      <section style={box} aria-label="Your numbers">
        <b style={{ fontSize: "0.8rem" }}>Your numbers</b>
        {ov.numbers.length === 0 ? <p style={hint}>You don&apos;t own any Twilio numbers yet. Search below to buy one.</p> : ov.numbers.map((n) => (
          <div key={n.sid} style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", padding: "0.4rem 0", borderTop: "1px solid color-mix(in srgb, var(--white) 5%, transparent)" }}>
            <code style={{ fontSize: "0.78rem", flex: 1, minWidth: 130 }}>{n.phoneNumber}</code>
            <Caps c={n.capabilities} />
            {ov.config.phoneNumber === n.phoneNumber ? <span className="badge badge-success" style={{ fontSize: "0.56rem" }}>default caller ID</span> : null}
            <button type="button" className="btn-secondary" style={{ fontSize: "0.66rem", color: "var(--red-400)" }} disabled={busy !== ""} onClick={() => void release(n)} aria-label={`Release ${n.phoneNumber}`}>{busy === n.sid ? "Releasing…" : "Release"}</button>
          </div>
        ))}
      </section>

      <form style={box} onSubmit={search} aria-label="Buy a number">
        <b style={{ fontSize: "0.8rem" }}>Buy a number</b>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(130px,1fr))", gap: 8 }}>
          <label style={lab}>Country<select className="input" value={country} onChange={(e) => setCountry(e.target.value)}>{COUNTRIES.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}</select></label>
          <label style={lab}>Type<select className="input" value={type} onChange={(e) => setType(e.target.value as NumberType)}>{NUMBER_TYPES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}</select></label>
          <label style={lab}>Area code (optional)<input className="input" inputMode="numeric" value={areaCode} maxLength={6} placeholder="e.g. 415" onChange={(e) => setAreaCode(e.target.value)} /></label>
          <label style={lab}>Contains (optional)<input className="input" value={contains} maxLength={10} placeholder="digits, * = any" onChange={(e) => setContains(e.target.value)} /></label>
        </div>
        <button type="submit" className="btn-primary" style={{ justifySelf: "start" }} disabled={busy !== ""}>{busy === "search" ? "Searching…" : "Search numbers"}</button>
        {found ? (
          <div style={{ display: "grid", gap: 4 }}>
            <p style={hint}>{found.price ? `Price: about ${money(found.price.monthly, found.price.unit)} per month for each number, billed by Twilio.` : "Twilio bills a monthly fee for each number."}</p>
            {found.numbers.map((n) => (
              <div key={n.phoneNumber} style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", padding: "0.4rem 0", borderTop: "1px solid color-mix(in srgb, var(--white) 5%, transparent)" }}>
                <div style={{ flex: 1, minWidth: 150 }}>
                  <code style={{ fontSize: "0.78rem" }}>{n.phoneNumber}</code>
                  {n.locality || n.region ? <div style={hint}>{[n.locality, n.region].filter(Boolean).join(", ")}</div> : null}
                </div>
                <Caps c={n.capabilities} />
                <button type="button" className="btn-primary" style={{ fontSize: "0.68rem", padding: "0.35rem 0.8rem" }} disabled={busy !== ""} onClick={() => void buy(n)} aria-label={`Buy ${n.phoneNumber}`}>{busy === n.phoneNumber ? "Buying…" : "Buy"}</button>
              </div>
            ))}
          </div>
        ) : null}
      </form>
    </div>
  );
}

// ─── Place a call ────────────────────────────────────────────────────────────

function CallForm({ ov, reload, result }: { ov: Overview; reload: () => Promise<void>; result: (ok: boolean, text: string) => void }) {
  const [from, setFrom] = useState(ov.config.phoneNumber || ov.numbers[0]?.phoneNumber || "");
  const [to, setTo] = useState("");
  const [language, setLanguage] = useState("en-US");
  const [message, setMessage] = useState("");
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (!from) setFrom(ov.config.phoneNumber || ov.numbers[0]?.phoneNumber || ""); }, [ov, from]);

  const go = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!(await confirmDialog(`Call ${to || "this number"} now?\n\nThis places a real phone call from ${from}. Twilio bills the call per minute.`))) return;
    setBusy(true);
    const r = await api("/api/twilio/call", { to, from, message, language, consent });
    setBusy(false);
    if (r.ok) { result(true, `Call ${r.d.status}. Twilio id ${r.d.sid}. It rings in a few seconds.`); setConsent(false); await reload(); } else result(false, r.d.error ?? "Couldn't place the call.");
  };

  if (ov.numbers.length === 0) return <div style={box}><p style={hint}>Buy a number first (Numbers tab) — calls need a number to call from.</p></div>;
  return (
    <form style={box} onSubmit={go} aria-label="Place a call">
      <b style={{ fontSize: "0.8rem" }}>Place a call</b>
      <p style={hint}>The call reads your message aloud, then hangs up. Trial Twilio accounts can only call numbers verified in Twilio.</p>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(170px,1fr))", gap: 8 }}>
        <label style={lab}>Call from<select className="input" value={from} onChange={(e) => setFrom(e.target.value)}>{ov.numbers.map((n) => <option key={n.sid} value={n.phoneNumber}>{n.phoneNumber}</option>)}</select></label>
        <label style={lab}>Call to<input className="input" type="tel" value={to} placeholder="+919876543210" autoComplete="off" onChange={(e) => setTo(e.target.value)} /></label>
        <label style={lab}>Language<select className="input" value={language} onChange={(e) => setLanguage(e.target.value)}>{CALL_LANGUAGES.map((l) => <option key={l.code} value={l.code}>{l.label}</option>)}</select></label>
      </div>
      <label style={lab}>What the call says <span style={{ color: "var(--text-muted)", fontWeight: 500 }}>({message.length}/{MAX_CALL_MESSAGE})</span>
        <textarea className="input" rows={3} maxLength={MAX_CALL_MESSAGE} value={message} placeholder="Hello, this is a reminder about your appointment tomorrow at 5 PM." onChange={(e) => setMessage(e.target.value)} />
      </label>
      <label style={{ display: "flex", gap: 8, alignItems: "flex-start", fontSize: "0.7rem", cursor: "pointer" }}>
        <input type="checkbox" style={{ accentColor: "var(--accent)", marginTop: 2 }} checked={consent} onChange={(e) => setConsent(e.target.checked)} />
        <span>This person has agreed to be called, and the call follows the calling rules (consent, Do-Not-Call, calling hours) that apply to them.</span>
      </label>
      <button type="submit" className="btn-primary" style={{ justifySelf: "start" }} disabled={busy || !consent || !to.trim() || !message.trim()}>{busy ? "Calling…" : "Place call"}</button>
    </form>
  );
}

// ─── Send SMS / WhatsApp ─────────────────────────────────────────────────────

function MessageForm({ ov, reload, result }: { ov: Overview; reload: () => Promise<void>; result: (ok: boolean, text: string) => void }) {
  const [channel, setChannel] = useState<Channel>("sms");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [body, setBody] = useState("");
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const waReady = /^whatsapp:\+/.test(ov.config.whatsappSender);

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!(await confirmDialog(`Send this ${channel === "sms" ? "SMS" : "WhatsApp message"} to ${to || "this number"} now?\n\nIt is a real message, billed per message by Twilio.`))) return;
    setBusy(true);
    const r = await api("/api/twilio/message", { channel, to, from: channel === "sms" ? from : "", body, consent });
    setBusy(false);
    if (r.ok) { result(true, `${channel === "sms" ? "SMS" : "WhatsApp message"} ${r.d.status}. Twilio id ${r.d.sid}.`); setConsent(false); setBody(""); await reload(); } else result(false, r.d.error ?? "Couldn't send the message.");
  };

  return (
    <form style={box} onSubmit={send} aria-label="Send a message">
      <b style={{ fontSize: "0.8rem" }}>Send a message</b>
      <div role="radiogroup" aria-label="Channel" style={{ display: "inline-flex", gap: 4 }}>
        {([["sms", "SMS"], ["whatsapp", "WhatsApp"]] as const).map(([id, label]) => (
          <button key={id} type="button" role="radio" aria-checked={channel === id} className={channel === id ? "btn-primary" : "btn-secondary"} style={{ fontSize: "0.7rem", padding: "0.3rem 0.8rem" }} onClick={() => setChannel(id)}>{label}</button>
        ))}
      </div>
      {channel === "whatsapp" ? (
        <p style={{ ...hint, color: waReady ? "var(--text-muted)" : "var(--amber-400)" }}>
          {waReady ? `Sending from ${ov.config.whatsappSender}. ` : "Add your WhatsApp sender (looks like whatsapp:+14155238886) in API Keys → Twilio first. "}
          WhatsApp only delivers free-form messages to people who messaged you in the last 24 hours — otherwise Twilio needs an approved template.
        </p>
      ) : <p style={hint}>Trial Twilio accounts can only text numbers verified in Twilio. Standard carrier rules (opt-in, STOP) apply.</p>}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(170px,1fr))", gap: 8 }}>
        {channel === "sms" ? (
          <label style={lab}>Send from
            <select className="input" value={from} onChange={(e) => setFrom(e.target.value)}>
              <option value="">{ov.config.messagingServiceSid ? "Messaging Service (default)" : ov.config.phoneNumber ? `Default caller ID (${ov.config.phoneNumber})` : "Choose a number"}</option>
              {ov.numbers.map((n) => <option key={n.sid} value={n.phoneNumber}>{n.phoneNumber}</option>)}
            </select>
          </label>
        ) : null}
        <label style={lab}>Send to<input className="input" type="tel" value={to} placeholder="+919876543210" autoComplete="off" onChange={(e) => setTo(e.target.value)} /></label>
      </div>
      <label style={lab}>Message <span style={{ color: "var(--text-muted)", fontWeight: 500 }}>({body.length}/{MAX_SMS_BODY})</span>
        <textarea className="input" rows={3} maxLength={MAX_SMS_BODY} value={body} placeholder="Hi! Your booking is confirmed for tomorrow at 5 PM." onChange={(e) => setBody(e.target.value)} />
      </label>
      <label style={{ display: "flex", gap: 8, alignItems: "flex-start", fontSize: "0.7rem", cursor: "pointer" }}>
        <input type="checkbox" style={{ accentColor: "var(--accent)", marginTop: 2 }} checked={consent} onChange={(e) => setConsent(e.target.checked)} />
        <span>This person has agreed to receive messages from us, and the message follows the messaging rules that apply to them.</span>
      </label>
      <button type="submit" className="btn-primary" style={{ justifySelf: "start" }} disabled={busy || !consent || !to.trim() || !body.trim() || (channel === "whatsapp" && !waReady)}>{busy ? "Sending…" : channel === "sms" ? "Send SMS" : "Send WhatsApp message"}</button>
    </form>
  );
}

// ─── Activity ────────────────────────────────────────────────────────────────

function ActivityList() {
  const [items, setItems] = useState<Activity[] | null>(null);
  useEffect(() => { void api("/api/twilio/activity").then((r) => setItems(r.ok ? r.d.activity : [])); }, []);
  if (items === null) return <p style={hint}>Loading…</p>;
  if (items.length === 0) return <div style={box}><p style={hint}>Nothing yet. Numbers you buy, calls you place and messages you send are listed here.</p></div>;
  return (
    <div style={box}>
      {items.map((a) => (
        <div key={a.id} style={{ display: "flex", gap: 8, alignItems: "baseline", flexWrap: "wrap", fontSize: "0.72rem", padding: "0.3rem 0", borderTop: "1px solid color-mix(in srgb, var(--white) 5%, transparent)" }}>
          <span style={{ color: a.ok ? "var(--emerald-400)" : "var(--red-400)", fontWeight: 800 }}>{a.ok ? "✓" : "✕"}</span>
          <b>{KIND[a.kind] ?? a.kind}</b>
          <code>{a.to || a.from}</code>
          <span style={{ color: "var(--text-muted)", flex: 1 }}>{a.detail}</span>
          <span style={{ color: "var(--text-muted)", fontSize: "0.62rem" }}>{new Date(a.at).toLocaleString()}</span>
        </div>
      ))}
    </div>
  );
}
