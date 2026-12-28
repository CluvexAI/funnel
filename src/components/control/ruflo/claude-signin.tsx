"use client";

import { useEffect, useRef, useState } from "react";
import { api, useApi } from "@/components/control/ui";
import { toast } from "@/components/pipeline/ui";
import { Field, Panel } from "@/components/control/agents/shared";

interface Account { available: boolean; connected: boolean; email?: string; plan?: string; apiKey: boolean }

const WAIT_MS = 5 * 60_000; // Claude Code gives the sign-in five minutes
const EVERY_MS = 4_000;

/** Admin > Ruflo > Coding Agent: connect the agency's own coding work to the admin's Claude account, with their email. */
export function ClaudeSignIn() {
  const { data, error, reload } = useApi<{ account: Account }>("/api/control/ruflo/claude");
  const [email, setEmail] = useState("");
  const [waiting, setWaiting] = useState(false);
  const [busy, setBusy] = useState(false);
  const since = useRef(0);
  const a = data?.account;

  // While the admin finishes signing in on claude.ai, look again every few seconds until it is confirmed or the time is up
  useEffect(() => {
    if (!waiting) return;
    if (a?.connected) { setWaiting(false); toast("Connected to Claude Code.", "success"); return; }
    if (Date.now() - since.current > WAIT_MS) { setWaiting(false); toast("The sign-in was not finished in time. Start it again.", "error"); return; }
    const t = setTimeout(reload, EVERY_MS);
    return () => clearTimeout(t);
  }, [waiting, a, reload]);

  const connect = async () => {
    setBusy(true);
    const r = await api("/api/control/ruflo/claude", { action: "connect", email });
    setBusy(false);
    if (r.ok) { since.current = Date.now(); setWaiting(true); toast("Finish signing in on claude.ai.", "success"); } else toast(String(r.error ?? "That didn't work."), "error");
  };
  const disconnect = async () => {
    setBusy(true);
    const r = await api("/api/control/ruflo/claude", { action: "disconnect" });
    setBusy(false);
    setWaiting(false);
    if (r.ok) { toast("Signed out of Claude Code.", "success"); reload(); } else toast(String(r.error ?? "That didn't work."), "error");
  };

  return (
    <Panel title="Claude Code sign-in" subtitle="Connect your own Claude account with your email. The agency's coding work then runs on your Claude subscription.">
      {error ? <div className="card" role="alert">{error}</div> : null}
      {a && !a.available ? <p style={{ margin: 0, fontSize: "0.85rem", color: "var(--text-secondary)" }}>This coding agent cannot manage a sign-in. Update it, or start it without <code>CODING_CLAUDE_LOGIN=0</code>.</p> : null}
      {a?.available && a.connected ? (
        <div style={{ display: "flex", gap: "0.75rem", alignItems: "center", flexWrap: "wrap" }}>
          <span style={{ fontSize: "0.9rem" }}>Connected as <b>{a.email}</b>{a.plan ? <> · {a.plan[0].toUpperCase() + a.plan.slice(1)} plan</> : null}</span>
          <button className="btn-secondary" disabled={busy} onClick={() => void disconnect()}>Sign out</button>
        </div>
      ) : null}
      {a?.available && !a.connected ? (
        <>
          <p style={{ margin: "0 0 0.6rem", fontSize: "0.85rem", color: "var(--text-secondary)" }}>
            {waiting ? "Waiting for you to finish signing in on claude.ai. A browser window opened on the computer the coding agent runs on." : a.apiKey ? "Not connected. Until you connect, the agency's runs use the platform's API key." : "Not connected, and there is no API key either, so the agency cannot run the coding agent yet."}
          </p>
          <div style={{ display: "flex", gap: "0.6rem", alignItems: "flex-end", flexWrap: "wrap" }}>
            <Field label="Your Claude email"><input className="input" type="email" autoComplete="email" placeholder="you@example.com" value={email} onChange={(e) => setEmail(e.target.value)} disabled={waiting} /></Field>
            <button className="btn-primary" disabled={busy || waiting || !email.trim()} onClick={() => void connect()}>{waiting ? "Waiting…" : "Connect Claude Code"}</button>
            {waiting ? <button className="btn-secondary" onClick={() => setWaiting(false)}>Cancel</button> : null}
          </div>
        </>
      ) : null}
      <p style={{ fontSize: "0.75rem", color: "var(--text-muted)", margin: "0.7rem 0 0" }}>
        Only your own (the agency&apos;s) coding work uses this sign-in. Resellers always run on the platform&apos;s API key, because Anthropic does not allow a Claude subscription to be used to serve other people. You sign in on claude.ai itself: this page never sees your password.
      </p>
    </Panel>
  );
}
