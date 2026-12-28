"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { PageHead } from "@/components/control/ui";

const UI_URL = process.env.NEXT_PUBLIC_OPENMAUSBOT_URL || "http://127.0.0.1:5199";

const LINKS: [string, string][] = [
  ["Website", "https://www.openmausbot.com"],
  ["Download", "https://www.openmausbot.com/download"],
  ["Source code", "https://github.com/milind-soni/OpenMausBot"],
];

type Status = "checking" | "starting" | "up" | "down";
type DemoBrowser = { configured: boolean; reachable: boolean; sessions?: number; max?: number; message: string };

/** Admin > OpenMausBot: shows the real OpenMausBot app (bot list on the left, a chat for every bot) when it is running on this computer. */
export function OpenMausBotScreen() {
  // Browser-only probe: keep the first client render identical to the server's.
  const [mounted, setMounted] = useState(false);
  const [status, setStatus] = useState<Status>("checking");
  const [attempt, setAttempt] = useState(0);
  const [demo, setDemo] = useState<DemoBrowser | null>(null);
  const [why, setWhy] = useState("");

  useEffect(() => setMounted(true), []);

  useEffect(() => {
    if (!mounted) return;
    let cancelled = false;
    setStatus("checking"); setWhy("");
    // no-cors: we only need to know something answers; the reply itself is opaque.
    const probe = (): Promise<boolean> => fetch(UI_URL, { mode: "no-cors", signal: AbortSignal.timeout(6000) }).then(() => true).catch(() => false);
    void (async () => {
      if (await probe()) { if (!cancelled) setStatus("up"); return; }
      if (cancelled) return;
      // Not running: ask Cluvex to start it (Check again does this too), then wait for it to answer.
      const r = await fetch("/api/openmausbot/ui", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }).then((x) => x.json()).catch(() => null) as { state?: string; message?: string } | null;
      if (cancelled) return;
      if (!r || r.state === "failed") { setWhy(r?.message ?? "Cluvex could not be asked to start it."); setStatus("down"); return; }
      setStatus("starting");
      for (let i = 0; i < 40 && !cancelled; i++) {
        await new Promise((res) => setTimeout(res, 3000));
        if (await probe()) { if (!cancelled) setStatus("up"); return; }
      }
      if (!cancelled) { setWhy("It did not answer in two minutes. The first start can take longer; press Check again."); setStatus("down"); }
    })();
    return () => { cancelled = true; };
  }, [mounted, attempt]);

  // The AI Meeting live-demo browser (server to server); this only reads its status.
  useEffect(() => {
    if (!mounted) return;
    let off = false;
    fetch("/api/ai-meeting/status", { cache: "no-store" })
      .then((r) => r.json())
      .then((j: { openMausBot?: DemoBrowser }) => { if (!off && j.openMausBot) setDemo(j.openMausBot); })
      .catch(() => undefined);
    return () => { off = true; };
  }, [mounted, attempt]);

  return (
    <>
      <div style={{ marginBottom: "0.5rem" }}>
        <Link href="/control" className="btn-secondary" style={{ display: "inline-block", fontSize: "0.78rem", padding: "0.3rem 0.7rem", textDecoration: "none" }}>← Back</Link>
      </div>
      <PageHead title="OpenMausBot" subtitle="Your team of AI bots: pick a bot on the left and chat with it on the right." />
      <div style={{ display: "flex", flexWrap: "wrap", gap: "0.75rem", alignItems: "center", marginBottom: "0.75rem", fontSize: "0.8rem" }}>
        {status === "up" && <a href={UI_URL} target="_blank" rel="noopener noreferrer">Open in a new tab ↗</a>}
        {LINKS.map(([label, href]) => (
          <a key={href} href={href} target="_blank" rel="noopener noreferrer" style={{ color: "var(--text-muted)" }}>{label} ↗</a>
        ))}
      </div>
      {mounted && demo ? (
        <div className="card" style={{ marginBottom: "0.75rem", fontSize: "0.8rem" }} role="status">
          <b style={{ color: "var(--text-primary)" }}>Demo browser for AI Meeting</b>
          <div style={{ color: demo.configured && !demo.reachable ? "var(--red-400, #f87171)" : "var(--text-muted)", marginTop: 4 }}>
            {demo.message}{demo.reachable && demo.max ? ` (${demo.sessions ?? 0} of ${demo.max} in use)` : ""}
          </div>
        </div>
      ) : null}
      {!mounted || status === "checking" ? (
        <div className="card" style={{ color: "var(--text-muted)", fontSize: "0.85rem" }}>Looking for OpenMausBot on this computer…</div>
      ) : status === "starting" ? (
        <div className="card" role="status" style={{ color: "var(--text-muted)", fontSize: "0.85rem" }}>Starting OpenMausBot&apos;s chat screen… the first start can take a minute or two.</div>
      ) : status === "up" ? (
        <iframe
          title="OpenMausBot"
          src={UI_URL}
          allow="fullscreen; clipboard-read; clipboard-write; microphone"
          allowFullScreen
          style={{ width: "100%", height: "calc(100vh - 12rem)", minHeight: 520, border: "1px solid rgba(255,255,255,0.08)", borderRadius: 10, background: "#0f0f12", colorScheme: "dark" }}
        />
      ) : (
        <div className="card">
          <b style={{ color: "var(--text-primary)" }}>OpenMausBot is not running on this computer</b>
          <p style={{ margin: "0.35rem 0 0.6rem", fontSize: "0.85rem", color: "var(--text-muted)" }}>
            Cluvex starts both programs for you: the bot server (port 8799) and the chat screen (port 5199, <code>{UI_URL}</code>). {why || "Press Check again to try once more."}
          </p>
          <p style={{ margin: "0 0 0.4rem", fontSize: "0.78rem", color: "var(--text-muted)" }}>To start them yourself, from <code>E:\Adoll\OpenMausBot</code>:</p>
          <pre style={{ margin: "0 0 0.6rem", fontSize: "0.75rem", whiteSpace: "pre-wrap", color: "var(--text-muted)" }}>
{`node --experimental-strip-types server/dev-server.ts
node node_modules/vite/bin/vite.js`}
          </pre>
          <button type="button" className="btn-secondary" onClick={() => setAttempt((n) => n + 1)}>Check again</button>
          <p style={{ margin: "0.6rem 0 0", fontSize: "0.75rem", color: "var(--text-muted)" }}>
            This page can only show it on the same computer. Opened from another device or over the public tunnel, a local address can&apos;t be loaded.
          </p>
        </div>
      )}
    </>
  );
}
