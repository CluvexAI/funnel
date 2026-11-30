"use client";
// Short Video Reels: shown when YouTube asks this server to prove it is not a robot. An admin adds the cookies of a YouTube session (a cookies.txt file exported from a browser) and the link is read again.
// The cookies are one file for the whole server (/api/control/youtube-access, admin only); a reseller is told to ask the admin.

import { useRef, useState } from "react";
import { err, muted } from "./ui";

/** Whether an error is YouTube's robot check, or about the saved cookies: then this box is shown. */
export const needsYoutubeAccess = (message: string): boolean => /not a robot|youtube cookies/i.test(message);

export function YoutubeAccessBox({ onSaved }: { onSaved: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const input = useRef<HTMLInputElement>(null);

  const upload = async (file: File | undefined) => {
    if (!file) return;
    setError(""); setNote("");
    if (file.size > 1_000_000) { setError("That file is too large to be a cookies.txt file."); return; }
    setBusy(true);
    try {
      const res = await fetch("/api/control/youtube-access", { method: "POST", cache: "no-store", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ cookies: await file.text() }) });
      const j = (await res.json().catch(() => null)) as { ok?: boolean; error?: string; count?: number; signedIn?: boolean } | null;
      if (res.status === 401 || res.status === 403) { setError("Only an admin can add YouTube cookies for this server. Ask your admin, or upload the video file."); return; }
      if (!res.ok || !j?.ok) { setError(j?.error ?? "The cookies could not be saved."); return; }
      setNote(j.signedIn ? `Saved ${j.count} YouTube cookies (signed in). Reading the video again…` : `Saved ${j.count} YouTube cookies, but they are not from a signed-in session: sign in to YouTube before exporting if YouTube still refuses.`);
      onSaved();
    } catch { setError("Could not reach the server. Try again."); }
    finally { setBusy(false); if (input.current) input.current.value = ""; }
  };

  return (
    <div data-testid="youtube-access" style={{ border: "1px solid var(--border)", borderRadius: 12, padding: "0.65rem 0.8rem", marginTop: 8, display: "grid", gap: 6, background: "color-mix(in srgb, var(--accent) 6%, transparent)" }}>
      <strong style={{ fontSize: "0.84rem" }}>Let this server sign in to YouTube</strong>
      <ol style={{ ...muted, margin: 0, paddingLeft: "1.1rem", fontSize: "0.78rem" }}>
        <li>Open a private window and sign in to YouTube (a spare Google account is best).</li>
        <li>Open youtube.com in that window and export its cookies as <b>cookies.txt</b> (Netscape format) with an extension such as &quot;Get cookies.txt LOCALLY&quot;.</li>
        <li>Close the private window without signing out, then add the file here.</li>
      </ol>
      <div>
        <input ref={input} type="file" accept=".txt,text/plain" hidden onChange={(e) => void upload(e.target.files?.[0])} />
        <button type="button" className="btn-secondary" disabled={busy} onClick={() => input.current?.click()} style={{ padding: "5px 14px", fontSize: "0.8rem" }}>{busy ? "Saving…" : "Add YouTube cookies (cookies.txt)"}</button>
      </div>
      <p style={{ ...muted, margin: 0, fontSize: "0.72rem" }}>Admins only. Only the YouTube and Google cookies in the file are kept, on this server; they are never shown again.</p>
      {error ? <p role="alert" style={err}>{error}</p> : null}
      {note ? <p role="status" style={{ ...muted, margin: 0 }}>{note}</p> : null}
    </div>
  );
}
