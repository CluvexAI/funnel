"use client";

// The public page a client opens from a social connect invite link (/social-connect/[token]). No Cluvex account is needed. It shows the brand the link is for and nothing else, and the client signs in
// to their own accounts with each platform's own sign-in. A link that is wrong, used, revoked or expired shows the same message. The first successful connection uses the link up.

import { useEffect, useState } from "react";
import { ConnectPanel, type Outcome, type PlatformRow } from "./connect-flow";

type State = { kind: "loading" } | { kind: "invalid"; message: string } | { kind: "ready"; brand: string; platforms: PlatformRow[] } | { kind: "done"; names: string[] };

export function InviteConnect({ token }: { token: string }) {
  const [state, setState] = useState<State>({ kind: "loading" });
  const base = `/api/social/invite/${encodeURIComponent(token)}`;

  useEffect(() => {
    let live = true;
    fetch(base, { cache: "no-store" })
      .then((r) => r.json().then((j) => ({ ok: r.ok, j })))
      .then(({ ok, j }) => { if (live) setState(ok && j.ok ? { kind: "ready", brand: String(j.brandName), platforms: j.platforms as PlatformRow[] } : { kind: "invalid", message: String(j.error ?? "This link is not valid. Ask for a new one.") }); })
      .catch(() => { if (live) setState({ kind: "invalid", message: "Could not open this link. Check your connection and try again." }); });
    return () => { live = false; };
  }, [base]);

  const post = async (path: string, body: unknown): Promise<Outcome> => {
    const r = await fetch(`${base}/${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
    const j = r ? await r.json().catch(() => null) : null;
    return r?.ok && j?.ok ? { ok: true, names: Array.isArray(j.connected) ? j.connected.map(String) : [] } : { ok: false, error: String(j?.error ?? "Something went wrong. Try again.") };
  };

  const box: React.CSSProperties = { maxWidth: 640, margin: "6vh auto", padding: "1.4rem", border: "1px solid var(--border)", background: "var(--bg-panel)", borderRadius: 16 };
  return (
    <main style={{ padding: "0 16px" }}>
      <div style={box}>
        {state.kind === "loading" ? <p>Checking your link…</p> : null}
        {state.kind === "invalid" ? (<><h1 style={{ fontSize: "1.2rem", margin: "0 0 6px" }}>Link not valid</h1><p style={{ color: "var(--text-muted)", margin: 0 }}>{state.message}</p></>) : null}
        {state.kind === "done" ? (<><h1 style={{ fontSize: "1.2rem", margin: "0 0 6px" }}>All set</h1><p style={{ color: "var(--text-muted)", margin: 0 }}><b>{state.names.join(", ")}</b> {state.names.length === 1 ? "is" : "are"} connected. You can close this page. This link has been used and will not work again.</p></>) : null}
        {state.kind === "ready" ? (
          <>
            <h1 style={{ fontSize: "1.2rem", margin: "0 0 6px" }}>Connect your account for {state.brand}</h1>
            <p style={{ color: "var(--text-muted)", margin: "0 0 12px", fontSize: "0.9rem" }}>Choose the channel to connect. You sign in on the platform itself, and you will not see anything else about {state.brand}. This link works once.</p>
            <ConnectPanel
              platforms={state.platforms}
              confirm={(grantId, picks) => post("grant", { grantId, picks })}
              bluesky={(handle, appPassword) => post("bluesky", { handle, appPassword })}
              onConnected={(names) => setState({ kind: "done", names })}
            />
          </>
        ) : null}
      </div>
    </main>
  );
}
