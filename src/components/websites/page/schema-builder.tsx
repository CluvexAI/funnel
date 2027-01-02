"use client";

// Two pieces of the Structured data tab: a dropdown that shows the chosen option with a check, and "Build structured data", where the owner adds
// blocks of schema.org data (type + name/value properties) without writing code. Both only report changes; the page settings save them.

import { useEffect, useId, useRef, useState, type CSSProperties } from "react";
import { EditorIcon } from "@/components/builder/editor-icons";
import { BLOCK_DEFAULTS, BLOCK_MAX, BLOCK_PROP_MAX, BLOCK_TYPES, BLOCK_TYPE_LABEL, URL_PROPS, type BlockType, type SchemaBlock } from "@/components/builder/site-seo";

const plain = (v: string) => v.replace(/[<>]/g, "");
const outline: CSSProperties = { display: "inline-flex", alignItems: "center", gap: 6, padding: "6px 10px", borderRadius: 8, border: "1px solid var(--border)", background: "transparent", color: "var(--text-primary)", cursor: "pointer", font: "inherit" };
const iconBtn: CSSProperties = { ...outline, padding: 7, flexShrink: 0 };

/** A select that lists its options in a panel and marks the chosen one with a check. Arrow keys, Enter and Escape work. */
export function Dropdown<T extends string>({ value, options, onChange, label }: { value: T; options: Array<{ key: T; label: string }>; onChange: (v: T) => void; label: string }) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const box = useRef<HTMLDivElement | null>(null);
  const id = useId();
  const at = Math.max(0, options.findIndex((o) => o.key === value));
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", away);
    return () => document.removeEventListener("mousedown", away);
  }, [open]);
  const pick = (i: number) => { onChange(options[i].key); setOpen(false); };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") { setOpen(false); return; }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!open) { setActive(at); setOpen(true); return; }
      setActive((a) => (a + (e.key === "ArrowDown" ? 1 : options.length - 1)) % options.length);
    } else if ((e.key === "Enter" || e.key === " ") && open) { e.preventDefault(); pick(active); }
  };
  return (
    <div ref={box} style={{ position: "relative" }}>
      <button type="button" role="combobox" aria-label={label} aria-haspopup="listbox" aria-expanded={open} aria-controls={id} onKeyDown={onKey}
        onClick={() => { setActive(at); setOpen((v) => !v); }}
        className="input" style={{ width: "100%", boxSizing: "border-box", display: "flex", alignItems: "center", justifyContent: "space-between", textAlign: "left", cursor: "pointer" }}>
        <span>{options[at]?.label}</span>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M6 9l6 6 6-6" /></svg>
      </button>
      {open ? (
        <ul id={id} role="listbox" aria-label={label} style={{ position: "absolute", zIndex: 30, left: 0, right: 0, top: "calc(100% + 4px)", margin: 0, padding: 4, listStyle: "none", maxHeight: 280, overflow: "auto", background: "var(--bg-elevated)", border: "1px solid var(--border)", borderRadius: 10, boxShadow: "0 10px 28px rgba(0,0,0,0.28)" }}>
          {options.map((o, i) => {
            const on = o.key === value;
            return (
              <li key={o.key || "standard"} role="option" aria-selected={on} onMouseEnter={() => setActive(i)} onMouseDown={(e) => { e.preventDefault(); pick(i); }}
                style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 10px", borderRadius: 6, cursor: "pointer", color: on ? "var(--accent)" : "var(--text-primary)", background: i === active ? "color-mix(in srgb, var(--accent) 12%, transparent)" : "transparent" }}>
                <span aria-hidden style={{ width: 16, display: "inline-grid", placeItems: "center" }}>{on ? <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12l5 5 9-10" /></svg> : null}</span>
                {o.label}
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}

const BLOCK_OPTIONS = BLOCK_TYPES.map((t) => ({ key: t, label: BLOCK_TYPE_LABEL[t] }));
const fresh = (type: BlockType): SchemaBlock => ({ type, props: BLOCK_DEFAULTS[type].map((name) => ({ name, value: "" })) });

/** "Build structured data": blocks of schema.org data. Properties with an empty value are left out of the page. */
export function SchemaBuilder({ blocks, onChange }: { blocks: SchemaBlock[]; onChange: (next: SchemaBlock[]) => void }) {
  const setBlock = (i: number, b: SchemaBlock) => onChange(blocks.map((x, n) => (n === i ? b : x)));
  const changeType = (i: number, type: BlockType) => {
    const b = blocks[i];
    // Switching the type swaps in that type's usual properties, unless the owner already typed something.
    setBlock(i, b.props.some((p) => p.value.trim()) ? { ...b, type } : fresh(type));
  };
  const setProp = (i: number, j: number, patch: Partial<{ name: string; value: string }>) => setBlock(i, { ...blocks[i], props: blocks[i].props.map((p, n) => (n === j ? { ...p, ...patch } : p)) });
  return (
    <div style={{ display: "grid", gap: 14 }}>
      {blocks.length === 0 && <div style={{ color: "var(--text-muted)", fontSize: "0.78rem" }}>No data blocks yet. Add one for your business, a product or an event.</div>}
      {blocks.map((b, i) => (
        <div key={i} role="group" aria-label={`Data block ${i + 1}: ${BLOCK_TYPE_LABEL[b.type]}`} style={{ display: "grid", gap: 8, padding: 12, border: "1px solid var(--border)", borderRadius: 10 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span aria-hidden style={{ fontFamily: "monospace", color: "var(--text-muted)" }}>{"{ }"}</span>
            <div style={{ flex: 1, minWidth: 0 }}><Dropdown value={b.type} options={BLOCK_OPTIONS} label={`Data block ${i + 1} type`} onChange={(t) => changeType(i, t)} /></div>
            <button type="button" aria-label={`Delete data block ${i + 1}`} title="Delete this block" onClick={() => onChange(blocks.filter((_, n) => n !== i))} style={iconBtn}><EditorIcon name="trash" size={14} /></button>
          </div>
          {b.props.map((p, j) => (
            <div key={j} style={{ display: "flex", gap: 8, alignItems: "center" }}>
              <input className="input" aria-label={`Block ${i + 1} property ${j + 1} name`} value={p.name} maxLength={40} onChange={(e) => setProp(i, j, { name: e.target.value.replace(/[^A-Za-z0-9]/g, "") })} style={{ width: "34%", fontFamily: "monospace", fontSize: "0.76rem" }} />
              <input className="input" aria-label={`Block ${i + 1} property ${j + 1} value`} placeholder={URL_PROPS.has(p.name) ? "https://…" : "Value"} value={p.value} maxLength={500} onChange={(e) => setProp(i, j, { value: plain(e.target.value) })} style={{ flex: 1, minWidth: 0 }} />
              <button type="button" aria-label={`Delete property ${p.name || j + 1}`} onClick={() => setBlock(i, { ...b, props: b.props.filter((_, n) => n !== j) })} style={iconBtn}><EditorIcon name="trash" size={14} /></button>
            </div>
          ))}
          <button type="button" disabled={b.props.length >= BLOCK_PROP_MAX} onClick={() => setBlock(i, { ...b, props: [...b.props, { name: "", value: "" }] })} style={{ ...outline, justifySelf: "start", border: 0 }}><EditorIcon name="plus" size={14} /> Add property</button>
        </div>
      ))}
      <button type="button" disabled={blocks.length >= BLOCK_MAX} onClick={() => onChange([...blocks, fresh("LocalBusiness")])} style={{ ...outline, justifySelf: "start" }}><EditorIcon name="plus" size={14} /> Add a data block</button>
    </div>
  );
}
