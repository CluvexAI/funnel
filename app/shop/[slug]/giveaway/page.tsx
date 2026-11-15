"use client";

// /shop/:slug/giveaway — the PUBLIC giveaway page. People tick the actions they
// completed, enter name + phone and get their points, rank and the consolation
// offer. Their personal share link (?ref=entryId) earns "Refer a friend" points.

import { Suspense, useEffect, useState } from "react";
import { useParams, useSearchParams } from "next/navigation";

interface Info {
  ok: boolean;
  active: boolean;
  businessName: string;
  prize?: string;
  title?: string;
  photoUrl?: string;
  actions?: { id: string; kind: string; label: string; points: number; link: string }[];
  questions?: { id: string; label: string }[];
  cadence?: string;
  announceAt?: string;
  entries?: number;
  winnerName?: string | null;
}
interface Joined {
  entryId: string;
  points: number;
  rank: number;
  entries: number;
  verifiedPurchase: boolean;
  consolation: { mode: "code" | "auto"; label: string; code: string; validUntil: string };
  message: string;
}

const ORANGE = "#F97316";
const field: React.CSSProperties = { width: "100%", boxSizing: "border-box", border: "1px solid #0F172A", borderRadius: 12, padding: "0.7rem 0.85rem", fontSize: "0.95rem", fontFamily: "inherit", background: "#fff", color: "#0F172A" };

export default function GiveawayPage() {
  return (
    <Suspense fallback={<div style={{ minHeight: "100dvh", background: "#FFF7ED" }} />}>
      <Inner />
    </Suspense>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main style={{ minHeight: "100dvh", background: "linear-gradient(180deg,#FFF7ED,#FFEDD5)", padding: "1.2rem 1rem 3rem", boxSizing: "border-box", color: "#0F172A", fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, sans-serif" }}>
      <div style={{ maxWidth: 480, margin: "0 auto" }}>{children}</div>
    </main>
  );
}

function Inner() {
  const { slug } = useParams<{ slug: string }>();
  const search = useSearchParams();
  const ref = search.get("ref") ?? "";
  const [info, setInfo] = useState<Info | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [done, setDone] = useState<Record<string, boolean>>({});
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [joined, setJoined] = useState<Joined | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    fetch(`/api/shop/${slug}/giveaway`)
      .then((r) => r.json())
      .then((j: Info & { error?: string }) => (j.ok ? setInfo(j) : setErr(j.error ?? "Giveaway not found.")))
      .catch(() => setErr("Couldn't load the giveaway."));
  }, [slug]);

  async function join() {
    setBusy(true);
    setErr(null);
    try {
      const r = await fetch(`/api/shop/${slug}/giveaway`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, phone, answers, ref, done: Object.keys(done).filter((k) => done[k]) }),
      });
      const j = (await r.json()) as Joined & { ok?: boolean; error?: string };
      if (!r.ok || j.ok === false) setErr(j.error ?? "Couldn't enter you.");
      else setJoined(j);
    } catch {
      setErr("Network error — please try again.");
    } finally {
      setBusy(false);
    }
  }

  if (!info && !err) return <Shell><div style={{ textAlign: "center", color: "#64748B", padding: "3rem 0" }}>Loading…</div></Shell>;
  if (!info) return <Shell><div style={{ textAlign: "center", padding: "3rem 0" }}>{err}</div></Shell>;
  if (!info.active) {
    return (
      <Shell>
        <div style={{ textAlign: "center", padding: "3rem 1rem" }}>
          <div style={{ fontSize: "2.4rem" }}>🏆</div>
          <h1 style={{ fontSize: "1.2rem" }}>No giveaway is running right now</h1>
          <p style={{ color: "#64748B", fontSize: "0.9rem" }}>Check back soon — {info.businessName} runs giveaways regularly.</p>
        </div>
      </Shell>
    );
  }

  if (joined) {
    const myLink = `${window.location.origin}/shop/${slug}/giveaway?ref=${joined.entryId}`;
    const wa = `https://wa.me/?text=${encodeURIComponent(`I just entered the ${info.title} at ${info.businessName}! Win ${info.prize}: ${myLink}`)}`;
    return (
      <Shell>
        <div style={{ background: "#fff", border: "1px solid #0F172A", borderRadius: 20, padding: "1.4rem", textAlign: "center", boxShadow: "0 12px 30px rgba(15,23,42,0.15)" }}>
          <div style={{ fontSize: "2.4rem" }}>🎉</div>
          <h1 style={{ fontSize: "1.25rem", margin: "6px 0" }}>{joined.message}</h1>
          <div style={{ fontSize: "2.2rem", fontWeight: 800, color: ORANGE }}>{joined.points} pts</div>
          <div style={{ color: "#64748B", fontSize: "0.85rem" }}>Rank #{joined.rank} of {joined.entries}{joined.verifiedPurchase ? " · purchase verified ✓" : ""}</div>
          <p style={{ fontSize: "0.88rem", lineHeight: 1.5, margin: "1rem 0 0.4rem" }}>Earn more points by sharing — every new friend who joins through your link adds to your score.</p>
          <a href={wa} target="_blank" rel="noopener noreferrer" style={{ display: "block", background: "#25D366", color: "#fff", textDecoration: "none", fontWeight: 800, borderRadius: 14, padding: "0.8rem", marginTop: 8 }}>Share on WhatsApp</a>
          <button type="button" onClick={() => { void navigator.clipboard?.writeText(myLink); setCopied(true); }} style={{ ...field, marginTop: 8, fontWeight: 700, cursor: "pointer" }}>{copied ? "Link copied ✓" : "Copy my link"}</button>
          <div style={{ background: "#FFF4EC", border: "1px solid #FCDCC4", borderRadius: 14, padding: "0.9rem", marginTop: 16, textAlign: "left" }}>
            <div style={{ fontWeight: 800, fontSize: "0.85rem" }}>🎁 Didn’t win? You still save</div>
            <div style={{ fontSize: "0.85rem", marginTop: 4 }}>
              {joined.consolation.label || "A store discount"}
              {joined.consolation.mode === "code" && joined.consolation.code ? <> — use code <b style={{ fontFamily: "monospace", background: "#fff", padding: "0.1rem 0.4rem", borderRadius: 6 }}>{joined.consolation.code}</b></> : " — applied automatically at the store"}
            </div>
          </div>
          <a href={`/shop/${slug}/home`} style={{ display: "inline-block", marginTop: 16, color: ORANGE, fontWeight: 800, textDecoration: "none" }}>Visit {info.businessName} →</a>
        </div>
      </Shell>
    );
  }

  const selectable = (info.actions ?? []).filter((a) => ["instagram", "facebook", "share", "visit"].includes(a.kind));
  const auto = (info.actions ?? []).filter((a) => !["instagram", "facebook", "share", "visit"].includes(a.kind));
  const canJoin = name.trim() && phone.replace(/\D/g, "").length >= 10 && !busy;

  return (
    <Shell>
      <div style={{ background: "#fff", border: "1px solid #0F172A", borderRadius: 20, overflow: "hidden", boxShadow: "0 12px 30px rgba(15,23,42,0.15)" }}>
        {info.photoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={info.photoUrl} alt={info.prize} style={{ width: "100%", maxHeight: 240, objectFit: "cover", display: "block" }} />
        ) : null}
        <div style={{ padding: "1.2rem" }}>
          <div style={{ fontSize: "0.7rem", fontWeight: 800, letterSpacing: "0.1em", color: ORANGE }}>{(info.cadence ?? "daily").toUpperCase()} GIVEAWAY · {info.businessName}</div>
          <h1 style={{ fontSize: "1.4rem", margin: "6px 0 2px" }}>{info.title}</h1>
          <div style={{ fontSize: "0.95rem" }}>Win: <b>{info.prize}</b></div>
          <div style={{ fontSize: "0.78rem", color: "#64748B", marginTop: 4 }}>
            {info.entries ?? 0} entr{info.entries === 1 ? "y" : "ies"} so far · highest points wins
            {info.announceAt ? ` · winner announced ${new Date(info.announceAt).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}` : ""}
          </div>
          {info.winnerName ? <div style={{ marginTop: 8, background: "#DCFCE7", borderRadius: 10, padding: "0.5rem 0.7rem", fontSize: "0.85rem" }}>🏆 Latest winner: <b>{info.winnerName}</b></div> : null}

          <div style={{ fontWeight: 800, margin: "1.2rem 0 0.5rem", fontSize: "0.9rem" }}>Earn entries</div>
          {selectable.map((a) => (
            <label key={a.id} style={{ display: "flex", alignItems: "center", gap: 10, border: "1px solid #E2E8F0", borderRadius: 12, padding: "0.65rem 0.8rem", marginBottom: 8, cursor: "pointer" }}>
              <input type="checkbox" checked={!!done[a.id]} onChange={(e) => setDone((d) => ({ ...d, [a.id]: e.target.checked }))} style={{ width: 18, height: 18, accentColor: ORANGE }} />
              <span style={{ flex: 1, fontSize: "0.88rem" }}>
                {a.label}
                {a.link ? <> · <a href={a.link} target="_blank" rel="noopener noreferrer" style={{ color: ORANGE, fontWeight: 700 }}>open</a></> : null}
              </span>
              <b style={{ color: ORANGE, fontSize: "0.82rem" }}>+{a.points}</b>
            </label>
          ))}
          {auto.map((a) => (
            <div key={a.id} style={{ display: "flex", alignItems: "center", gap: 10, background: "#F8FAFC", borderRadius: 12, padding: "0.65rem 0.8rem", marginBottom: 8, fontSize: "0.85rem", color: "#475569" }}>
              <span style={{ flex: 1 }}>{a.label}<div style={{ fontSize: "0.72rem", color: "#94A3B8" }}>{a.kind === "buy" ? "Auto-verified from your orders (matched by phone)" : a.kind === "refer" ? "Counts when a new friend joins through your link" : "Added by the store after review"}</div></span>
              <b style={{ color: ORANGE, fontSize: "0.82rem" }}>+{a.points}</b>
            </div>
          ))}

          <div style={{ fontWeight: 800, margin: "1.1rem 0 0.5rem", fontSize: "0.9rem" }}>Your details</div>
          <input style={field} placeholder="Your name" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} autoComplete="name" />
          <input style={{ ...field, marginTop: 8 }} placeholder="Phone number" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} maxLength={20} autoComplete="tel" />
          {(info.questions ?? []).map((q) => (
            <input key={q.id} style={{ ...field, marginTop: 8 }} placeholder={q.label} value={answers[q.id] ?? ""} onChange={(e) => setAnswers((a) => ({ ...a, [q.id]: e.target.value }))} maxLength={200} />
          ))}
          {err ? <div style={{ color: "#B91C1C", fontSize: "0.82rem", marginTop: 10 }}>{err}</div> : null}
          <button type="button" disabled={!canJoin} onClick={() => void join()} style={{ width: "100%", marginTop: 14, background: ORANGE, color: "#fff", border: "none", borderRadius: 14, padding: "0.9rem", fontWeight: 800, fontSize: "1rem", cursor: canJoin ? "pointer" : "not-allowed", opacity: canJoin ? 1 : 0.5 }}>{busy ? "Entering…" : "Enter giveaway"}</button>
          <div style={{ fontSize: "0.68rem", color: "#94A3B8", marginTop: 8, textAlign: "center" }}>Your details are shared only with {info.businessName}.</div>
        </div>
      </div>
    </Shell>
  );
}
