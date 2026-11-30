"use client";

/**
 * Popup drawer for the builder — two views:
 *  · the popup list (priority order = z-index order) with Create New Popup
 *  · Popup Settings (General / Styles) for the popup being edited
 */
import { useState, type CSSProperties } from "react";
import type { PopupDoc, PopupTrigger, PopupWidth } from "./model";
import { POPUP_TRIGGERS, POPUP_WIDTHS, popupTriggerHint, popupTriggerLabel } from "./popups";

const labelStyle: CSSProperties = { fontSize: "0.72rem", fontWeight: 700, color: "var(--text-secondary)", marginBottom: 5, display: "block" };

const inputStyle: CSSProperties = {
  width: "100%",
  padding: "8px 10px",
  borderRadius: 8,
  border: "1px solid var(--border)",
  background: "var(--bg-elevated)",
  color: "var(--text-primary)",
  fontSize: "0.78rem",
  boxSizing: "border-box",
};

function Toggle({ checked, onChange, label }: { checked: boolean; onChange(next: boolean): void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      style={{
        width: 40,
        height: 22,
        borderRadius: 999,
        border: `1px solid ${checked ? "var(--border-accent)" : "var(--border)"}`,
        background: checked ? "var(--accent)" : "var(--bg-elevated)",
        cursor: "pointer",
        position: "relative",
        flexShrink: 0,
        transition: "background 140ms ease",
      }}
    >
      <span
        style={{
          position: "absolute",
          top: 2,
          left: checked ? 20 : 2,
          width: 16,
          height: 16,
          borderRadius: "50%",
          background: "#fff",
          transition: "left 140ms ease",
        }}
      />
    </button>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, padding: "10px 0", borderBottom: "1px solid var(--border)" }}>
      <span style={{ fontSize: "0.78rem", color: "var(--text-primary)" }}>{label}</span>
      {children}
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div style={{ marginBottom: 12 }}>
      <label style={labelStyle}>{label}</label>
      {children}
    </div>
  );
}

// ─── Popup list (priority order) ─────────────────────────────────────────────

export function PopupListPanel({
  popups,
  onCreate,
  onEdit,
  onMove,
  onDuplicate,
  onDelete,
}: {
  popups: PopupDoc[];
  onCreate(): void;
  onEdit(popupId: string): void;
  onMove(popupId: string, delta: number): void;
  onDuplicate(popupId: string): void;
  onDelete(popupId: string): void;
}) {
  return (
    <div style={{ padding: 14, display: "flex", flexDirection: "column", gap: 10 }}>
      {popups.map((popup, index) => (
        <div
          key={popup.id}
          style={{ display: "flex", alignItems: "center", gap: 8, padding: "10px 12px", borderRadius: 10, border: "1px solid var(--border)", background: "var(--bg-elevated)" }}
        >
          <span aria-hidden="true" title="Drag to reorder — or use ▲ ▼" style={{ color: "var(--text-muted)", fontSize: "0.85rem", cursor: "grab" }}>
            ≡
          </span>
          <span
            aria-hidden="true"
            style={{
              width: 30,
              height: 30,
              borderRadius: 8,
              background: "linear-gradient(135deg, var(--accent), color-mix(in srgb, var(--accent) 55%, #2a1230))",
              color: "#fff",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: "0.85rem",
              flexShrink: 0,
            }}
          >
            ⎋
          </span>
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ fontSize: "0.8rem", fontWeight: 800, color: "var(--text-primary)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {popup.name}
            </div>
            <div style={{ fontSize: "0.68rem", color: popup.disabled ? "#F87171" : "var(--text-muted)" }}>
              {popup.disabled ? "Disabled" : popupTriggerLabel(popup.trigger)}
            </div>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 1 }}>
            <button type="button" aria-label={`Move ${popup.name} up`} title="Higher priority" disabled={index === 0} onClick={() => onMove(popup.id, -1)} style={{ fontSize: "0.6rem", border: "none", background: "none", cursor: index === 0 ? "default" : "pointer", color: "var(--text-muted)", padding: 0 }}>
              ▲
            </button>
            <button type="button" aria-label={`Move ${popup.name} down`} title="Lower priority" disabled={index === popups.length - 1} onClick={() => onMove(popup.id, 1)} style={{ fontSize: "0.6rem", border: "none", background: "none", cursor: index === popups.length - 1 ? "default" : "pointer", color: "var(--text-muted)", padding: 0 }}>
              ▼
            </button>
          </div>
          <button type="button" title="Duplicate popup" aria-label={`Duplicate ${popup.name}`} onClick={() => onDuplicate(popup.id)} style={{ border: "none", background: "none", cursor: "pointer", color: "var(--text-muted)", fontSize: "0.75rem", padding: 0 }}>
            ⧉
          </button>
          <button type="button" title="Delete popup" aria-label={`Delete ${popup.name}`} onClick={() => onDelete(popup.id)} style={{ border: "none", background: "none", cursor: "pointer", color: "#F87171", fontSize: "0.75rem", padding: 0 }}>
            🗑
          </button>
          <button
            type="button"
            title="Edit popup"
            aria-label={`Edit ${popup.name}`}
            onClick={() => onEdit(popup.id)}
            style={{ border: "none", background: "none", cursor: "pointer", color: "var(--accent-light)", fontSize: "0.85rem", padding: 0 }}
          >
            ✎
          </button>
        </div>
      ))}

      <button
        type="button"
        onClick={onCreate}
        style={{ width: "100%", padding: "11px", borderRadius: 8, border: "none", background: "var(--accent)", color: "#fff", fontWeight: 800, fontSize: "0.82rem", cursor: "pointer" }}
      >
        + Create New Popup
      </button>

      <div style={{ display: "flex", gap: 8, alignItems: "flex-start", color: "var(--text-muted)", fontSize: "0.7rem", lineHeight: 1.55 }}>
        <span aria-hidden="true" style={{ fontSize: "0.85rem" }}>
          ⓘ
        </span>
        <span>
          This order defines the priority order for the popups. Will decide hierarchy via z-index of popups in case the position of pop-up is same
        </span>
      </div>
    </div>
  );
}

// ─── Popup Settings (General / Styles) ───────────────────────────────────────

export function PopupSettingsPanel({
  popup,
  tab,
  onTab,
  onPatch,
}: {
  popup: PopupDoc;
  tab: "general" | "styles";
  onTab(tab: "general" | "styles"): void;
  onPatch(patch: Partial<PopupDoc>): void;
}) {
  const [bgOpen, setBgOpen] = useState(false);

  return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1, minHeight: 0 }}>
      <div style={{ display: "flex", borderBottom: "1px solid var(--border)" }}>
        {(["general", "styles"] as const).map((t) => (
          <button
            key={t}
            type="button"
            aria-pressed={tab === t}
            onClick={() => onTab(t)}
            style={{
              flex: 1,
              padding: "10px 4px",
              fontSize: "0.76rem",
              fontWeight: 800,
              background: "transparent",
              color: tab === t ? "var(--accent-light)" : "var(--text-muted)",
              border: "none",
              borderBottom: tab === t ? "2px solid var(--accent)" : "2px solid transparent",
              cursor: "pointer",
              textTransform: "capitalize",
            }}
          >
            {t}
          </button>
        ))}
      </div>

      <div style={{ flex: 1, overflowY: "auto", padding: 14 }}>
        {tab === "general" ? (
          <>
            <Field label="Element name">
              <input
                value={popup.name}
                onChange={(e) => onPatch({ name: e.target.value })}
                style={inputStyle}
                aria-label="Element name"
              />
            </Field>

            <Row label="Disable Popup">
              <Toggle label="Disable Popup" checked={popup.disabled} onChange={(disabled) => onPatch({ disabled })} />
            </Row>
            <Row label="Close popup on clicking outside">
              <Toggle
                label="Close popup on clicking outside"
                checked={popup.closeOnOutside}
                onChange={(closeOnOutside) => onPatch({ closeOnOutside })}
              />
            </Row>

            <Field label="Width">
              <select
                value={popup.width}
                onChange={(e) => onPatch({ width: e.target.value as PopupWidth })}
                style={inputStyle}
                aria-label="Width"
              >
                {POPUP_WIDTHS.map((w) => (
                  <option key={w.key} value={w.key}>
                    {w.label}
                  </option>
                ))}
              </select>
            </Field>

            <Field label="Show popup on">
              <select
                value={popup.trigger}
                onChange={(e) => onPatch({ trigger: e.target.value as PopupTrigger })}
                style={inputStyle}
                aria-label="Show popup on"
              >
                {POPUP_TRIGGERS.map((t) => (
                  <option key={t.key} value={t.key}>
                    {t.label}
                  </option>
                ))}
              </select>
              <div style={{ fontSize: "0.66rem", color: "var(--text-muted)", marginTop: 5, lineHeight: 1.5 }}>
                {popupTriggerHint(popup.trigger)}
              </div>
            </Field>

            {popup.trigger === "delay" && (
              <Field label="Delay (seconds)">
                <input
                  type="number"
                  min={0}
                  value={popup.delaySeconds}
                  onChange={(e) => onPatch({ delaySeconds: Math.max(0, Number(e.target.value) || 0) })}
                  style={inputStyle}
                  aria-label="Delay (seconds)"
                />
              </Field>
            )}
            {popup.trigger === "scroll" && (
              <Field label="Scroll depth (%)">
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={popup.scrollPercent}
                  onChange={(e) => onPatch({ scrollPercent: Math.min(100, Math.max(1, Number(e.target.value) || 1)) })}
                  style={inputStyle}
                  aria-label="Scroll depth (%)"
                />
              </Field>
            )}

            {/* Background (collapsible) — the backdrop behind the popup box. */}
            <button
              type="button"
              onClick={() => setBgOpen((open) => !open)}
              aria-expanded={bgOpen}
              style={{ display: "flex", alignItems: "center", gap: 6, width: "100%", padding: "10px 0", border: "none", borderTop: "1px solid var(--border)", background: "none", color: "var(--text-primary)", fontSize: "0.82rem", fontWeight: 800, cursor: "pointer" }}
            >
              <span aria-hidden="true" style={{ fontSize: "0.7rem" }}>
                {bgOpen ? "⌄" : "›"}
              </span>
              Background
            </button>
            {bgOpen && (
              <div style={{ paddingBottom: 8 }}>
                <Field label="Overlay color">
                  <input
                    type="color"
                    value={popup.overlayColor}
                    onChange={(e) => onPatch({ overlayColor: e.target.value })}
                    style={{ ...inputStyle, padding: 3, height: 36 }}
                    aria-label="Overlay color"
                  />
                </Field>
                <Field label={`Overlay opacity — ${Math.round(popup.overlayOpacity * 100)}%`}>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={Math.round(popup.overlayOpacity * 100)}
                    onChange={(e) => onPatch({ overlayOpacity: Number(e.target.value) / 100 })}
                    style={{ width: "100%" }}
                    aria-label="Overlay opacity"
                  />
                </Field>
              </div>
            )}
          </>
        ) : (
          <>
            <Field label="Background">
              <input
                type="color"
                value={popup.background}
                onChange={(e) => onPatch({ background: e.target.value })}
                style={{ ...inputStyle, padding: 3, height: 36 }}
                aria-label="Popup background"
              />
            </Field>
            <Field label="Padding (px)">
              <input
                type="number"
                min={0}
                max={120}
                value={popup.padding}
                onChange={(e) => onPatch({ padding: Math.min(120, Math.max(0, Number(e.target.value) || 0)) })}
                style={inputStyle}
                aria-label="Padding (px)"
              />
            </Field>
            <Field label="Border radius (px)">
              <input
                type="number"
                min={0}
                max={64}
                value={popup.borderRadius}
                onChange={(e) => onPatch({ borderRadius: Math.min(64, Math.max(0, Number(e.target.value) || 0)) })}
                style={inputStyle}
                aria-label="Border radius (px)"
              />
            </Field>
            <Row label="Shadow">
              <Toggle label="Shadow" checked={popup.shadow} onChange={(shadow) => onPatch({ shadow })} />
            </Row>
          </>
        )}
      </div>
    </div>
  );
}
