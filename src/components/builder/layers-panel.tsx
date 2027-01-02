"use client";

// The Layers tree: the page's sections and what is inside them, top to bottom. Click to select; the eye hides a layer on this device.

import { useState } from "react";
import { EditorIcon } from "./editor-icons";
import { childrenOf, type AnyNode, type DeviceKey } from "./model";

const NAMES: Record<string, string> = { section: "Box", row: "Div", column: "Div", headline: "Heading", subheadline: "Text", paragraph: "Text", richText: "Text", bulletList: "List", image: "Image", button: "Button" };
export const layerName = (n: AnyNode): string => NAMES[n.type] ?? n.type.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/^./, (c) => c.toUpperCase());
const iconFor = (n: AnyNode): string => (n.type === "image" ? "image" : ["headline", "subheadline", "paragraph", "richText", "bulletList"].includes(n.type) ? "text" : "box");
const preview = (n: AnyNode): string => ("props" in n ? String(n.props.text ?? n.props.label ?? n.props.title ?? n.props.alt ?? "") : "");

export function LayersPanel({ tree, device, selectedId, onSelect, onToggleHidden }: {
  tree: AnyNode[];
  device: DeviceKey;
  selectedId: string | null;
  onSelect: (id: string) => void;
  onToggleHidden: (id: string) => void;
}) {
  const [closed, setClosed] = useState<Set<string>>(new Set());
  const [hover, setHover] = useState<string | null>(null);
  const rows: Array<{ node: AnyNode; depth: number }> = [];
  const walk = (nodes: AnyNode[], depth: number) => {
    for (const node of nodes) {
      rows.push({ node, depth });
      if (!closed.has(node.id)) walk(childrenOf(node), depth + 1);
    }
  };
  walk(tree, 0);
  const flip = (id: string) => setClosed((prev) => { const next = new Set(prev); if (!next.delete(id)) next.add(id); return next; });

  if (!rows.length) return <p style={{ padding: 14, fontSize: "0.76rem", color: "var(--text-muted)" }}>This page has no layers yet.</p>;
  return (
    <div role="tree" aria-label="Layers" style={{ padding: "6px 4px" }}>
      {rows.map(({ node, depth }) => {
        const hidden = node.hiddenDevices?.includes(device) ?? false;
        const selected = node.id === selectedId;
        const label = layerName(node);
        const kids = childrenOf(node).length > 0;
        return (
          <div
            key={node.id}
            role="treeitem"
            aria-selected={selected}
            aria-expanded={kids ? !closed.has(node.id) : undefined}
            onMouseEnter={() => setHover(node.id)}
            onMouseLeave={() => setHover(null)}
            style={{ display: "flex", alignItems: "center", gap: 5, padding: "4px 6px", paddingLeft: 6 + depth * 15, borderRadius: 6, background: selected ? "var(--accent-glow)" : hover === node.id ? "var(--bg-elevated)" : "transparent" }}
          >
            {kids ? (
              <button type="button" aria-label={`${closed.has(node.id) ? "Expand" : "Collapse"} ${label}`} onClick={() => flip(node.id)} style={{ width: 14, border: "none", background: "none", color: "var(--text-muted)", cursor: "pointer", padding: 0, fontSize: 13 }}>{closed.has(node.id) ? "›" : "⌄"}</button>
            ) : <span style={{ width: 14 }} />}
            <button type="button" title={preview(node).slice(0, 80) || label} onClick={() => onSelect(node.id)} style={{ flex: 1, minWidth: 0, display: "flex", alignItems: "center", gap: 7, border: "none", background: "none", padding: 0, cursor: "pointer", textAlign: "left", color: selected ? "var(--accent-light)" : "var(--text-primary)", opacity: hidden ? 0.45 : 1, fontSize: "0.76rem", fontWeight: selected ? 700 : 500 }}>
              <span style={{ color: "var(--text-muted)", display: "inline-flex" }}><EditorIcon name={iconFor(node)} size={14} /></span>
              {label}
            </button>
            <button type="button" aria-label={`${hidden ? "Show" : "Hide"} ${label} on ${device}`} title={`${hidden ? "Show" : "Hide"} on ${device}`} onClick={() => onToggleHidden(node.id)} style={{ border: "none", background: "none", cursor: "pointer", padding: 0, color: "var(--text-muted)", opacity: hidden || hover === node.id || selected ? 1 : 0 }}>
              <EditorIcon name={hidden ? "eyeOff" : "eye"} size={14} />
            </button>
          </div>
        );
      })}
    </div>
  );
}
