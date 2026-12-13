"use client";

// In-app dialogs that replace the browser's own confirm / prompt / alert boxes.
//   const ok = await confirmDialog("Delete this?");        // true / false
//   const text = await promptDialog("Name?", "Untitled");   // string, or null when cancelled
//   await alertDialog("Saved.");
// <DialogHost /> is mounted once in the root layout. Where it is not mounted (unit tests, server render) the browser's own box is used, so callers never hang.

import { useEffect, useRef, useState, useSyncExternalStore } from "react";

type Kind = "confirm" | "prompt" | "alert";
interface Request {
  id: number;
  kind: Kind;
  message: string;
  title: string;
  confirmLabel: string;
  cancelLabel: string;
  danger: boolean;
  defaultValue: string;
  resolve: (value: boolean | string | null) => void;
}
export interface DialogOptions { title?: string; confirmLabel?: string; cancelLabel?: string; danger?: boolean }

let queue: Request[] = [];
let hostCount = 0;
let nextId = 1;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
const snapshot = () => queue;
const NONE: Request[] = [];
const serverSnapshot = (): Request[] => NONE;

function ask(kind: Kind, message: string, opts: DialogOptions & { defaultValue?: string } = {}): Promise<boolean | string | null> {
  return new Promise((resolve) => {
    queue = [...queue, {
      id: nextId++, kind, message,
      title: opts.title ?? (kind === "confirm" ? "Please confirm" : kind === "prompt" ? "Enter a value" : "Notice"),
      confirmLabel: opts.confirmLabel ?? (kind === "alert" ? "OK" : kind === "prompt" ? "OK" : "Confirm"),
      cancelLabel: opts.cancelLabel ?? "Cancel",
      danger: opts.danger ?? (kind === "confirm" && /^(delete|remove|erase|discard|throw away|reject|release|disconnect|archive|reset|purge)\b/i.test(message.replace(/^[^A-Za-z]+/, ""))),
      defaultValue: opts.defaultValue ?? "",
      resolve,
    }];
    emit();
  });
}

export function confirmDialog(message: string, opts?: DialogOptions): Promise<boolean> {
  if (typeof window === "undefined" || hostCount === 0) return Promise.resolve(typeof window === "undefined" ? false : window.confirm(message));
  return ask("confirm", message, opts) as Promise<boolean>;
}

export function promptDialog(message: string, defaultValue = "", opts?: DialogOptions): Promise<string | null> {
  if (typeof window === "undefined" || hostCount === 0) return Promise.resolve(typeof window === "undefined" ? null : window.prompt(message, defaultValue));
  return ask("prompt", message, { ...opts, defaultValue }) as Promise<string | null>;
}

export function alertDialog(message: string, opts?: DialogOptions): Promise<void> {
  if (typeof window === "undefined" || hostCount === 0) { if (typeof window !== "undefined") window.alert(message); return Promise.resolve(); }
  return ask("alert", message, opts).then(() => undefined);
}

/** Renders the dialog that is waiting, one at a time. Mount once, in the root layout. */
export function DialogHost() {
  const pending = useSyncExternalStore(subscribe, snapshot, serverSnapshot);
  useEffect(() => { hostCount += 1; return () => { hostCount -= 1; }; }, []);
  const current = pending[0];
  return current ? <DialogView key={current.id} req={current} /> : null;
}

function DialogView({ req }: { req: Request }) {
  const [value, setValue] = useState(req.defaultValue);
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const okBtn = useRef<HTMLButtonElement>(null);
  const cancelBtn = useRef<HTMLButtonElement>(null);

  const close = (result: boolean | string | null) => {
    queue = queue.filter((q) => q.id !== req.id);
    emit();
    req.resolve(result);
  };
  const accept = () => close(req.kind === "prompt" ? value : true);
  const dismiss = () => close(req.kind === "prompt" ? null : req.kind === "alert" ? true : false);

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    // A risky confirmation starts on Cancel, so a stray Enter never deletes anything.
    (req.kind === "prompt" ? input.current : req.danger ? cancelBtn.current : okBtn.current)?.focus();
    input.current?.select();
    return () => previous?.focus?.();
  }, [req.kind, req.danger]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); dismiss(); return; }
    if (e.key === "Tab") {
      const items = Array.from(box.current?.querySelectorAll<HTMLElement>("button, input") ?? []);
      if (!items.length) return;
      const first = items[0], last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  };

  return (
    <div
      onMouseDown={(e) => { if (e.target === e.currentTarget && req.kind !== "alert") dismiss(); }}
      onKeyDown={onKeyDown}
      style={{ position: "fixed", inset: 0, zIndex: 10000, background: "color-mix(in srgb, var(--bg-base) 70%, transparent)", backdropFilter: "blur(2px)", display: "flex", alignItems: "center", justifyContent: "center", padding: "1rem" }}
    >
      <div
        ref={box}
        role={req.kind === "alert" ? "alertdialog" : "dialog"}
        aria-modal="true"
        aria-labelledby={`dlg-title-${req.id}`}
        aria-describedby={`dlg-msg-${req.id}`}
        style={{ width: "min(440px, 100%)", background: "var(--bg-panel)", color: "var(--text-primary)", border: "1px solid var(--border)", borderRadius: 14, boxShadow: "0 20px 60px color-mix(in srgb, var(--bg-base) 60%, transparent)", padding: "1.25rem 1.4rem" }}
      >
        <h2 id={`dlg-title-${req.id}`} style={{ margin: 0, fontSize: "1rem", fontWeight: 700 }}>{req.title}</h2>
        <p id={`dlg-msg-${req.id}`} style={{ margin: "0.6rem 0 0", fontSize: "0.86rem", lineHeight: 1.55, color: "var(--text-secondary)", whiteSpace: "pre-line", overflowWrap: "anywhere" }}>{req.message}</p>
        {req.kind === "prompt" ? (
          <input
            ref={input}
            className="input"
            aria-label={req.message}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); accept(); } }}
            style={{ width: "100%", marginTop: "0.8rem" }}
          />
        ) : null}
        <div style={{ display: "flex", justifyContent: "flex-end", gap: "0.5rem", marginTop: "1.1rem" }}>
          {req.kind !== "alert" ? <button ref={cancelBtn} type="button" className="btn-secondary" onClick={dismiss}>{req.cancelLabel}</button> : null}
          <button ref={okBtn} type="button" className="btn-primary" onClick={accept} style={req.danger ? { background: "var(--red-400)", borderColor: "var(--red-400)", color: "var(--bg-base)" } : undefined}>{req.confirmLabel}</button>
        </div>
      </div>
    </div>
  );
}
