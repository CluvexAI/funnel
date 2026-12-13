"use client";

// AI Meeting > Slides: decks the AI presents by sharing its screen, plus the Live-tab slide controls and a deck hook for Schedule.
import { useCallback, useEffect, useState } from "react";
import { confirmDialog } from "@/components/ui/dialogs";
import { MAX_SLIDES, type Deck, type Meeting, type Slide } from "@/lib/ai-meeting/types";

const card: React.CSSProperties = { background: "var(--bg-panel)", border: "1px solid var(--border)", borderRadius: 12, padding: "1.1rem 1.2rem", minWidth: 0 };
const muted: React.CSSProperties = { color: "var(--text-muted)", fontSize: "0.8rem", lineHeight: 1.5 };
const lab: React.CSSProperties = { display: "block", fontSize: "0.72rem", fontWeight: 600, color: "var(--text-secondary)", margin: "0.6rem 0 0.25rem" };

type Res = { ok: boolean; error?: string } & Record<string, unknown>;
async function call(path: string, method = "GET", body?: object): Promise<Res> {
  const r = await fetch(`/api/ai-meeting/${path}`, { method, cache: "no-store", headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined }).catch(() => null);
  return (await r?.json().catch(() => null)) ?? { ok: false, error: "Could not reach the server. Try again." };
}

export function useDecks(): { decks: Deck[]; reload: () => Promise<void> } {
  const [decks, setDecks] = useState<Deck[]>([]);
  const reload = useCallback(async () => { const r = await call("decks"); if (r.ok) setDecks(r.decks as Deck[]); }, []);
  useEffect(() => { void reload(); }, [reload]);
  return { decks, reload };
}

const blankSlide = (): Slide => ({ id: "", title: "", bullets: [], notes: "" });

export function DecksTab({ say }: { say: (s: string) => void }) {
  const { decks, reload } = useDecks();
  const [edit, setEdit] = useState<{ id?: string; title: string; slides: Slide[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [draft, setDraft] = useState<{ outline: string; count: number } | null>(null);
  const [working, setWorking] = useState("");

  const makeDraft = async () => {
    if (!draft) return;
    setWorking("The AI is drafting the deck…"); setErr("");
    const r = await call("decks/draft", "POST", { outline: draft.outline, count: draft.count });
    setWorking("");
    if (!r.ok) { setErr(r.error ?? "Could not draft the deck."); return; }
    const d = r.deck as { title: string; slides: Slide[] };
    setDraft(null); setEdit({ title: d.title, slides: d.slides }); say("Draft ready. Read it through, edit what you want, then save.");
  };
  const importFile = async (file: File | undefined) => {
    if (!file) return;
    if (!/\.pptx$/i.test(file.name)) { setErr("Choose a PowerPoint file ending in .pptx."); return; }
    setWorking(`Reading ${file.name}…`); setErr("");
    const r = await fetch("/api/ai-meeting/decks/import", { method: "PUT", cache: "no-store", headers: { "Content-Type": "application/octet-stream", "x-file-name": encodeURIComponent(file.name) }, body: file }).then((x) => x.json() as Promise<Res>).catch(() => null);
    setWorking("");
    if (!r?.ok) { setErr(r?.error ?? "Could not read that file."); return; }
    const d = r.deck as { title: string; slides: Slide[] };
    setEdit({ title: d.title, slides: d.slides });
    say(`Imported ${d.slides.length} slide${d.slides.length === 1 ? "" : "s"} (text and speaker notes only, not pictures).${r.cut ? " Only the first 60 were kept." : ""} Review them, then save.`);
  };

  const save = async () => {
    if (!edit) return;
    setBusy(true); setErr("");
    const r = await call("decks", "POST", edit);
    setBusy(false);
    if (!r.ok) { setErr(r.error ?? "Could not save."); return; }
    await reload(); setEdit(null); say("Deck saved.");
  };
  const remove = async (d: Deck) => {
    if (!(await confirmDialog(`Delete the deck "${d.title}"?`))) return;
    const r = await call(`decks/${d.id}`, "DELETE");
    if (r.ok) { await reload(); say("Deck deleted."); } else say(r.error ?? "Could not delete.");
  };
  const setSlide = (i: number, p: Partial<Slide>) => setEdit((e) => (e ? { ...e, slides: e.slides.map((s, j) => (j === i ? { ...s, ...p } : s)) } : e));
  const move = (i: number, d: number) => setEdit((e) => { if (!e) return e; const j = i + d; if (j < 0 || j >= e.slides.length) return e; const s = e.slides.slice(); [s[i], s[j]] = [s[j], s[i]]; return { ...e, slides: s }; });

  if (edit) {
    return (
      <div style={{ ...card, display: "grid", gap: 4 }}>
        <label style={lab} htmlFor="deck-title">Deck name</label>
        <input id="deck-title" className="input" value={edit.title} maxLength={120} onChange={(e) => setEdit({ ...edit, title: e.target.value })} placeholder="Product demo" />
        {edit.slides.map((s, i) => (
          <div key={i} style={{ border: "1px solid var(--border)", borderRadius: 10, padding: "0.8rem", marginTop: 10 }}>
            <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
              <b style={{ fontSize: "0.85rem", flex: 1 }}>Slide {i + 1}</b>
              <button type="button" className="btn-secondary" disabled={i === 0} onClick={() => move(i, -1)} aria-label="Move up">↑</button>
              <button type="button" className="btn-secondary" disabled={i === edit.slides.length - 1} onClick={() => move(i, 1)} aria-label="Move down">↓</button>
              <button type="button" className="btn-secondary" onClick={() => setEdit({ ...edit, slides: edit.slides.filter((_, j) => j !== i) })}>Remove</button>
            </div>
            <label style={lab}>Title (shown on screen)</label>
            <input className="input" value={s.title} maxLength={120} onChange={(e) => setSlide(i, { title: e.target.value })} />
            <label style={lab}>Bullets (one per line, shown on screen)</label>
            <textarea className="input" rows={4} value={s.bullets.join("\n")} onChange={(e) => setSlide(i, { bullets: e.target.value.split("\n") })} />
            <label style={lab}>Picture address (https, optional)</label>
            <input className="input" value={s.image ?? ""} onChange={(e) => setSlide(i, { image: e.target.value })} placeholder="https://…" />
            <label style={lab}>What the AI says for this slide (not shown on screen)</label>
            <textarea className="input" rows={3} value={s.notes} maxLength={1500} onChange={(e) => setSlide(i, { notes: e.target.value })} />
            <label style={lab}>A question to ask the attendees after this slide (optional, a quiz or a check)</label>
            <input className="input" value={s.question ?? ""} maxLength={300} onChange={(e) => setSlide(i, { question: e.target.value })} placeholder="Does this match how your team works today?" />
            {s.question ? (
              <>
                <label style={lab}>Key points of a good answer (optional: the AI grades attendees&apos; answers against this and never shows it)</label>
                <textarea className="input" rows={2} value={s.answer ?? ""} maxLength={600} onChange={(e) => setSlide(i, { answer: e.target.value })} placeholder="Mentions the weekly review and a named owner" />
              </>
            ) : null}
            <label style={lab}>Seconds on this slide in hands-free mode (optional, 10 to 600; empty: worked out from the notes)</label>
            <input className="input" type="number" min={10} max={600} value={s.seconds ?? ""} onChange={(e) => setSlide(i, { seconds: e.target.value ? Number(e.target.value) : undefined })} style={{ maxWidth: 140 }} />
          </div>
        ))}
        {edit.slides.length < MAX_SLIDES ? <button type="button" className="btn-secondary" style={{ justifySelf: "start", marginTop: 10 }} onClick={() => setEdit({ ...edit, slides: [...edit.slides, blankSlide()] })}>Add slide</button> : null}
        {err ? <div role="alert" style={{ color: "var(--red-400, #f87171)", fontSize: "0.82rem", marginTop: 8 }}>{err}</div> : null}
        <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
          <button type="button" className="btn-primary" disabled={busy} onClick={save}>{busy ? "Saving…" : "Save deck"}</button>
          <button type="button" className="btn-secondary" onClick={() => { setEdit(null); setErr(""); }}>Cancel</button>
        </div>
      </div>
    );
  }

  return (
    <div style={{ display: "grid", gap: 14 }}>
      <div style={{ ...card, display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
        <div style={{ flex: 1, minWidth: 220 }}>
          <b>Slides the AI shows on screen</b>
          <div style={muted}>Pick a deck when you schedule a Presenter meeting. The AI asks to share it in the call, you approve, and it says each slide&apos;s notes while you move the slides. Sharing works with Recall only.</div>
        </div>
        <button type="button" className="btn-primary" onClick={() => setEdit({ title: "", slides: [blankSlide()] })}>New deck</button>
        <button type="button" className="btn-secondary" disabled={Boolean(working)} onClick={() => setDraft(draft ? null : { outline: "", count: 6 })}>Draft with AI</button>
        <label className="btn-secondary" style={{ cursor: working ? "default" : "pointer", opacity: working ? 0.6 : 1 }}>Import PowerPoint<input type="file" accept=".pptx,application/vnd.openxmlformats-officedocument.presentationml.presentation" disabled={Boolean(working)} style={{ display: "none" }} onChange={(e) => { void importFile(e.target.files?.[0]); e.target.value = ""; }} /></label>
      </div>
      {working ? <div role="status" style={{ ...card, ...muted }}>{working}</div> : null}
      {err && !edit ? <div role="alert" style={{ ...card, color: "var(--red-400, #f87171)", fontSize: "0.82rem" }}>{err}</div> : null}
      {draft ? (
        <div style={{ ...card, display: "grid", gap: 4 }}>
          <b>Draft a deck with AI</b>
          <div style={muted}>Write what the deck should cover, in your own words. The AI uses only what you write (and nothing invented), and shows you a draft to edit. Nothing is saved or shared until you say so.</div>
          <label style={lab} htmlFor="deck-outline">What should it cover?</label>
          <textarea id="deck-outline" className="input" rows={6} maxLength={6000} value={draft.outline} onChange={(e) => setDraft({ ...draft, outline: e.target.value })} placeholder={"Welcome and who we are\nThe problem we solve\nHow the product works\nNext steps"} />
          <label style={lab} htmlFor="deck-count">Number of slides</label>
          <input id="deck-count" className="input" type="number" min={2} max={20} value={draft.count} onChange={(e) => setDraft({ ...draft, count: Number(e.target.value) || 6 })} style={{ maxWidth: 120 }} />
          <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
            <button type="button" className="btn-primary" disabled={Boolean(working) || draft.outline.trim().length < 10} onClick={() => void makeDraft()}>Draft the deck</button>
            <button type="button" className="btn-secondary" onClick={() => setDraft(null)}>Cancel</button>
          </div>
        </div>
      ) : null}
      {decks.length === 0 ? <div style={{ ...card, ...muted }}>No decks yet.</div> : decks.map((d) => (
        <div key={d.id} style={{ ...card, display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
          <div style={{ flex: 1, minWidth: 200 }}><b>{d.title}</b><div style={muted}>{d.slides.length} slide{d.slides.length === 1 ? "" : "s"}</div></div>
          <button type="button" className="btn-secondary" onClick={() => setEdit({ id: d.id, title: d.title, slides: d.slides })}>Edit</button>
          <button type="button" className="btn-secondary" onClick={() => remove(d)}>Delete</button>
        </div>
      ))}
    </div>
  );
}

/** The Live tab card that replaces "On screen now": share the deck, move slides, stop sharing. */
export function SlideControls({ meeting, act, active }: { meeting: Meeting; act: (b: object) => Promise<boolean>; active: boolean }) {
  const { decks } = useDecks();
  const [busy, setBusy] = useState(false);
  const deck = decks.find((d) => d.id === meeting.deckId);
  const idx = meeting.slideIndex ?? 0;
  const run = async (b: object) => { setBusy(true); try { await act(b); } finally { setBusy(false); } };
  if (!meeting.deckId) return <div style={card}><h3 style={{ margin: 0, fontSize: "0.88rem" }}>On screen now</h3><div style={{ ...muted, marginTop: 6 }}>No deck chosen. Choose one when you schedule a meeting (Slides tab to build it).</div></div>;
  const slide = deck?.slides[Math.min(idx, (deck?.slides.length ?? 1) - 1)];
  return (
    <div style={card}>
      <h3 style={{ margin: 0, fontSize: "0.88rem" }}>On screen now</h3>
      <div style={{ ...muted, marginTop: 6 }}>{deck ? `${deck.title}: ${meeting.sharing ? `slide ${idx + 1} of ${deck.slides.length}` : "not shared yet"}` : "Loading the deck…"}</div>
      {meeting.sharing && slide ? <div style={{ border: "1px solid var(--border)", borderRadius: 8, padding: "0.6rem", marginTop: 8, fontSize: "0.84rem" }}><b>{slide.title || "(no title)"}</b>{slide.bullets.length ? <ul style={{ margin: "4px 0 0", paddingLeft: 18 }}>{slide.bullets.slice(0, 4).map((b, i) => <li key={i}>{b}</li>)}</ul> : null}</div> : null}
      {meeting.shareError ? <div role="alert" style={{ color: "var(--red-400, #f87171)", fontSize: "0.8rem", marginTop: 6 }}>{meeting.shareError}</div> : null}
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 10 }}>
        {!meeting.sharing ? <button type="button" className="btn-primary" disabled={busy || !active || meeting.state === "joining"} onClick={() => run({ action: "share" })}>Share the deck</button> : (
          <>
            <button type="button" className="btn-secondary" disabled={busy || idx <= 0} onClick={() => run({ action: "slide", to: "prev", narrate: true })}>Previous</button>
            <button type="button" className="btn-primary" disabled={busy || !deck || idx >= deck.slides.length - 1} onClick={() => run({ action: "slide", to: "next", narrate: true })}>Next slide</button>
            <button type="button" className="btn-secondary" disabled={busy} onClick={() => run({ action: "narrate" })}>Say this slide again</button>
            <button type="button" className="btn-secondary" disabled={busy} onClick={() => run({ action: "unshare" })}>Stop sharing</button>
          </>
        )}
      </div>
      {!meeting.sharing && meeting.approvals.some((a) => a.kind === "share-screen" && !a.decided) ? <div style={{ ...muted, marginTop: 6 }}>Waiting for your approval below.</div> : null}
    </div>
  );
}
