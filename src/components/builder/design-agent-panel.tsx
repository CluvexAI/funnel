"use client";

// The AI Design Agent panel of the website editor: a chat that edits the page section by section. It sends the draft on screen to
// /api/websites/:id/design-agent and hands the returned operations to the editor, which applies them as one undo step.
// Only mounted in the editor, after the site has loaded in the browser, so reading localStorage here cannot break hydration.

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { useVoice } from "@/components/assistant/use-voice";
import type { Language } from "@/lib/assistant/limits";
import type { DesignOp } from "./design-ops";
import { EditorIcon } from "./editor-icons";
import type { FunnelDoc, GlobalStyles } from "./model";
import { COLOR_SCHEMES, schemePatch } from "./theme";

interface Message { role: "user" | "assistant"; text: string; changes?: string[]; error?: boolean }
interface Chat { id: string; title: string; messages: Message[] }

export const PROMPT_TEMPLATES: Array<{ group: string; name: string; prompt: string }> = [
  { group: "Whole page", name: "Build my home page", prompt: "Build a complete home page for [your business name], which does [what you do] in [your city]. Include a hero, services, why choose us, FAQ, a call to action and a footer." },
  { group: "Whole page", name: "Landing page for one offer", prompt: "Build a landing page for [your offer] with a hero, benefits, steps, FAQ and one clear call to action." },
  { group: "Sections", name: "Add a pricing section", prompt: "Add a pricing section before the footer with these plans: [your plans and prices]." },
  { group: "Sections", name: "Add an FAQ", prompt: "Add an FAQ section answering the questions a new customer of [your business] would ask." },
  { group: "Sections", name: "Add a contact section", prompt: "Add a contact section with phone [your phone] and email [your email]." },
  { group: "Edit the selection", name: "Rewrite this", prompt: "Rewrite the selected section to be clearer and more convincing. Keep the facts." },
  { group: "Edit the selection", name: "Shorter", prompt: "Make the text in the selected section shorter." },
  { group: "Design", name: "Change the colors", prompt: "Change the site colors to a [dark / warm / calm] theme." },
];

const LANGUAGES: Array<{ key: string; voice: Language; label: string }> = [
  { key: "English", voice: "en", label: "English" },
  { key: "Hindi", voice: "hi", label: "हिन्दी" },
  { key: "Hinglish", voice: "hinglish", label: "Hinglish" },
];

const storeKey = (siteId: string) => `cluvex:design-agent:${siteId}`;
const readChats = (siteId: string): Chat[] => {
  try {
    const raw = JSON.parse(window.localStorage.getItem(storeKey(siteId)) ?? "[]") as unknown;
    return Array.isArray(raw) ? (raw as Chat[]).filter((c) => c && Array.isArray(c.messages)) : [];
  } catch { return []; }
};
const newChat = (): Chat => ({ id: `chat_${Date.now().toString(36)}`, title: "New chat", messages: [] });

export interface DesignAgentPanelProps {
  siteId: string;
  doc: FunnelDoc;
  pageId: string;
  selected: { id: string; name: string } | null;
  onClearSelection: () => void;
  /** Applies the agent's operations to that page and says what changed. */
  onApply: (pageId: string, ops: DesignOp[]) => { done: string[]; skipped: number };
  onUndo: () => void;
  /** The brand colour picker in the composer. */
  onTheme: (patch: Partial<GlobalStyles>) => void;
}

export function DesignAgentPanel({ siteId, doc, pageId, selected, onClearSelection, onApply, onUndo, onTheme }: DesignAgentPanelProps) {
  const [chats, setChats] = useState<Chat[]>(() => readChats(siteId));
  const [chat, setChat] = useState<Chat>(() => readChats(siteId)[0] ?? newChat());
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [view, setView] = useState<"chat" | "history" | "templates">("chat");
  const [language, setLanguage] = useState(LANGUAGES[0]);
  const [voiceError, setVoiceError] = useState("");
  const [mode, setMode] = useState<"agent" | "ask">("agent");
  const [effort, setEffort] = useState<"low" | "medium" | "high">("medium");
  const [menu, setMenu] = useState<"more" | "language" | null>(null);
  const [file, setFile] = useState<{ name: string; text: string } | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const voice = useVoice(language.voice);
  const endRef = useRef<HTMLDivElement | null>(null);
  // The reply arrives seconds later: apply it with the editor as it is then, not as it was when the message was sent.
  const applyRef = useRef(onApply);
  useEffect(() => { applyRef.current = onApply; });

  useEffect(() => { endRef.current?.scrollIntoView?.({ block: "end" }); }, [chat.messages.length, busy]);

  const remember = (next: Chat) => {
    setChat(next);
    setChats((list) => {
      const all = [next, ...list.filter((c) => c.id !== next.id)].slice(0, 20);
      try { window.localStorage.setItem(storeKey(siteId), JSON.stringify(all)); } catch { /* history is a convenience */ }
      return all;
    });
  };

  const send = async () => {
    const message = text.trim();
    if (!message || busy) return;
    const history = chat.messages.filter((m) => !m.error).map((m) => ({ role: m.role, text: m.text }));
    const asked: Chat = { ...chat, title: chat.messages.length ? chat.title : message.slice(0, 60), messages: [...chat.messages, { role: "user", text: message }] };
    remember(asked);
    setText("");
    const reference = file ? `${file.name}\n${file.text}` : "";
    setFile(null);
    setBusy(true);
    let answer: Message;
    try {
      const res = await fetch(`/api/websites/${encodeURIComponent(siteId)}/design-agent`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message, history, doc, pageId, selectedId: selected?.id ?? null, language: language.key, mode, effort, reference }),
      });
      const j = (await res.json().catch(() => ({}))) as { reply?: string; ops?: DesignOp[]; error?: string };
      if (!res.ok || !Array.isArray(j.ops)) answer = { role: "assistant", text: j.error ?? "That did not work. Nothing was changed.", error: true };
      else {
        const out = j.ops.length ? applyRef.current(pageId, j.ops) : { done: [], skipped: 0 };
        // Say what really happened: the model's sentence is not proof that anything changed.
        const note = j.ops.length && !out.done.length ? " (Nothing on the page could be changed.)" : out.skipped ? ` (${out.skipped} change(s) could not be applied.)` : "";
        answer = { role: "assistant", text: `${j.reply ?? "Done."}${note}`, changes: out.done };
      }
    } catch {
      answer = { role: "assistant", text: "Could not reach the server. Nothing was changed.", error: true };
    }
    remember({ ...asked, messages: [...asked.messages, answer] });
    setBusy(false);
  };

  const mic = () => {
    if (voice.listening) { voice.stop(); return; }
    setVoiceError("");
    voice.listen({
      onFinal: (said) => setText((t) => (t ? `${t} ${said}` : said)),
      onSilence: () => setVoiceError("Nothing was heard."),
      onError: () => setVoiceError("The microphone is blocked or not available."),
    });
  };

  const attach = async (picked: File | undefined) => {
    if (!picked) return;
    if (picked.size > 200_000) { setVoiceError("Attach a text file under 200 KB."); return; }
    setVoiceError("");
    setFile({ name: picked.name.slice(0, 80), text: (await picked.text()).slice(0, 5800) });
  };
  const clearHistory = () => {
    try { window.localStorage.removeItem(storeKey(siteId)); } catch { /* nothing saved */ }
    setChats([]); setChat(newChat()); setView("chat"); setMenu(null);
  };
  const scheme = COLOR_SCHEMES.find((x) => x.primary === doc.global.buttonBg && x.accent === doc.global.accent)?.key ?? "";

  const lastChange = [...chat.messages].reverse().find((m) => m.changes?.length);

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", minHeight: 0 }} aria-label="AI Design Agent">
      <div style={{ display: "flex", justifyContent: "flex-end", gap: 2, padding: "4px 8px", position: "relative" }}>
        <button type="button" style={plainBtn} aria-label="Chat history" title="Chat history" aria-pressed={view === "history"} onClick={() => setView(view === "history" ? "chat" : "history")}><EditorIcon name="history" /></button>
        <button type="button" style={plainBtn} aria-label="New chat" title="New chat" disabled={busy} onClick={() => { setChat(newChat()); setView("chat"); }}><EditorIcon name="compose" /></button>
        <button type="button" style={plainBtn} aria-label="More" title="More" aria-expanded={menu === "more"} onClick={() => setMenu(menu === "more" ? null : "more")}><EditorIcon name="more" /></button>
        {menu === "more" && (
          <div style={{ ...popMenu, right: 8, top: "100%" }}>
            <button type="button" style={menuItem} onClick={() => { setView("templates"); setMenu(null); }}>Browse prompt templates</button>
            <button type="button" style={menuItem} disabled={busy || !chats.length} onClick={clearHistory}>Clear chat history</button>
          </div>
        )}
      </div>

      <div style={{ flex: 1, overflowY: "auto", padding: "0 10px", minHeight: 0 }}>
        {view === "templates" ? (
          <div>
            <button type="button" style={linkBtn} onClick={() => setView("chat")}>← Back to chat</button>
            {PROMPT_TEMPLATES.map((t, i) => (
              <div key={t.name}>
                {PROMPT_TEMPLATES[i - 1]?.group !== t.group && <div style={groupLabel}>{t.group}</div>}
                <button type="button" style={card} onClick={() => { setText(t.prompt); setView("chat"); }}>
                  <strong style={{ display: "block", fontSize: "0.74rem" }}>{t.name}</strong>
                  <span style={{ fontSize: "0.68rem", color: "var(--text-muted)" }}>{t.prompt}</span>
                </button>
              </div>
            ))}
          </div>
        ) : view === "history" ? (
          chats.length ? chats.map((c) => (
            <button key={c.id} type="button" style={card} disabled={busy} onClick={() => { setChat(c); setView("chat"); }}>
              <span style={{ fontSize: "0.74rem" }}>{c.title}</span>
            </button>
          )) : <p style={{ fontSize: "0.74rem", color: "var(--text-muted)" }}>No earlier chats.</p>
        ) : chat.messages.length === 0 ? (
          <div style={{ textAlign: "center", padding: "36px 8px" }}>
            <div aria-hidden style={{ width: 52, height: 52, margin: "0 auto 18px", borderRadius: "50%", border: "6px solid var(--bg-elevated)", background: "radial-gradient(circle at 40% 35%, #fff, #7cc4ff 35%, #2f6fed 65%, #0b1020)" }} />
            <div style={{ fontSize: "0.9rem", fontWeight: 600, color: "var(--text-primary)" }}>I Am Cluvex, Your Assistant</div>
            <button type="button" style={{ ...linkBtn, display: "inline-flex", alignItems: "center", gap: 7, color: "var(--text-muted)", fontWeight: 500, marginTop: 16, fontSize: "0.78rem" }} onClick={() => setView("templates")}>
              <EditorIcon name="book" /> Browse prompt templates
            </button>
          </div>
        ) : (
          <div role="log" aria-live="polite" style={{ display: "flex", flexDirection: "column", gap: 8, paddingBottom: 8 }}>
            {chat.messages.map((m, i) => (
              <div key={i} style={{ alignSelf: m.role === "user" ? "flex-end" : "stretch", maxWidth: "95%", padding: "8px 10px", borderRadius: 10, fontSize: "0.76rem", lineHeight: 1.5, whiteSpace: "pre-wrap", background: m.role === "user" ? "var(--accent-glow)" : "var(--bg-elevated)", border: `1px solid ${m.error ? "var(--red-400)" : "var(--border)"}`, color: "var(--text-primary)" }}>
                {m.text}
                {m.changes?.length ? (
                  <ul style={{ margin: "6px 0 0", paddingLeft: 16, color: "var(--text-muted)", fontSize: "0.7rem" }}>
                    {m.changes.map((c, n) => <li key={n}>{c}</li>)}
                  </ul>
                ) : null}
                {m === lastChange && i === chat.messages.length - 1 ? <button type="button" style={linkBtn} onClick={onUndo}>Undo these changes</button> : null}
              </div>
            ))}
            {busy && <div style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>Working on your page…</div>}
            <div ref={endRef} />
          </div>
        )}
      </div>

      <div style={{ padding: 8 }}>
        <div style={{ border: "1px solid var(--border-accent)", borderRadius: 14, padding: 8, background: "var(--bg-elevated)" }}>
          {selected && (
            <div style={{ display: "inline-flex", alignItems: "center", gap: 6, maxWidth: "100%", fontSize: "0.68rem", padding: "2px 8px", borderRadius: 999, background: "var(--accent-glow)", color: "var(--accent-light)", marginBottom: 6 }}>
              <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>Editing: {selected.name}</span>
              <button type="button" aria-label="Clear selection" style={{ ...linkBtn, marginTop: 0 }} onClick={onClearSelection}>✕</button>
            </div>
          )}
          <div style={{ display: "flex", alignItems: "flex-start", gap: 4 }}>
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(); } }}
              placeholder="Message Assistant…"
              aria-label="Message the design assistant"
              rows={2}
              maxLength={2000}
              style={{ flex: 1, resize: "none", border: "none", outline: "none", background: "transparent", color: "var(--text-primary)", fontSize: "0.82rem", minWidth: 0 }}
            />
            <button type="button" style={plainBtn} aria-label="Attach a text file" title="Attach a text file" onClick={() => fileRef.current?.click()}><EditorIcon name="plus" /></button>
            <input ref={fileRef} type="file" accept=".txt,.md,.csv,.json,text/*" hidden onChange={(e) => { void attach(e.target.files?.[0]); e.target.value = ""; }} />
          </div>
          {file && (
            <div style={{ fontSize: "0.68rem", color: "var(--text-muted)", marginBottom: 6 }}>
              Attached: {file.name} <button type="button" aria-label="Remove attachment" style={{ ...linkBtn, marginTop: 0 }} onClick={() => setFile(null)}>✕</button>
            </div>
          )}
          <div style={{ display: "flex", alignItems: "center", gap: 2, position: "relative" }}>
            <select aria-label="Brand colors" title="Brand colors" value={scheme} onChange={(e) => { const x = COLOR_SCHEMES.find((c) => c.key === e.target.value); if (x) onTheme(schemePatch(x)); }} style={{ ...pick, maxWidth: 72 }}>
              <option value="">Brand</option>
              {COLOR_SCHEMES.map((x) => <option key={x.key} value={x.key}>{x.name}</option>)}
            </select>
            <select aria-label="Mode" title="Agent changes the page; Ask only answers" value={mode} onChange={(e) => setMode(e.target.value === "ask" ? "ask" : "agent")} style={pick}>
              <option value="agent">Agent</option>
              <option value="ask">Ask</option>
            </select>
            <select aria-label="Effort" title="How much care the assistant takes" value={effort} onChange={(e) => setEffort(e.target.value as "low" | "medium" | "high")} style={pick}>
              <option value="low">Low</option>
              <option value="medium">Medium</option>
              <option value="high">High</option>
            </select>
            <button type="button" style={plainBtn} aria-label={`Reply language: ${language.label}`} title={`Reply language: ${language.label}`} aria-expanded={menu === "language"} onClick={() => setMenu(menu === "language" ? null : "language")}><EditorIcon name="translate" /></button>
            {menu === "language" && (
              <div style={{ ...popMenu, right: 40, bottom: "calc(100% + 4px)" }}>
                {LANGUAGES.map((l) => <button key={l.key} type="button" style={{ ...menuItem, fontWeight: l.key === language.key ? 800 : 500 }} onClick={() => { setLanguage(l); setMenu(null); }}>{l.label}</button>)}
              </div>
            )}
            {voice.canListen && <button type="button" style={{ ...plainBtn, color: voice.listening ? "var(--accent-light)" : plainBtn.color }} aria-label={voice.listening ? "Stop listening" : "Speak"} title={voice.listening ? "Stop listening" : "Speak"} aria-pressed={voice.listening} onClick={mic}><EditorIcon name="mic" /></button>}
            <button type="button" onClick={() => void send()} disabled={busy || !text.trim()} aria-label="Send" style={{ marginLeft: "auto", display: "inline-flex", alignItems: "center", justifyContent: "center", width: 30, height: 30, flexShrink: 0, borderRadius: "50%", border: "none", background: "var(--accent)", color: "var(--white)", cursor: busy || !text.trim() ? "default" : "pointer", opacity: busy || !text.trim() ? 0.5 : 1 }}><EditorIcon name="up" /></button>
          </div>
        </div>
        <div style={{ fontSize: "0.6rem", color: "var(--text-muted)", textAlign: "center", marginTop: 6 }}>{voiceError || "The assistant can make mistakes. Check your page before publishing."}</div>
      </div>
    </div>
  );
}

const plainBtn: CSSProperties = { display: "inline-flex", alignItems: "center", justifyContent: "center", border: "none", borderRadius: 7, background: "transparent", color: "var(--text-secondary)", padding: 5, cursor: "pointer" };
const pick: CSSProperties = { border: "none", borderRadius: 7, background: "var(--bg-elevated)", color: "var(--text-secondary)", fontSize: "0.72rem", padding: "4px 2px", cursor: "pointer" };
const popMenu: CSSProperties = { position: "absolute", zIndex: 20, minWidth: 180, padding: 4, borderRadius: 10, border: "1px solid var(--border)", background: "var(--bg-panel)", boxShadow: "0 16px 40px rgba(0,0,0,0.4)", display: "flex", flexDirection: "column" };
const menuItem: CSSProperties = { border: "none", borderRadius: 7, background: "transparent", color: "var(--text-primary)", textAlign: "left", fontSize: "0.76rem", padding: "7px 10px", cursor: "pointer" };
const linkBtn: CSSProperties = { border: "none", background: "none", color: "var(--accent-light)", fontSize: "0.72rem", fontWeight: 700, cursor: "pointer", padding: 0, marginTop: 6 };
const card: CSSProperties = { display: "block", width: "100%", textAlign: "left", padding: "8px 10px", marginBottom: 6, borderRadius: 10, border: "1px solid var(--border)", background: "var(--bg-elevated)", color: "var(--text-primary)", cursor: "pointer" };
const groupLabel: CSSProperties = { fontSize: "0.62rem", fontWeight: 800, color: "var(--text-muted)", textTransform: "uppercase", margin: "10px 0 6px" };
