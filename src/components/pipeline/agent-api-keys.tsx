"use client";

// AI Voice Agent → API Keys: connect the third-party services the agent uses (voice, model, transcriber, tools,
// phone numbers, storage, observability). Keys are stored on the server and are write-only — the browser only
// ever sees a ••••last4 hint.

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  CATEGORY_ORDER, groupedCards, providerById, type KeyCategory, type KeyProvider, type KeyStatus,
} from "@/lib/voice-keys/catalog";
import { SipTrunkPanel } from "./agent-sip-trunk";
import { confirmDialog } from "@/components/ui/dialogs";

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
async function call(url: string, init?: RequestInit) {
  const res = await fetch(url, { cache: "no-store", ...init, headers: { "content-type": "application/json", ...(init?.headers ?? {}) } });
  const d: Json = await res.json().catch(() => ({}));
  return { ok: res.ok && d.ok !== false, d };
}

// ─── Shared status (also drives the hints on the LLM / Transcriber / Voice sections) ──────────

export interface VoiceKeys {
  statuses: Record<string, KeyStatus>;
  loaded: boolean;
  reload: () => Promise<void>;
  setStatus: (s: KeyStatus) => void;
  isConnected: (providerId: string) => boolean;
}

export function useVoiceKeys(): VoiceKeys {
  const [statuses, setStatuses] = useState<Record<string, KeyStatus>>({});
  const [loaded, setLoaded] = useState(false);
  const reload = useCallback(async () => {
    const r = await call("/api/voice-keys");
    if (r.ok) setStatuses(r.d.statuses);
    setLoaded(true);
  }, []);
  useEffect(() => { void reload(); }, [reload]);
  const setStatus = useCallback((s: KeyStatus) => setStatuses((cur) => ({ ...cur, [s.id]: s })), []);
  // A saved key that the provider rejected is NOT connected — it needs fixing.
  const isConnected = useCallback((id: string) => Boolean(statuses[id]?.connected && statuses[id]?.lastTest?.ok !== false), [statuses]);
  return { statuses, loaded, reload, setStatus, isConnected };
}

/** One line under a section: "OpenAI key ✓ connected" or "… not connected — Add key". */
export function KeyHint({ providerId, keys, onAdd, note }: { providerId: string | null | undefined; keys: VoiceKeys; onAdd: () => void; note?: string }) {
  const p = providerId ? providerById(providerId) : undefined;
  if (!p || !keys.loaded) return null;
  const ok = keys.isConnected(p.id);
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", fontSize: "0.68rem", margin: "0.35rem 0 0.6rem", color: ok ? "var(--emerald-400)" : "var(--amber-400)" }}>
      <span aria-hidden="true">{ok ? "🔑" : "⚠"}</span>
      <span>{ok ? `${p.name} API key connected` : `${p.name} API key not connected${note ? ` — ${note}` : ""}`}</span>
      {!ok && <button type="button" className="btn-secondary" style={{ fontSize: "0.66rem", padding: "0.2rem 0.55rem" }} onClick={onAdd}>Add key</button>}
    </div>
  );
}

// ─── The page ────────────────────────────────────────────────────────────────

const KeyIcon = ({ size = 14 }: { size?: number }) => (
  <svg viewBox="0 0 20 20" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="6.5" cy="13.5" r="3.5" /><path d="M9 11 17 3M14 6l2 2M12 8l1.5 1.5" /></svg>
);

function Glyph({ p, size = 22 }: { p: KeyProvider; size?: number }) {
  return <span aria-hidden="true" style={{ width: size, height: size, borderRadius: 6, background: p.color, color: "var(--c-0b0c14)", display: "inline-grid", placeItems: "center", fontSize: size * 0.46, fontWeight: 900, flexShrink: 0, letterSpacing: "-0.03em" }}>{p.glyph}</span>;
}

/** `focus` opens one provider's dialog (a new object each time, so asking for the same provider twice works). */
export function ApiKeysPanel({ keys, focus }: { keys: VoiceKeys; focus?: { id: string; n: number } | null }) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<string | null>(focus?.id ?? null);
  useEffect(() => { if (focus) setOpen(focus.id); }, [focus]);

  const connectedIds = useMemo(() => new Set(Object.values(keys.statuses).filter((s) => s.connected && s.lastTest?.ok !== false).map((s) => s.id)), [keys.statuses]);
  const rejectedIds = useMemo(() => new Set(Object.values(keys.statuses).filter((s) => s.connected && s.lastTest?.ok === false).map((s) => s.id)), [keys.statuses]);
  const { connected, groups } = useMemo(() => groupedCards(connectedIds, query), [connectedIds, query]);
  const tagOf = (c: KeyCategory) => CATEGORY_ORDER.find((x) => x.id === c)?.tag ?? "";

  const card = (p: KeyProvider, blurb: string, category: KeyCategory, isConnected: boolean, keyId: string) => {
    const rejected = !isConnected && rejectedIds.has(p.id);
    return (
    <button
      key={keyId}
      type="button"
      onClick={() => setOpen(p.id)}
      aria-label={`${p.name} — ${tagOf(category)}${isConnected ? " (connected)" : rejected ? " (key rejected)" : ""}`}
      style={{ position: "relative", textAlign: "left", padding: "0.65rem 0.7rem", borderRadius: 10, cursor: "pointer", background: "color-mix(in srgb, var(--white) 4.5%, transparent)", border: "1px solid color-mix(in srgb, var(--white) 6%, transparent)", color: "var(--text-primary)", display: "grid", gap: 4, minHeight: 92, fontFamily: "inherit" }}
    >
      <span style={{ display: "flex", alignItems: "center", gap: 6, fontSize: "0.56rem", letterSpacing: "0.06em", color: "var(--text-muted)", fontWeight: 700 }}>
        <Glyph p={p} size={16} /> {tagOf(category)}
      </span>
      <span style={{ fontSize: "0.78rem", fontWeight: 800 }}>{p.name}</span>
      <span style={{ fontSize: "0.62rem", color: "var(--text-muted)", lineHeight: 1.4, display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>{blurb}</span>
      {isConnected ? <span title="Key connected" style={{ position: "absolute", top: 8, right: 8, color: "var(--emerald-400)" }}><KeyIcon /></span> : null}
      {rejected ? <span title="This key was rejected — open it to fix" style={{ position: "absolute", top: 8, right: 8, color: "var(--red-400)", fontSize: "0.8rem" }}>⚠</span> : null}
    </button>
    );
  };

  const grid: React.CSSProperties = { display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(168px, 1fr))", gap: "0.55rem" };
  const section = (title: string, body: React.ReactNode, id: string) => (
    <section key={id} aria-label={title} style={{ background: "color-mix(in srgb, var(--white) 3%, transparent)", border: "1px solid color-mix(in srgb, var(--white) 5%, transparent)", borderRadius: 12, padding: "0.7rem 0.75rem 0.8rem" }}>
      <h3 style={{ margin: "0 0 0.55rem", fontSize: "0.82rem", fontWeight: 800 }}>{title}</h3>
      {body}
    </section>
  );

  // SIP trunks have their own setup page (gateways, authentication, advanced options).
  if (open && providerById(open)?.custom === "sip") {
    return <SipTrunkPanel onBack={() => setOpen(null)} onChanged={() => void keys.reload()} />;
  }

  return (
    <div id="voice-api-keys" style={{ display: "grid", gap: "0.7rem" }}>
      <div>
        <h2 style={{ margin: 0, fontSize: "0.95rem", fontWeight: 800 }}>API Keys</h2>
        <p style={{ margin: "0.2rem 0 0", fontSize: "0.68rem", color: "var(--text-muted)", lineHeight: 1.5 }}>
          Connect the services your AI voice agent uses — language model, transcriber, voice, tools, phone numbers and storage. Keys are stored on the server and are never shown again after you save them.
        </p>
      </div>

      <input
        className="input"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Search integrations…"
        aria-label="Search integrations"
        style={{ fontSize: "0.74rem" }}
      />

      {!keys.loaded ? <p style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>Loading…</p> : (
        <>
          {connected.length > 0 && section("Connected", <div style={grid}>{connected.map((p) => card(p, p.cards[0].blurb, p.cards[0].category, true, `c-${p.id}`))}</div>, "connected")}
          {groups.map((g) => section(g.title, <div style={grid}>{g.items.map(({ provider, blurb }) => card(provider, blurb, g.id, connectedIds.has(provider.id), `${g.id}-${provider.id}`))}</div>, g.id))}
          {connected.length === 0 && groups.length === 0 ? <p style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>No integrations match “{query}”.</p> : null}
        </>
      )}

      {open && providerById(open) && !providerById(open)!.custom ? <KeyDialog provider={providerById(open)!} status={keys.statuses[open]} onClose={() => setOpen(null)} onStatus={keys.setStatus} /> : null}
    </div>
  );
}

// ─── Add / edit one provider's key ───────────────────────────────────────────

function KeyDialog({ provider: p, status, onClose, onStatus }: { provider: KeyProvider; status?: KeyStatus; onClose: () => void; onStatus: (s: KeyStatus) => void }) {
  const [values, setValues] = useState<Record<string, string>>(() => Object.fromEntries(p.fields.map((f) => [f.key, f.secret ? "" : status?.fields[f.key]?.value ?? ""])));
  const [busy, setBusy] = useState<"" | "save" | "test" | "remove">("");
  const [msg, setMsg] = useState<{ tone: "ok" | "warn" | "bad"; text: string } | null>(() => {
    const t = status?.lastTest;
    return t ? { tone: t.ok === true ? "ok" : t.ok === false ? "bad" : "warn", text: t.message } : null;
  });
  const connected = Boolean(status?.connected);
  const rejected = connected && status?.lastTest?.ok === false;
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);

  const show = (test: { ok: boolean | null; message: string } | null) => test && setMsg({ tone: test.ok === true ? "ok" : test.ok === false ? "bad" : "warn", text: test.message });

  const save = async () => {
    setBusy("save"); setMsg(null);
    const r = await call(`/api/voice-keys/${p.id}`, { method: "PUT", body: JSON.stringify({ values }) });
    if (r.ok) {
      onStatus(r.d.status);
      setValues((cur) => Object.fromEntries(p.fields.map((f) => [f.key, f.secret ? "" : cur[f.key]])));
      show(r.d.test);
    } else setMsg({ tone: "bad", text: r.d.error ?? "Couldn't save." });
    setBusy("");
  };
  const retest = async () => {
    setBusy("test"); setMsg(null);
    const r = await call(`/api/voice-keys/${p.id}/test`, { method: "POST" });
    if (r.ok) { onStatus(r.d.status); show(r.d.test); } else setMsg({ tone: "bad", text: r.d.error ?? "Test failed." });
    setBusy("");
  };
  const remove = async () => {
    if (!(await confirmDialog(`Remove the saved ${p.name} credentials? Agents that rely on them will stop working with ${p.name}.`))) return;
    setBusy("remove");
    const r = await call(`/api/voice-keys/${p.id}`, { method: "DELETE" });
    if (r.ok) { onStatus(r.d.status); onClose(); } else setMsg({ tone: "bad", text: r.d.error ?? "Couldn't remove." });
    setBusy("");
  };

  const tone = msg ? { ok: "var(--emerald-400)", warn: "var(--amber-400)", bad: "var(--red-400)" }[msg.tone] : "";
  return (
    <div role="dialog" aria-modal="true" aria-label={`${p.name} API key`} onClick={onClose} style={{ position: "fixed", inset: 0, zIndex: 200, background: "color-mix(in srgb, var(--black) 72%, transparent)", display: "grid", placeItems: "center", padding: 16 }}>
      <div onClick={(e) => e.stopPropagation()} style={{ width: "min(94vw, 460px)", maxHeight: "92vh", overflow: "auto", background: "var(--c-12131c)", border: "1px solid color-mix(in srgb, var(--white) 10%, transparent)", borderRadius: 14, padding: "1rem 1.1rem", display: "grid", gap: "0.7rem", boxShadow: "0 24px 70px color-mix(in srgb, var(--black) 60%, transparent)" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <Glyph p={p} size={30} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: "0.95rem", fontWeight: 800 }}>{p.name}</div>
            <div style={{ fontSize: "0.62rem", color: "var(--text-muted)" }}>{p.cards.map((c) => CATEGORY_ORDER.find((x) => x.id === c.category)?.tag).join(" · ")}</div>
          </div>
          {connected ? <span className={`badge ${rejected ? "badge-warning" : "badge-success"}`} style={{ fontSize: "0.58rem" }}>{rejected ? "Key rejected" : "Connected"}</span> : null}
          <button type="button" className="btn-ghost" aria-label="Close" onClick={onClose}>✕</button>
        </div>
        <p style={{ margin: 0, fontSize: "0.7rem", color: "var(--text-muted)", lineHeight: 1.5 }}>{p.cards[0].blurb}</p>

        {p.fields.map((f) => {
          const hint = status?.fields[f.key]?.hint;
          const common = { id: `key-${p.id}-${f.key}`, "aria-label": f.label, value: values[f.key] ?? "", autoComplete: "off", spellCheck: false, onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setValues({ ...values, [f.key]: e.target.value }) };
          const placeholder = f.secret && hint ? `${hint} (saved — leave blank to keep)` : f.placeholder;
          return (
            <label key={f.key} style={{ display: "grid", gap: 5, fontSize: "0.72rem", fontWeight: 700, color: "var(--text-label)" }}>
              <span>{f.label}{f.optional ? <span style={{ color: "var(--text-muted)", fontWeight: 500 }}> (optional)</span> : null}</span>
              {f.kind === "json"
                ? <textarea {...common} className="input" rows={5} placeholder={placeholder} style={{ fontFamily: "ui-monospace, monospace", fontSize: "0.68rem" }} />
                : <input {...common} className="input" type={f.secret ? "password" : "text"} placeholder={placeholder} />}
            </label>
          );
        })}

        {msg ? <div role="status" style={{ fontSize: "0.72rem", color: tone, lineHeight: 1.45 }}>{msg.tone === "ok" ? "✓ " : msg.tone === "bad" ? "⚠ " : "ℹ "}{msg.text}</div> : null}
        <div style={{ fontSize: "0.62rem", color: "var(--text-muted)", lineHeight: 1.45 }}>
          {p.verifiable ? "We check the key with " + p.name + " when you save." : `${p.name} can't be checked automatically — it's saved as entered.`} Keys stay on the server and are never shown again.
        </div>

        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button type="button" className="btn-primary" disabled={busy !== ""} onClick={() => void save()}>{busy === "save" ? "Saving…" : connected ? "Save changes" : p.verifiable ? "Save & test" : "Save"}</button>
          {connected && p.verifiable ? <button type="button" className="btn-secondary" disabled={busy !== ""} onClick={() => void retest()}>{busy === "test" ? "Testing…" : "Test saved key"}</button> : null}
          <button type="button" className="btn-secondary" onClick={onClose}>Close</button>
          {connected ? <button type="button" className="btn-secondary" disabled={busy !== ""} style={{ marginLeft: "auto", color: "var(--red-400)" }} onClick={() => void remove()}>Remove</button> : null}
        </div>
      </div>
    </div>
  );
}
