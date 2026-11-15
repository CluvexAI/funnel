"use client";

/**
 * Inspector (plan §5.4): Content (widget schema fields), Style (background,
 * typography, spacing, border, shadow — per device with inheritance) and
 * Advanced (visibility per device, position, stacking).
 */
import { useRef, useState } from "react";
import { DEVICES, effectiveStyle, isOverridden, propsOf, type AnyNode, type DeviceKey, type NodeStyle, type PageDoc, type Props } from "./model";
import { widgetOf, type PropField } from "./registry";
import { ProductPicker } from "@/components/digital-products/product-picker";
import { IMAGE_ACCEPT, isSelfHostedUrl, uploadMedia, VIDEO_ACCEPT } from "./media";
import {
  elementPositionOf,
  elementPositionPatch,
  DEVICE_LABEL,
  stepSizeValue,
  type ElementPosition,
} from "./styles";

// ─── Small controls ───────────────────────────────────────────────────────────

const labelStyle: React.CSSProperties = { fontSize: "0.7rem", fontWeight: 700, color: "var(--text-label)", marginBottom: 4, display: "block" };
const inputStyle: React.CSSProperties = {
  width: "100%",
  padding: "6px 8px",
  fontSize: "0.78rem",
  borderRadius: 8,
  border: "1px solid var(--border)",
  background: "var(--bg-elevated)",
  color: "var(--text-primary)",
  boxSizing: "border-box",
};

function Row({ label, children, overridden, onReset }: { label: string; children: React.ReactNode; overridden?: boolean; onReset?: () => void }) {
  return (
    <div style={{ marginBottom: 10 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <span style={labelStyle}>{label}</span>
        {overridden && (
          <button
            type="button"
            onClick={onReset}
            title="Reset this device's override"
            style={{ fontSize: "0.62rem", color: "var(--accent-light)", background: "none", border: "none", cursor: "pointer" }}
          >
            reset override
          </button>
        )}
      </div>
      {children}
    </div>
  );
}

function parseColor(value: string | undefined): { hex: string; alpha: number } {
  if (!value) return { hex: "#FFFFFF", alpha: 1 };
  const rgba = value.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+))?\s*\)/i);
  if (rgba) {
    const hex = `#${[rgba[1], rgba[2], rgba[3]].map((n) => Number(n).toString(16).padStart(2, "0")).join("")}`;
    return { hex, alpha: rgba[4] != null ? Number(rgba[4]) : 1 };
  }
  if (/^#[0-9a-f]{6}$/i.test(value)) return { hex: value, alpha: 1 };
  if (/^#[0-9a-f]{3}$/i.test(value)) {
    const [r, g, b] = value.slice(1).split("");
    return { hex: `#${r}${r}${g}${g}${b}${b}`, alpha: 1 };
  }
  return { hex: "#FFFFFF", alpha: 1 };
}

function formatColor(hex: string, alpha: number): string {
  if (alpha >= 1) return hex;
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return `rgba(${r}, ${g}, ${b}, ${Number(alpha.toFixed(2))})`;
}

function ColorField({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) {
  const { hex, alpha } = parseColor(value);
  return (
    <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
      <input
        type="color"
        aria-label={`${label} color`}
        value={hex}
        onChange={(e) => onChange(formatColor(e.target.value, alpha))}
        style={{ width: 38, height: 30, padding: 0, border: "1px solid var(--border)", borderRadius: 8, background: "none", cursor: "pointer" }}
      />
      <input
        type="range"
        min={0}
        max={100}
        aria-label={`${label} opacity`}
        value={Math.round(alpha * 100)}
        onChange={(e) => onChange(formatColor(hex, Number(e.target.value) / 100))}
        style={{ flex: 1, minWidth: 60, accentColor: "var(--accent)" }}
      />
    </div>
  );
}

// ─── Text alignment (§5.4 typography) ────────────────────────────────────────

const ALIGN_OPTIONS: Array<{ value: string; label: string; icon: string }> = [
  { value: "left", label: "Left", icon: "⯇" },
  { value: "center", label: "Center", icon: "≡" },
  { value: "right", label: "Right", icon: "⯈" },
  { value: "justify", label: "Justify", icon: "☰" },
];

// ─── Size stepper: ▲ increase (right upper) / ▼ decrease (right lower) ────────

function SizeStepper({
  value,
  onChange,
  label,
  placeholder,
}: {
  value: string | undefined;
  onChange: (v: string) => void;
  label: string;
  placeholder?: string;
}) {
  const arrowBtn: React.CSSProperties = {
    flex: 1,
    border: "none",
    background: "var(--bg-panel)",
    color: "var(--text-primary)",
    cursor: "pointer",
    fontSize: "9px",
    lineHeight: 1,
    padding: 0,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    minWidth: 0,
  };
  return (
    <div style={{ position: "relative", display: "flex", alignItems: "stretch" }}>
      <input
        style={{ ...inputStyle, paddingRight: 30 }}
        value={value ?? ""}
        placeholder={placeholder ?? "e.g. 1.5rem"}
        aria-label={label}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "ArrowUp" || e.key === "ArrowDown") {
            e.preventDefault();
            onChange(stepSizeValue(value, e.key === "ArrowUp" ? 1 : -1));
          }
        }}
      />
      <div
        style={{
          position: "absolute",
          right: 2,
          top: 2,
          bottom: 2,
          width: 24,
          display: "flex",
          flexDirection: "column",
          borderRadius: 6,
          overflow: "hidden",
          border: "1px solid var(--border)",
        }}
      >
        <button
          type="button"
          aria-label={`Increase ${label}`}
          title={`Increase ${label}`}
          onClick={() => onChange(stepSizeValue(value, 1))}
          style={{ ...arrowBtn, borderBottom: "1px solid var(--border)" }}
        >
          ▲
        </button>
        <button
          type="button"
          aria-label={`Decrease ${label}`}
          title={`Decrease ${label}`}
          onClick={() => onChange(stepSizeValue(value, -1))}
          style={arrowBtn}
        >
          ▼
        </button>
      </div>
    </div>
  );
}

// ─── Self-hosted media upload (plan §5.7 large-asset upload) ─────────────────

function MediaUrlField({
  kind,
  value,
  onChange,
}: {
  kind: "image" | "video";
  value: string;
  onChange: (v: string) => void;
}) {
  const isVideo = kind === "video";
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);

  const startUpload = (file: File) => {
    setError(null);
    setProgress(0);
    void uploadMedia(kind, file, setProgress).then((result) => {
      setProgress(null);
      if (result.ok) onChange(result.url);
      else setError(result.error);
    });
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <input
        style={inputStyle}
        value={value}
        placeholder={isVideo ? "https://… , /api/uploads/… or data:video/…" : "https://… , /api/uploads/… or data:image/…"}
        aria-label={isVideo ? "Video URL" : "Image URL"}
        onChange={(e) => onChange(e.target.value)}
      />
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragOver(false);
          const file = e.dataTransfer.files?.[0];
          if (file) startUpload(file);
        }}
        style={{
          display: "flex",
          alignItems: "center",
          gap: 8,
          padding: 8,
          borderRadius: 8,
          border: `1px dashed ${dragOver ? "var(--accent)" : "var(--border)"}`,
          background: dragOver ? "var(--accent-glow)" : "var(--bg-elevated)",
        }}
      >
        <button
          type="button"
          disabled={progress !== null}
          onClick={() => fileRef.current?.click()}
          style={{
            ...inputStyle,
            width: "auto",
            flexShrink: 0,
            cursor: progress !== null ? "wait" : "pointer",
            opacity: progress !== null ? 0.7 : 1,
          }}
        >
          ⬆ Upload {isVideo ? "video" : "image"}
        </button>
        <span style={{ fontSize: "0.62rem", color: "var(--text-muted)", lineHeight: 1.4 }}>
          or drop a file here — {isVideo ? "MP4/WebM/MOV, up to 200MB" : "JPG/PNG/WebP/GIF, up to 10MB"}, self-hosted
        </span>
        <input
          ref={fileRef}
          type="file"
          accept={isVideo ? VIDEO_ACCEPT : IMAGE_ACCEPT}
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file) startUpload(file);
          }}
        />
      </div>
      {progress !== null && (
        <>
          <div style={{ height: 6, borderRadius: 999, background: "var(--bg-elevated)", overflow: "hidden" }}>
            <div style={{ width: `${progress}%`, height: "100%", background: "var(--accent)", transition: "width 120ms linear" }} />
          </div>
          <div style={{ fontSize: "0.62rem", color: "var(--text-muted)" }}>Uploading… {progress}%</div>
        </>
      )}
      {isSelfHostedUrl(value) && (
        <div style={{ fontSize: "0.62rem", color: "#34D399" }}>
          ✓ Self-hosted — {isVideo ? "streamed from your server (seek enabled)" : "served from your server"}
        </div>
      )}
      {error && <div style={{ fontSize: "0.68rem", color: "#F87171" }}>{error}</div>}
    </div>
  );
}

const POSITION_OPTIONS: Array<{ value: ElementPosition; label: string; icon: string }> = [
  { value: "left", label: "Left", icon: "⯇" },
  { value: "center", label: "Center", icon: "≡" },
  { value: "right", label: "Right", icon: "⯈" },
  { value: "justify", label: "Justify", icon: "☰" },
];

function PositionButtons({ value, onChange }: { value: ElementPosition; onChange: (v: ElementPosition) => void }) {
  return (
    <div role="group" aria-label="Position" style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
      {POSITION_OPTIONS.map((opt) => {
        const active = value === opt.value;
        return (
          <button
            key={opt.value}
            type="button"
            aria-pressed={active}
            title={opt.value === "justify" ? "Stretch element to full width" : `Place element ${opt.label.toLowerCase()}`}
            onClick={() => onChange(opt.value)}
            style={{
              flex: "1 1 auto",
              minWidth: 54,
              padding: "6px 8px",
              borderRadius: 8,
              cursor: "pointer",
              fontSize: "0.68rem",
              fontWeight: 700,
              border: `1px solid ${active ? "var(--border-accent)" : "var(--border)"}`,
              background: active ? "var(--accent-glow)" : "var(--bg-elevated)",
              color: active ? "var(--accent-light)" : "var(--text-secondary)",
            }}
          >
            <span aria-hidden="true" style={{ marginRight: 4 }}>{opt.icon}</span>
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

function AlignButtons({ value, onChange }: { value: string | undefined; onChange: (v: string) => void }) {
  const current = value && value !== "inherit" ? value : "";
  return (
    <div role="group" aria-label="Text alignment" style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
      {[...ALIGN_OPTIONS, { value: "", label: "Auto", icon: "↺" }].map((opt) => {
        const active = current === opt.value;
        return (
          <button
            key={opt.label}
            type="button"
            aria-pressed={active}
            title={opt.value ? `Align ${opt.label.toLowerCase()}` : "Inherit (reset alignment)"}
            onClick={() => onChange(opt.value)}
            style={{
              flex: "1 1 auto",
              minWidth: 54,
              padding: "6px 8px",
              borderRadius: 8,
              cursor: "pointer",
              fontSize: "0.68rem",
              fontWeight: 700,
              border: `1px solid ${active ? "var(--border-accent)" : "var(--border)"}`,
              background: active ? "var(--accent-glow)" : "var(--bg-elevated)",
              color: active ? "var(--accent-light)" : "var(--text-secondary)",
            }}
          >
            <span aria-hidden="true" style={{ marginRight: 4 }}>{opt.icon}</span>
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

function ListField({ value, onChange, placeholder }: { value: string[]; onChange: (v: string[]) => void; placeholder?: string }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      {value.map((item, i) => (
        <div key={i} style={{ display: "flex", gap: 6 }}>
          <input
            style={inputStyle}
            value={item}
            placeholder={placeholder}
            onChange={(e) => {
              const next = value.slice();
              next[i] = e.target.value;
              onChange(next);
            }}
          />
          <button
            type="button"
            aria-label={`Remove item ${i + 1}`}
            onClick={() => onChange(value.filter((_, j) => j !== i))}
            style={{ ...inputStyle, width: 32, textAlign: "center", cursor: "pointer" }}
          >
            ×
          </button>
        </div>
      ))}
      <button type="button" onClick={() => onChange([...value, ""])} style={{ ...inputStyle, cursor: "pointer", textAlign: "center" }}>
        + Add item
      </button>
    </div>
  );
}

// ─── Background model ─────────────────────────────────────────────────────────

type BgMode = "none" | "color" | "gradient" | "image";

function splitTopLevel(value: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let current = "";
  for (const ch of value) {
    if (ch === "(") depth += 1;
    if (ch === ")") depth -= 1;
    if (ch === "," && depth === 0) {
      parts.push(current.trim());
      current = "";
    } else current += ch;
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
}

function parseBackground(value: string | undefined): { mode: BgMode; color: string; gradient: { from: string; to: string; angle: number }; image: string } {
  const fallback = { mode: "none" as BgMode, color: "#FFFFFF", gradient: { from: "#7C3AED", to: "#EC4899", angle: 135 }, image: "" };
  if (!value) return fallback;
  const trimmed = value.trim();
  if (/^linear-gradient\(/i.test(trimmed)) {
    const inner = trimmed.slice(trimmed.indexOf("(") + 1, trimmed.lastIndexOf(")"));
    const parts = splitTopLevel(inner);
    const anglePart = parts[0]?.match(/^(\d+)deg$/i);
    const colors = (anglePart ? parts.slice(1) : parts).map((p) => p.replace(/\s+\d+%$/, "").trim());
    return {
      ...fallback,
      mode: "gradient",
      gradient: {
        angle: anglePart ? Number(anglePart[1]) : 135,
        from: colors[0] || fallback.gradient.from,
        to: colors[1] || colors[0] || fallback.gradient.to,
      },
    };
  }
  const url = trimmed.match(/^url\(["']?([^"')]+)["']?\)/i);
  if (url) return { ...fallback, mode: "image", image: url[1] };
  return { ...fallback, mode: "color", color: trimmed };
}

function formatBackground(parsed: ReturnType<typeof parseBackground>): string {
  switch (parsed.mode) {
    case "color":
      return parsed.color;
    case "gradient":
      return `linear-gradient(${parsed.gradient.angle}deg, ${parsed.gradient.from}, ${parsed.gradient.to})`;
    case "image":
      return parsed.image ? `url(${parsed.image}) center / cover no-repeat` : "";
    default:
      return "";
  }
}

// ─── Inspector ────────────────────────────────────────────────────────────────

export interface InspectorProps {
  node: AnyNode | null;
  device: DeviceKey;
  pages: PageDoc[];
  onPatchProps(patch: Props): void;
  onStylePatch(patch: NodeStyle): void;
  onResetDeviceStyles(): void;
  onToggleHidden(device: DeviceKey): void;
  onDuplicate(): void;
  onDelete(): void;
}

export function Inspector({
  node,
  device,
  pages,
  onPatchProps,
  onStylePatch,
  onResetDeviceStyles,
  onToggleHidden,
  onDuplicate,
  onDelete,
}: InspectorProps) {
  const [tab, setTab] = useState<"content" | "style" | "advanced">("content");

  if (!node) {
    return (
      <div style={{ padding: 16, color: "var(--text-muted)", fontSize: "0.8rem" }}>
        Select an element on the canvas to edit its content and design.
      </div>
    );
  }

  const widget = widgetOf(node.type);
  const isElement = Boolean(widget);
  const style = effectiveStyle(node, device);
  const overridden = (prop: string) => isOverridden(node, device, prop);
  const set = (prop: string, value: string) => onStylePatch({ [prop]: value });
  const bg = parseBackground(style.background);

  const contentFields: PropField[] = widget?.fields ?? [];

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%" }}>
      <div style={{ padding: "10px 12px", borderBottom: "1px solid var(--border)" }}>
        <div style={{ fontSize: "0.82rem", fontWeight: 800 }}>{widget?.name ?? `${node.type[0].toUpperCase()}${node.type.slice(1)}`}</div>
        <div style={{ fontSize: "0.66rem", color: "var(--text-muted)" }}>
          {node.name} · editing {DEVICE_LABEL[device]}
        </div>
      </div>

      <div style={{ display: "flex", borderBottom: "1px solid var(--border)" }}>
        {(["content", "style", "advanced"] as const).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setTab(t)}
            style={{
              flex: 1,
              padding: "8px 4px",
              fontSize: "0.72rem",
              fontWeight: 700,
              textTransform: "capitalize",
              background: tab === t ? "var(--accent-glow)" : "transparent",
              color: tab === t ? "var(--accent-light)" : "var(--text-muted)",
              border: "none",
              borderBottom: tab === t ? "2px solid var(--accent)" : "2px solid transparent",
              cursor: "pointer",
            }}
          >
            {t}
          </button>
        ))}
      </div>

      <div style={{ flex: 1, overflowY: "auto", padding: 12 }}>
        {tab === "content" && (
          <>
            {!isElement && (
              <div style={{ fontSize: "0.72rem", color: "var(--text-muted)", marginBottom: 10 }}>
                Layout node — use the Style tab for background, spacing and borders.
              </div>
            )}
            {isElement && (
              <Row label="Position">
                <PositionButtons
                  value={elementPositionOf(style)}
                  onChange={(v) => onStylePatch(elementPositionPatch(v, style.width))}
                />
              </Row>
            )}
            {["headline", "subheadline", "paragraph", "bulletList"].includes(node.type) && (
              <Row label="Text alignment">
                <AlignButtons value={style.textAlign} onChange={(v) => onStylePatch({ textAlign: v })} />
              </Row>
            )}
            {contentFields.map((field) => {
              const value = propsOf(node)[field.key];
              const label = field.label;
              switch (field.type) {
                case "textarea":
                  return (
                    <Row key={field.key} label={label}>
                      <textarea
                        style={{ ...inputStyle, minHeight: 70, resize: "vertical" }}
                        value={String(value ?? "")}
                        placeholder={field.placeholder}
                        onChange={(e) => onPatchProps({ [field.key]: e.target.value })}
                      />
                    </Row>
                  );
                case "number":
                  return (
                    <Row key={field.key} label={label}>
                      <input
                        type="number"
                        style={inputStyle}
                        value={String(value ?? "")}
                        onChange={(e) => onPatchProps({ [field.key]: e.target.value })}
                      />
                    </Row>
                  );
                case "digitalProduct":
                  return (
                    <Row key={field.key} label={label}>
                      <ProductPicker value={String(value ?? "")} onChange={(id) => onPatchProps({ [field.key]: id })} style={inputStyle} />
                    </Row>
                  );
                case "toggle":
                  return (
                    <Row key={field.key} label={label}>
                      <label style={{ display: "flex", gap: 8, alignItems: "center", fontSize: "0.75rem" }}>
                        <input type="checkbox" checked={Boolean(value)} onChange={(e) => onPatchProps({ [field.key]: e.target.checked })} />
                        {field.help ? <span style={{ color: "var(--text-muted)" }}>{field.help}</span> : <span>{value ? "On" : "Off"}</span>}
                      </label>
                    </Row>
                  );
                case "color":
                  return (
                    <Row key={field.key} label={label}>
                      <ColorField
                        label={label}
                        value={String(value ?? "#FFFFFF")}
                        onChange={(v) => onPatchProps({ [field.key]: v })}
                      />
                      {field.help && (
                        <div style={{ fontSize: "0.64rem", color: "var(--text-muted)", marginTop: 3 }}>{field.help}</div>
                      )}
                    </Row>
                  );
                case "select":
                  return (
                    <Row key={field.key} label={label}>
                      <select style={inputStyle} value={String(value ?? "")} onChange={(e) => onPatchProps({ [field.key]: e.target.value })}>
                        {(field.options ?? []).map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </Row>
                  );
                case "list":
                  return (
                    <Row key={field.key} label={label}>
                      <ListField
                        value={Array.isArray(value) ? (value as string[]).map((v) => String(v)) : []}
                        onChange={(next) => onPatchProps({ [field.key]: next })}
                        placeholder={node.type === "faq" ? "Question | Answer" : field.placeholder}
                      />
                    </Row>
                  );
                case "text":
                default:
                  // Media elements get a self-hosted upload control alongside the URL.
                  const isMediaField =
                    (field.key === "url" &&
                      (node.type === "video" || node.type === "image" || node.type === "imageFeature")) ||
                    (field.key === "image" && node.type === "featuredProduct");
                  if (isMediaField) {
                    return (
                      <Row key={field.key} label={label}>
                        <MediaUrlField
                          kind={node.type === "video" ? "video" : "image"}
                          value={String(value ?? "")}
                          onChange={(v) => onPatchProps({ [field.key]: v })}
                        />
                        {field.help && (
                          <div style={{ fontSize: "0.64rem", color: "var(--text-muted)", marginTop: 3 }}>{field.help}</div>
                        )}
                      </Row>
                    );
                  }
                  // Page-link fields get a real page picker (plan §5.7 next-step actions).
                  if (field.key === "pageId" && pages.length) {
                    return (
                      <Row key={field.key} label={label}>
                        <select style={inputStyle} value={String(value ?? "")} onChange={(e) => onPatchProps({ [field.key]: e.target.value })}>
                          <option value="">— choose a page —</option>
                          {pages.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name}
                            </option>
                          ))}
                        </select>
                      </Row>
                    );
                  }
                  return (
                    <Row key={field.key} label={label}>
                      <input
                        style={inputStyle}
                        value={String(value ?? "")}
                        placeholder={field.placeholder}
                        onChange={(e) => onPatchProps({ [field.key]: e.target.value })}
                      />
                      {field.help && <div style={{ fontSize: "0.64rem", color: "var(--text-muted)", marginTop: 3 }}>{field.help}</div>}
                    </Row>
                  );
              }
            })}
            {isElement && (
              <button type="button" onClick={onDuplicate} style={{ ...inputStyle, cursor: "pointer", marginTop: 6 }}>
                Duplicate element
              </button>
            )}
          </>
        )}

        {tab === "style" && (
          <>
            <Row label="Background" overridden={overridden("background")} onReset={() => set("background", "")}>
              <select
                style={{ ...inputStyle, marginBottom: 6 }}
                value={bg.mode}
                onChange={(e) => set("background", formatBackground({ ...bg, mode: e.target.value as BgMode }))}
              >
                <option value="none">None</option>
                <option value="color">Color</option>
                <option value="gradient">Gradient</option>
                <option value="image">Image</option>
              </select>
              {bg.mode === "color" && <ColorField label="Background" value={bg.color} onChange={(v) => set("background", v)} />}
              {bg.mode === "gradient" && (
                <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                  <ColorField label="From" value={bg.gradient.from} onChange={(v) => set("background", formatBackground({ ...bg, gradient: { ...bg.gradient, from: v } }))} />
                  <ColorField label="To" value={bg.gradient.to} onChange={(v) => set("background", formatBackground({ ...bg, gradient: { ...bg.gradient, to: v } }))} />
                  <label style={{ fontSize: "0.68rem", color: "var(--text-muted)" }}>
                    Angle: {bg.gradient.angle}°
                    <input
                      type="range"
                      min={0}
                      max={360}
                      value={bg.gradient.angle}
                      onChange={(e) => set("background", formatBackground({ ...bg, gradient: { ...bg.gradient, angle: Number(e.target.value) } }))}
                      style={{ width: "100%", accentColor: "var(--accent)" }}
                    />
                  </label>
                </div>
              )}
              {bg.mode === "image" && (
                <input
                  style={inputStyle}
                  placeholder="https://…/image.jpg"
                  value={bg.image}
                  onChange={(e) => set("background", formatBackground({ ...bg, image: e.target.value }))}
                />
              )}
            </Row>

            <div style={{ fontSize: "0.68rem", fontWeight: 800, color: "var(--text-label)", margin: "12px 0 8px", textTransform: "uppercase", letterSpacing: "0.08em" }}>
              Typography
            </div>
            <Row label="Font size" overridden={overridden("fontSize")} onReset={() => set("fontSize", "")}>
              <SizeStepper label="font size" value={style.fontSize} onChange={(v) => set("fontSize", v)} />
            </Row>
            <Row label="Weight / line-height">
              <div style={{ display: "flex", gap: 6 }}>
                <select style={inputStyle} value={style.fontWeight ?? "400"} onChange={(e) => set("fontWeight", e.target.value)}>
                  {["300", "400", "500", "600", "700", "800", "900"].map((w) => (
                    <option key={w} value={w}>
                      {w}
                    </option>
                  ))}
                </select>
                <input style={inputStyle} value={style.lineHeight ?? ""} placeholder="1.5" onChange={(e) => set("lineHeight", e.target.value)} />
              </div>
            </Row>
            {isElement && (
              <Row label="Position">
                <PositionButtons
                  value={elementPositionOf(style)}
                  onChange={(v) => onStylePatch(elementPositionPatch(v, style.width))}
                />
              </Row>
            )}
            <Row label="Text alignment" overridden={overridden("textAlign")} onReset={() => set("textAlign", "")}>
              <AlignButtons value={style.textAlign} onChange={(v) => set("textAlign", v)} />
            </Row>
            <Row label="Text color" overridden={overridden("color")} onReset={() => set("color", "")}>
              <ColorField label="Text" value={style.color ?? "#FFFFFF"} onChange={(v) => set("color", v)} />
            </Row>

            <div style={{ fontSize: "0.68rem", fontWeight: 800, color: "var(--text-label)", margin: "12px 0 8px", textTransform: "uppercase", letterSpacing: "0.08em" }}>
              Spacing · {DEVICE_LABEL[device]}
            </div>
            {(["padding", "margin"] as const).map((group) => (
              <Row key={group} label={group === "padding" ? "Padding (px)" : "Margin (px)"}>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr 1fr", gap: 6 }}>
                  {(["Top", "Right", "Bottom", "Left"] as const).map((side) => {
                    const prop = `${group}${side}`;
                    return (
                      <input
                        key={prop}
                        type="number"
                        placeholder={side[0]}
                        aria-label={`${group} ${side}`}
                        style={{ ...inputStyle, textAlign: "center" }}
                        value={(style[prop] ?? "").replace(/px$/, "")}
                        onChange={(e) => set(prop, e.target.value === "" ? "" : `${e.target.value}px`)}
                      />
                    );
                  })}
                </div>
              </Row>
            ))}

            <div style={{ fontSize: "0.68rem", fontWeight: 800, color: "var(--text-label)", margin: "12px 0 8px", textTransform: "uppercase", letterSpacing: "0.08em" }}>
              Border & effects
            </div>
            <Row label="Border radius">
              <input style={inputStyle} value={style.borderRadius ?? ""} placeholder="e.g. 14px" onChange={(e) => set("borderRadius", e.target.value)} />
            </Row>
            <Row label="Border">
              <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                <input style={inputStyle} value={style.border ?? ""} placeholder="1px solid rgba(255,255,255,.14)" onChange={(e) => set("border", e.target.value)} />
              </div>
            </Row>
            <Row label="Shadow">
              <select
                style={inputStyle}
                value={style.boxShadow ?? ""}
                onChange={(e) =>
                  set("boxShadow", e.target.value)
                }
              >
                <option value="">None</option>
                <option value="0 10px 30px rgba(0,0,0,0.25)">Soft</option>
                <option value="0 20px 50px rgba(0,0,0,0.35)">Medium</option>
                <option value="0 30px 70px rgba(0,0,0,0.45)">Strong</option>
              </select>
            </Row>
            <Row label="Max width">
              <input style={inputStyle} value={style.maxWidth ?? ""} placeholder="e.g. 720px" onChange={(e) => set("maxWidth", e.target.value)} />
            </Row>
            <button type="button" onClick={onResetDeviceStyles} style={{ ...inputStyle, cursor: "pointer", marginTop: 6 }}>
              Reset {DEVICE_LABEL[device].toLowerCase()} overrides
            </button>
          </>
        )}

        {tab === "advanced" && (
          <>
            <Row label={`Hidden on`}>
              <div style={{ display: "flex", gap: 8 }}>
                {DEVICES.map((d) => {
                  const hidden = node.hiddenDevices?.includes(d);
                  return (
                    <button
                      key={d}
                      type="button"
                      onClick={() => onToggleHidden(d)}
                      style={{
                        flex: 1,
                        padding: "7px 4px",
                        fontSize: "0.7rem",
                        fontWeight: 700,
                        borderRadius: 8,
                        cursor: "pointer",
                        border: `1px solid ${hidden ? "var(--border-accent)" : "var(--border)"}`,
                        background: hidden ? "var(--accent-glow)" : "var(--bg-elevated)",
                        color: hidden ? "var(--accent-light)" : "var(--text-muted)",
                      }}
                    >
                      {DEVICE_LABEL[d]}
                    </button>
                  );
                })}
              </div>
            </Row>
            <Row label="Position">
              <select style={inputStyle} value={style.position ?? "static"} onChange={(e) => set("position", e.target.value)}>
                <option value="static">Static</option>
                <option value="relative">Relative</option>
                <option value="sticky">Sticky</option>
              </select>
            </Row>
            <Row label="Z-index">
              <input type="number" style={inputStyle} value={style.zIndex ?? ""} onChange={(e) => set("zIndex", e.target.value)} />
            </Row>
            <button
              type="button"
              onClick={onDelete}
              style={{ ...inputStyle, cursor: "pointer", marginTop: 12, color: "#F87171", borderColor: "#F87171", background: "transparent" }}
            >
              Delete {isElement ? "element" : node.type}
            </button>
          </>
        )}
      </div>
    </div>
  );
}
