"use client";

// Ideal Customer Persona: describe the business, get 1 to 3 clear profiles of the people most likely to buy (what they want, what holds
// them back, where to reach them, what to say). Saved per workspace; a set can be copied as a plain-text brief.

import { useCallback, useEffect, useState } from "react";
import { personaBrief, MAX_PERSONAS, type Persona, type PersonaSet } from "@/lib/ideal-persona/persona";
import { IcpAgent, type AgentInfo } from "./icp-agent";

interface Summary { id: string; businessName: string; market: string; createdAt: number; personas: string[] }
interface Reply { ok: boolean; error?: string; [k: string]: unknown }

const call = async (path: string, init?: RequestInit): Promise<Reply> => {
  try {
    const res = await fetch(path, { ...init, headers: { ...(init?.body ? { "content-type": "application/json" } : {}), ...init?.headers } });
    const body = (await res.json().catch(() => ({}))) as Reply;
    return res.ok ? { ...body, ok: body.ok !== false } : { ...body, ok: false, error: typeof body.error === "string" ? body.error : "Something went wrong." };
  } catch {
    return { ok: false, error: "Could not reach the server." };
  }
};

const card: React.CSSProperties = { background: "var(--bg-panel)", border: "1px solid var(--border)", borderRadius: 16, padding: 18 };
const field: React.CSSProperties = { width: "100%", padding: "9px 11px", borderRadius: 10, border: "1px solid var(--border)", background: "transparent", color: "var(--text-primary)", fontSize: 14, boxSizing: "border-box", fontFamily: "inherit" };
const label: React.CSSProperties = { display: "block", fontSize: 12, fontWeight: 600, color: "var(--text-secondary, var(--text-muted))", margin: "12px 0 4px" };
const small: React.CSSProperties = { fontSize: 12, color: "var(--text-muted)" };
const pill = (primary = false): React.CSSProperties => ({ padding: "8px 16px", borderRadius: 999, fontSize: 13, fontWeight: 600, cursor: "pointer", border: primary ? "none" : "1px solid var(--border)", background: primary ? "var(--accent)" : "transparent", color: primary ? "#fff" : "var(--text-primary)" });

function Section({ title, items }: { title: string; items: string[] }) {
  if (!items.length) return null;
  return (
    <div style={{ marginTop: 14 }}>
      <div style={{ fontSize: 12, fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.4, color: "var(--text-muted)", marginBottom: 4 }}>{title}</div>
      <ul style={{ margin: 0, paddingLeft: 18, fontSize: 14, color: "var(--text-primary)", lineHeight: 1.55 }}>{items.map((t, i) => <li key={i}>{t}</li>)}</ul>
    </div>
  );
}

function PersonaCard({ p, n }: { p: Persona; n: number }) {
  const d = p.demographics;
  const facts = [["Age", d.age], ["Role", d.role], ["Income", d.income], ["Location", d.location], ["Household", d.household]].filter(([, v]) => v);
  return (
    <article style={card} aria-label={`Persona ${n}: ${p.name}`}>
      <div style={{ ...small, fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.5 }}>Persona {n}</div>
      <h3 style={{ margin: "2px 0 2px", fontSize: 20, color: "var(--text-primary)" }}>{p.name}</h3>
      {p.tagline && <div style={{ fontStyle: "italic", color: "var(--text-muted)", fontSize: 14 }}>&ldquo;{p.tagline}&rdquo;</div>}
      <p style={{ fontSize: 14, lineHeight: 1.6, color: "var(--text-primary)", margin: "10px 0 0" }}>{p.whoTheyAre}</p>
      {facts.length > 0 && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 10 }}>
          {facts.map(([k, v]) => <span key={k} style={{ ...small, padding: "3px 10px", borderRadius: 999, border: "1px solid var(--border)" }}>{k}: {v}</span>)}
        </div>
      )}
      <Section title="What they want" items={p.goals} />
      <Section title="What frustrates them" items={p.pains} />
      <Section title="What makes them look now" items={p.triggers} />
      <Section title="What holds them back" items={p.objections} />
      <Section title="Where to reach them" items={p.channels} />
      {p.messaging.headline && (
        <div style={{ marginTop: 14, padding: "10px 12px", borderRadius: 12, background: "color-mix(in srgb, var(--accent) 10%, transparent)" }}>
          <div style={{ ...small, fontWeight: 700 }}>Headline to try</div>
          <div style={{ fontSize: 15, fontWeight: 600, color: "var(--text-primary)" }}>{p.messaging.headline}</div>
        </div>
      )}
      <Section title="Message angles" items={p.messaging.hooks} />
      <Section title="Proof they need to see" items={p.messaging.proof} />
      <Section title="Do not say" items={p.messaging.avoid} />
      <Section title="Not a good fit" items={p.notAFit} />
    </article>
  );
}

export function IdealPersonaApp() {
  const [sets, setSets] = useState<Summary[]>([]);
  const [price, setPrice] = useState(0);
  const [balance, setBalance] = useState<number | null>(null);
  const [agent, setAgent] = useState<AgentInfo | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [current, setCurrent] = useState<PersonaSet | null>(null);
  const [businessName, setBusinessName] = useState("");
  const [offer, setOffer] = useState("");
  const [bestCustomers, setBestCustomers] = useState("");
  const [market, setMarket] = useState("");
  const [priceBand, setPriceBand] = useState("");
  const [goal, setGoal] = useState("");
  const [count, setCount] = useState(2);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);

  const load = useCallback(async () => {
    const r = await call("/api/ideal-persona");
    if (r.ok) { setSets(r.sets as Summary[]); setPrice(Number(r.price) || 0); setBalance(typeof r.balance === "number" ? r.balance : null); setAgent((r.agent as AgentInfo | undefined) ?? null); }
    setLoaded(true);
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function create() {
    setBusy(true); setError(""); setNote("");
    const r = await call("/api/ideal-persona", { method: "POST", body: JSON.stringify({ businessName, offer, bestCustomers, market, priceBand, goal, count }) });
    setBusy(false);
    if (!r.ok) return setError(String(r.error ?? "The personas could not be written."));
    setCurrent(r.set as PersonaSet);
    setConfirmDelete(false);
    await load();
  }
  async function open(id: string) {
    setError(""); setNote(""); setConfirmDelete(false);
    const r = await call(`/api/ideal-persona/${id}`);
    if (r.ok) setCurrent(r.set as PersonaSet); else setError(String(r.error ?? "Could not open that set."));
  }
  async function remove() {
    if (!current) return;
    const r = await call(`/api/ideal-persona/${current.id}`, { method: "DELETE" });
    if (!r.ok) return setError(String(r.error ?? "Could not delete it."));
    setCurrent(null); setConfirmDelete(false); setNote("Deleted.");
    await load();
  }
  async function copy() {
    if (!current) return;
    try { await navigator.clipboard.writeText(personaBrief(current)); setNote("Copied. Paste it into your ad brief, document or message."); }
    catch { setNote("Your browser did not allow copying. Select the text on the page instead."); }
  }

  const cost = price * count;
  const canCreate = !busy && businessName.trim().length >= 2 && offer.trim().length >= 15 && market.trim().length >= 2;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <header>
        <h1 style={{ margin: 0, fontSize: 24, color: "var(--text-primary)" }}>Ideal Customer Persona</h1>
        <p style={{ margin: "4px 0 0", fontSize: 14, color: "var(--text-muted)", maxWidth: 720 }}>
          Tell us about the business and who you serve now. You get clear profiles of the people most likely to buy: what they want, what holds them back, where to reach them and what to say. Anything we had to guess is listed so you can check it.
        </p>
      </header>

      <div style={{ display: "flex", gap: 16, flexWrap: "wrap", alignItems: "flex-start" }}>
        <section style={{ ...card, flex: "1 1 340px", maxWidth: 440 }} aria-label="Describe the business">
          <label style={{ ...label, marginTop: 0 }} htmlFor="ip-name">Business name</label>
          <input id="ip-name" style={field} value={businessName} maxLength={80} onChange={(e) => setBusinessName(e.target.value)} />
          <label style={label} htmlFor="ip-offer">What it sells, and what that does for people</label>
          <textarea id="ip-offer" style={{ ...field, minHeight: 84 }} value={offer} maxLength={700} onChange={(e) => setOffer(e.target.value)} placeholder="For example: teeth whitening and braces for adults who want a straighter smile without long treatment." />
          <label style={label} htmlFor="ip-market">Where your customers are</label>
          <input id="ip-market" style={field} value={market} maxLength={120} onChange={(e) => setMarket(e.target.value)} placeholder="A city, region or country" />
          <label style={label} htmlFor="ip-best">Your best current customers (optional, but it makes the result much better)</label>
          <textarea id="ip-best" style={{ ...field, minHeight: 64 }} value={bestCustomers} maxLength={700} onChange={(e) => setBestCustomers(e.target.value)} placeholder="Who buys most, who refers others, who you enjoy working with." />
          <label style={label} htmlFor="ip-price">Typical price (optional)</label>
          <input id="ip-price" style={field} value={priceBand} maxLength={60} onChange={(e) => setPriceBand(e.target.value)} placeholder="For example: $200 to $400 a visit" />
          <label style={label} htmlFor="ip-goal">What you want more of (optional)</label>
          <input id="ip-goal" style={field} value={goal} maxLength={200} onChange={(e) => setGoal(e.target.value)} placeholder="For example: higher-value clients, fewer price shoppers" />
          <label style={label} htmlFor="ip-count">How many personas</label>
          <select id="ip-count" style={field} value={count} onChange={(e) => setCount(Number(e.target.value))}>
            {Array.from({ length: MAX_PERSONAS }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
          <div style={{ display: "flex", alignItems: "center", gap: 12, marginTop: 16, flexWrap: "wrap" }}>
            <button style={{ ...pill(true), opacity: canCreate ? 1 : 0.5 }} disabled={!canCreate} onClick={() => void create()}>{busy ? "Writing…" : "Create personas"}</button>
            <span style={small}>{balance === null ? "Not metered for the agency" : `${cost} credit${cost === 1 ? "" : "s"} · ${balance} left`}</span>
          </div>
          {error && <div role="alert" style={{ marginTop: 12, fontSize: 13, color: "var(--red-400)" }}>{error}</div>}
        </section>

        <section style={{ flex: "2 1 420px", display: "flex", flexDirection: "column", gap: 14, minWidth: 0 }} aria-label="Personas">
          {current ? (
            <>
              <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <div style={{ flex: 1, minWidth: 180 }}>
                  <div style={{ fontWeight: 700, fontSize: 16, color: "var(--text-primary)" }}>{current.input.businessName}</div>
                  <div style={small}>{current.input.market} · {new Date(current.createdAt).toLocaleDateString()}</div>
                </div>
                <button style={pill()} onClick={() => void copy()}>Copy as text</button>
                {confirmDelete
                  ? <><button style={pill(true)} onClick={() => void remove()}>Delete for good</button><button style={pill()} onClick={() => setConfirmDelete(false)}>Keep it</button></>
                  : <button style={pill()} onClick={() => setConfirmDelete(true)}>Delete</button>}
              </div>
              {note && <div role="status" style={small}>{note}</div>}
              {current.personas.map((p, i) => <PersonaCard key={i} p={p} n={i + 1} />)}
              {current.assumptions.length > 0 && (
                <div style={{ ...card, borderColor: "color-mix(in srgb, #F59E0B 55%, var(--border))" }}>
                  <div style={{ fontWeight: 700, fontSize: 14, color: "var(--text-primary)" }}>What we assumed</div>
                  <p style={{ ...small, margin: "2px 0 6px" }}>You did not say these, so the writer guessed. Check each one against your real customers.</p>
                  <ul style={{ margin: 0, paddingLeft: 18, fontSize: 14, lineHeight: 1.55, color: "var(--text-primary)" }}>{current.assumptions.map((a, i) => <li key={i}>{a}</li>)}</ul>
                </div>
              )}
            </>
          ) : (
            <div style={{ ...card, textAlign: "center", color: "var(--text-muted)", fontSize: 14, padding: 32 }}>
              {loaded && sets.length === 0 ? "Fill in the form and choose Create personas. Your personas appear here." : "Choose a saved set below, or create new personas."}
              {note && <div role="status" style={{ ...small, marginTop: 8 }}>{note}</div>}
            </div>
          )}

          {sets.length > 0 && (
            <div style={card}>
              <div style={{ fontWeight: 700, fontSize: 14, color: "var(--text-primary)", marginBottom: 8 }}>Saved personas</div>
              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                {sets.map((s) => (
                  <button key={s.id} onClick={() => void open(s.id)} aria-current={current?.id === s.id} style={{ textAlign: "left", padding: "9px 12px", borderRadius: 12, cursor: "pointer", border: "1px solid var(--border)", background: current?.id === s.id ? "color-mix(in srgb, var(--accent) 12%, transparent)" : "transparent", color: "var(--text-primary)", fontSize: 14 }}>
                    <b>{s.businessName}</b> <span style={small}>· {s.market}</span>
                    <div style={small}>{s.personas.join(" · ")}</div>
                  </button>
                ))}
              </div>
            </div>
          )}
        </section>
      </div>

      <IcpAgent sets={sets} currentId={current?.id ?? null} agent={agent} balance={balance} />
    </div>
  );
}
