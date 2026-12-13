"use client";

// Downloads the Cluvex Chrome extension (.zip). A plain <a download> saves whatever the server answers, so an expired sign-in or a server
// error ended up as a broken file. This fetches the zip, checks it really is a zip, and only then hands it to the browser.
import { useState } from "react";

const FALLBACK_NAME = "cluvex-prospect-finder.zip";

function fileName(disposition: string | null): string {
  const m = /filename="?([^";]+)"?/i.exec(disposition ?? "");
  return m && /^[\w.-]{1,80}\.zip$/.test(m[1]) ? m[1] : FALLBACK_NAME;
}

export function ExtensionDownload({ label = "⬇ Download extension", style }: { label?: string; style?: React.CSSProperties }) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  const download = async () => {
    setBusy(true); setNote(null);
    try {
      const res = await fetch("/api/outreach/extension", { cache: "no-store", credentials: "same-origin" });
      const type = res.headers.get("content-type") ?? "";
      if (!res.ok || !type.includes("zip")) {
        let why = "";
        try { why = ((await res.json()) as { error?: string }).error ?? ""; } catch { /* not JSON */ }
        if (res.status === 401 || res.status === 403) why = "Your sign-in has expired. Reload the page, sign in again and retry.";
        setNote({ ok: false, text: why || `The server answered ${res.status} instead of the extension. Try again in a moment.` });
        return;
      }
      const blob = await res.blob();
      const head = new Uint8Array(await blob.slice(0, 4).arrayBuffer());
      if (blob.size < 100 || head[0] !== 0x50 || head[1] !== 0x4b) { setNote({ ok: false, text: "The download wasn't a valid zip file. Try again." }); return; }
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url; a.download = fileName(res.headers.get("content-disposition"));
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      setNote({ ok: true, text: `Downloaded ${a.download}. Unzip it, then in Chrome open chrome://extensions, turn on Developer mode and press Load unpacked.` });
    } catch {
      setNote({ ok: false, text: "Couldn't reach the server. Check your connection and try again." });
    } finally { setBusy(false); }
  };

  return (
    <>
      <button type="button" className="btn btn-secondary" style={style} disabled={busy} onClick={() => void download()}>{busy ? "Downloading…" : label}</button>
      {note ? <span role="status" style={{ fontSize: "0.82rem", flexBasis: "100%", color: note.ok ? "var(--text-primary)" : "var(--danger, #d33)" }}>{note.text}</span> : null}
    </>
  );
}
