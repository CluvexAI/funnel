"use client";

// Shared UI bits for the CRM: toasts, modal shell, small formatters.

import { useEffect, useState, type ReactNode } from "react";

// ─── Toasts ──────────────────────────────────────────────────────────────────

export interface ToastItem {
  id: number;
  message: string;
  kind: "info" | "success" | "error" | "warn";
}

let toasts: ToastItem[] = [];
let listeners: ((t: ToastItem[]) => void)[] = [];
let toastSeq = 0;

export function toast(message: string, kind: ToastItem["kind"] = "info"): void {
  const item: ToastItem = { id: ++toastSeq, message, kind };
  toasts = [...toasts, item];
  listeners.forEach((l) => l(toasts));
  setTimeout(() => {
    toasts = toasts.filter((t) => t.id !== item.id);
    listeners.forEach((l) => l(toasts));
  }, 3600);
}

export function ToastHost(): ReactNode {
  const [items, setItems] = useState<ToastItem[]>([]);
  useEffect(() => {
    listeners.push(setItems);
    return () => {
      listeners = listeners.filter((l) => l !== setItems);
    };
  }, []);
  if (items.length === 0) return null;
  const colors: Record<ToastItem["kind"], string> = {
    info: "var(--indigo-500)",
    success: "var(--emerald-500)",
    error: "var(--rose-500)",
    warn: "var(--amber-500)",
  };
  return (
    <div
      aria-live="polite"
      style={{
        position: "fixed",
        bottom: "1.25rem",
        right: "1.25rem",
        zIndex: 12000,
        display: "flex",
        flexDirection: "column",
        gap: "0.5rem",
        maxWidth: "360px",
      }}
    >
      {items.map((t) => (
        <div
          key={t.id}
          className="animate-fade-up"
          style={{
            background: "var(--bg-elevated)",
            border: `1px solid ${colors[t.kind]}`,
            borderLeft: `4px solid ${colors[t.kind]}`,
            borderRadius: "var(--radius-md)",
            padding: "0.65rem 0.9rem",
            fontSize: "0.8rem",
            color: "var(--text-primary)",
            boxShadow: "0 10px 30px color-mix(in srgb, var(--black) 50%, transparent)",
          }}
        >
          {t.message}
        </div>
      ))}
    </div>
  );
}

// ─── Modal ───────────────────────────────────────────────────────────────────

export function Modal({
  title,
  subtitle,
  onClose,
  width = 560,
  children,
  footer,
  id,
  maximizable = false,
  maximized = false,
  onToggleMaximize,
  maxHeight = "90vh",
  avoidSidebar = false,
  persistent = false,
}: {
  title: string;
  subtitle?: string;
  onClose: () => void;
  width?: number;
  children: ReactNode;
  footer?: ReactNode;
  id?: string;
  /** Shows a maximize/restore control next to the close button. */
  maximizable?: boolean;
  maximized?: boolean;
  onToggleMaximize?: () => void;
  /** Height cap of the dialog when not maximized. */
  maxHeight?: string;
  /** Centre the dialog in the space beside the app sidebar instead of the whole window (the sidebar sits above dialogs). */
  avoidSidebar?: boolean;
  /** Only the Close button closes it: a click outside the dialog or the Escape key does not (for forms a person is filling in). */
  persistent?: boolean;
}) {
  const [sidebarW, setSidebarW] = useState(0);
  useEffect(() => {
    if (!avoidSidebar) return;
    const measure = () => {
      const el = document.querySelector("aside.sidebar");
      setSidebarW(el ? Math.max(0, Math.round(el.getBoundingClientRect().right)) : 0);
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [avoidSidebar]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !persistent) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, persistent]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={persistent ? undefined : onClose}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 9000,
        background: "color-mix(in srgb, var(--black) 78%, transparent)",
        backdropFilter: "blur(8px)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "1rem",
        paddingLeft: avoidSidebar && sidebarW ? `${sidebarW + 16}px` : undefined,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="animate-fade-up"
        id={id}
        style={{
          width: maximized ? "calc(100vw - 2rem)" : `min(100%, ${width}px)`,
          ...(maximized
            ? { height: "calc(100vh - 2rem)", maxHeight: "none", display: "flex", flexDirection: "column" }
            : { maxHeight, overflow: "auto" }),
          background: "var(--bg-panel)",
          border: "1px solid var(--border)",
          borderRadius: "var(--radius-lg)",
          boxShadow: "0 30px 80px color-mix(in srgb, var(--black) 60%, transparent)",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "flex-start",
            justifyContent: "space-between",
            gap: "1rem",
            padding: "1.1rem 1.25rem",
            borderBottom: "1px solid var(--border)",
            position: "sticky",
            top: 0,
            background: "var(--bg-panel)",
            zIndex: 2,
          }}
        >
          <div>
            <div style={{ fontSize: "0.95rem", fontWeight: 800, color: "var(--text-primary)" }}>{title}</div>
            {subtitle ? (
              <div style={{ fontSize: "0.72rem", color: "var(--text-muted)", marginTop: "0.15rem" }}>{subtitle}</div>
            ) : null}
          </div>
          <div style={{ display: "flex", gap: "0.5rem", flexShrink: 0 }}>
            {maximizable ? (
              <button
                type="button"
                aria-label={maximized ? "Restore" : "Maximize"}
                id={`${id ?? "modal"}-maximize`}
                onClick={() => onToggleMaximize?.()}
                style={{
                  width: "28px",
                  height: "28px",
                  borderRadius: "50%",
                  border: "1px solid var(--border)",
                  background: "var(--bg-elevated)",
                  color: "var(--text-secondary)",
                  cursor: "pointer",
                  display: "grid",
                  placeItems: "center",
                  flexShrink: 0,
                }}
              >
                <svg viewBox="0 0 20 20" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
                  {maximized ? (
                    <path d="M8 4v4H4M12 4v4h4M8 16v-4H4M12 16v-4h4" />
                  ) : (
                    <path d="M4 8V4h4M16 8V4h-4M4 12v4h4M16 12v4h-4" />
                  )}
                </svg>
              </button>
            ) : null}
            <button
              type="button"
              aria-label="Close"
              id={`${id ?? "modal"}-close`}
              onClick={onClose}
              style={{
                width: "28px",
                height: "28px",
                borderRadius: "50%",
                border: "1px solid var(--border)",
                background: "var(--bg-elevated)",
                color: "var(--text-secondary)",
                cursor: "pointer",
                display: "grid",
                placeItems: "center",
                flexShrink: 0,
              }}
            >
              ✕
            </button>
          </div>
        </div>
        <div
          style={{
            padding: "1.1rem 1.25rem",
            ...(maximized ? { flex: 1, minHeight: 0, overflow: "auto" } : {}),
          }}
        >
          {children}
        </div>
        {footer ? (
          <div
            style={{
              padding: "0.9rem 1.25rem",
              borderTop: "1px solid var(--border)",
              display: "flex",
              justifyContent: "flex-end",
              gap: "0.6rem",
              position: "sticky",
              bottom: 0,
              background: "var(--bg-panel)",
            }}
          >
            {footer}
          </div>
        ) : null}
      </div>
    </div>
  );
}

// ─── Formatters ──────────────────────────────────────────────────────────────

export function timeAgo(at: number): string {
  const diff = Date.now() - at;
  if (diff < 0) return "in " + fmtDuration(-diff);
  if (diff < 60_000) return "just now";
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m ago`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h ago`;
  if (diff < 7 * 86_400_000) return `${Math.floor(diff / 86_400_000)}d ago`;
  return new Date(at).toLocaleDateString();
}

export function fmtDuration(ms: number): string {
  const s = Math.max(1, Math.round(ms / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${s % 60}s`;
  return `${Math.floor(m / 60)}h ${m % 60}m`;
}

export function fmtMoney(n: number): string {
  return `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 0 })}`;
}

export function fmtClock(seconds: number): string {
  const m = Math.floor(seconds / 60)
    .toString()
    .padStart(2, "0");
  const s = Math.floor(seconds % 60)
    .toString()
    .padStart(2, "0");
  return `${m}:${s}`;
}

export function dateTimeLocal(at: number): string {
  const d = new Date(at - new Date().getTimezoneOffset() * 60000);
  return d.toISOString().slice(0, 16);
}

export function maskPhone(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  if (digits.length < 4) return phone;
  return `${"*".repeat(Math.max(0, digits.length - 2))}${digits.slice(-2)}`;
}

// ─── Small presentational helpers ────────────────────────────────────────────

export function StageDot({ color, size = 8 }: { color: string; size?: number }) {
  return (
    <span
      aria-hidden="true"
      style={{ width: size, height: size, borderRadius: "50%", background: color, display: "inline-block", flexShrink: 0 }}
    />
  );
}

export function StatusDot({ color, label }: { color: string; label?: string }) {
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: "0.35rem", fontSize: "0.68rem", fontWeight: 700 }}>
      <span
        aria-hidden="true"
        style={{
          width: 7,
          height: 7,
          borderRadius: "50%",
          background: color,
          boxShadow: `0 0 8px ${color}`,
          display: "inline-block",
        }}
      />
      {label}
    </span>
  );
}

export function Field({
  label,
  hint,
  children,
  htmlFor,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
  htmlFor?: string;
}) {
  return (
    <div style={{ marginBottom: "0.85rem" }}>
      <label
        htmlFor={htmlFor}
        style={{ display: "block", fontSize: "0.72rem", fontWeight: 700, color: "var(--text-label)", marginBottom: "0.3rem" }}
      >
        {label}
      </label>
      {children}
      {hint ? <div style={{ fontSize: "0.68rem", color: "var(--text-muted)", marginTop: "0.25rem" }}>{hint}</div> : null}
    </div>
  );
}

export function Row({ children, gap = "0.6rem" }: { children: ReactNode; gap?: string }) {
  return <div style={{ display: "flex", gap, flexWrap: "wrap" }}>{children}</div>;
}

export function violetBtn(color = "var(--indigo-500)"): React.CSSProperties {
  return { background: color, borderColor: color, whiteSpace: "nowrap" } as React.CSSProperties;
}

// ─── Confirm dialog (in-app modal, promise-based) ────────────────────────────

export interface ConfirmOptions {
  title?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
}

interface ConfirmState extends Required<Pick<ConfirmOptions, "title" | "confirmLabel" | "cancelLabel" | "danger">> {
  message: string;
  resolve: (ok: boolean) => void;
}

let confirmState: ConfirmState | null = null;
let confirmListeners: ((s: ConfirmState | null) => void)[] = [];

function setConfirmState(s: ConfirmState | null): void {
  confirmState = s;
  confirmListeners.forEach((l) => l(confirmState));
}

export function confirmDialog(message: string, options: ConfirmOptions = {}): Promise<boolean> {
  if (typeof window === "undefined") return Promise.resolve(false);
  return new Promise<boolean>((resolve) => {
    setConfirmState({
      message,
      title: options.title ?? "Are you sure?",
      confirmLabel: options.confirmLabel ?? "Confirm",
      cancelLabel: options.cancelLabel ?? "Cancel",
      danger: options.danger ?? false,
      resolve,
    });
  });
}

export function ConfirmHost(): ReactNode {
  const [state, setState] = useState<ConfirmState | null>(confirmState);
  useEffect(() => {
    confirmListeners.push(setState);
    return () => {
      confirmListeners = confirmListeners.filter((l) => l !== setState);
    };
  }, []);

  if (!state) return null;

  const answer = (ok: boolean) => {
    const resolve = state.resolve;
    setConfirmState(null);
    resolve(ok);
  };

  return (
    <Modal
      id="confirm-dialog"
      title={state.title}
      onClose={() => answer(false)}
      width={420}
      footer={
        <>
          <button type="button" id="confirm-cancel" className="btn-secondary" onClick={() => answer(false)}>
            {state.cancelLabel}
          </button>
          <button
            type="button"
            id="confirm-ok"
            className={state.danger ? "btn-danger" : "btn-primary"}
            onClick={() => answer(true)}
            autoFocus
          >
            {state.confirmLabel}
          </button>
        </>
      }
    >
      <p style={{ fontSize: "0.82rem", color: "var(--text-secondary)", lineHeight: 1.55, margin: 0 }}>{state.message}</p>
    </Modal>
  );
}
