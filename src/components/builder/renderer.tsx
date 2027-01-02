"use client";

/**
 * Shared renderer (plan §7.2 "editor/runtime parity"): the editor canvas and the
 * published page render the same document through this component. Editor mode
 * adds selection outlines, a mini toolbar with a move handle (§6.1) and drop
 * target highlighting (§5.3); drag wiring itself lives in the editor shell.
 */
import { useState, type CSSProperties, type ReactNode } from "react";
import { childrenOf, isContainer, type AnyNode, type DeviceKey, type GlobalStyles, type Props } from "./model";
import type { DragPayload } from "./dnd";
import { widgetOf } from "./registry";
import { CONTAINER_NAME, globalCss, treeCss } from "./styles";

export type { DragPayload };

export type NodeAction = "up" | "down" | "duplicate" | "delete" | "parent" | "settings" | "save";

export interface DocRendererProps {
  tree: AnyNode[];
  global: GlobalStyles;
  mode: "editor" | "preview" | "live";
  pipelineId?: string | null;
  /** Override the canvas surface (popups paint their own box background). */
  canvasBackground?: string;
  selectedId?: string | null;
  /** Active editing device — used for hide-on-device chips and drop rules. */
  device?: DeviceKey;
  /** Paint the theme variables on this renderer only (not the whole page), so several documents can show side by side. */
  scopeId?: string;
  /** A small preview drawn beside the real canvas (the section library): it must not carry the canvas marker the drag code looks for. */
  thumbnail?: boolean;
  /** Container currently highlighted as the drop target (§5.3). */
  dragOverParentId?: string | null;
  onSelect?(id: string | null): void;
  onEditText?(id: string, propKey: string, value: string): void;
  /** Lets widgets update their own props (e.g. on-canvas image uploads). */
  onPatchProps?(id: string, patch: Props): void;
  onNavigate?(pageId: string): void;
  onStartDrag?(node: AnyNode, e: React.PointerEvent): void;
  onAction?(action: NodeAction, id: string): void;
  /** "+" inserter between sections — opens the section picker at this spot. */
  onInsertAfter?(id: string): void;
  /** Sections on the current page, for the "Move to section" menu. */
  moveTargets?: Array<{ id: string; label: string }>;
  onMoveTo?(nodeId: string, targetId: string): void;
}

interface RenderScope extends DocRendererProps {
  parentOf(id: string): AnyNode | null;
  /** One main heading per page: the first headline on a published page is the H1, later ones become H2. */
  h1: { taken: boolean };
}

const toolbarBtn: CSSProperties = {
  border: "none",
  background: "transparent",
  color: "#fff",
  fontSize: "11px",
  lineHeight: 1,
  padding: "5px 6px",
  borderRadius: 6,
  cursor: "pointer",
};

function MiniToolbar({ node, scope }: { node: AnyNode; scope: RenderScope }) {
  const parent = scope.parentOf(node.id);
  const [moveMenuOpen, setMoveMenuOpen] = useState(false);
  const targets = (scope.moveTargets ?? []).filter((t) => t.id !== node.id);
  return (
    <div
      contentEditable={false}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      style={{
        position: "absolute",
        top: 4,
        right: 4,
        zIndex: 40,
        display: "flex",
        alignItems: "center",
        gap: 2,
        padding: "2px 4px",
        borderRadius: 8,
        background: "#171226",
        border: "1px solid rgba(255,255,255,0.18)",
        boxShadow: "0 8px 22px rgba(0,0,0,0.45)",
      }}
    >
      <button
        type="button"
        title="Drag to move (or Space for keyboard move)"
        aria-label={`Move ${node.name}`}
        style={{ ...toolbarBtn, cursor: "grab", touchAction: "none" }}
        onPointerDown={(e) => scope.onStartDrag?.(node, e)}
      >
        ✥
      </button>
      {parent && (
        <button type="button" title={`Select parent (${parent.name})`} aria-label={`Select parent ${parent.name}`} style={toolbarBtn} onClick={() => scope.onAction?.("parent", node.id)}>
          ↑
        </button>
      )}
      <button type="button" title="Move up" aria-label="Move up" style={toolbarBtn} onClick={() => scope.onAction?.("up", node.id)}>
        ↥
      </button>
      <button type="button" title="Move down" aria-label="Move down" style={toolbarBtn} onClick={() => scope.onAction?.("down", node.id)}>
        ↧
      </button>
      <button type="button" title="Duplicate (Ctrl+D)" aria-label="Duplicate" style={toolbarBtn} onClick={() => scope.onAction?.("duplicate", node.id)}>
        ⧉
      </button>
      {targets.length > 0 && (
        <button
          type="button"
          title="Move to another section on this page"
          aria-label="Move to another section"
          aria-expanded={moveMenuOpen}
          style={{ ...toolbarBtn, color: moveMenuOpen ? "#F472B6" : undefined }}
          onClick={() => setMoveMenuOpen((open) => !open)}
        >
          ⇢
        </button>
      )}
      <button type="button" title="Delete (Del)" aria-label="Delete" style={{ ...toolbarBtn, color: "#F87171" }} onClick={() => scope.onAction?.("delete", node.id)}>
        🗑
      </button>
      <span style={{ color: "rgba(255,255,255,0.85)", fontSize: "10px", fontWeight: 700, padding: "0 5px", whiteSpace: "nowrap" }}>
        {node.name || node.type}
      </span>
      {moveMenuOpen && (
        <div
          style={{
            position: "absolute",
            top: "100%",
            right: 0,
            marginTop: 4,
            zIndex: 50,
            background: "#171226",
            border: "1px solid rgba(255,255,255,0.2)",
            borderRadius: 8,
            minWidth: 180,
            maxHeight: 240,
            overflowY: "auto",
            boxShadow: "0 12px 30px rgba(0,0,0,0.5)",
          }}
        >
          {targets.map((target) => (
            <button
              key={target.id}
              type="button"
              onClick={() => {
                setMoveMenuOpen(false);
                scope.onMoveTo?.(node.id, target.id);
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.background = "rgba(255,255,255,0.12)";
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.background = "transparent";
              }}
              style={{
                display: "block",
                width: "100%",
                textAlign: "left",
                padding: "8px 10px",
                border: "none",
                background: "transparent",
                color: "#fff",
                fontSize: "0.72rem",
                cursor: "pointer",
              }}
            >
              ⇥ {target.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * Section chrome: left rail (move/settings/save), right rail (drag/duplicate/
 * delete), type chip and the "+" inserter between sections.
 */
function SectionChrome({ node, scope }: { node: AnyNode; scope: RenderScope }) {
  const rail: CSSProperties = {
    position: "absolute",
    top: 0,
    zIndex: 40,
    display: "flex",
    flexDirection: "column",
    background: "var(--accent)",
    overflow: "hidden",
  };
  const railBtn: CSSProperties = {
    ...toolbarBtn,
    padding: "7px 9px",
    fontSize: "12px",
  };
  return (
    <>
      <div
        contentEditable={false}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
        style={{ ...rail, left: 0, borderRadius: "0 0 8px 0" }}
      >
        <button type="button" title="Move up" aria-label="Move section up" style={railBtn} onClick={() => scope.onAction?.("up", node.id)}>
          ↑
        </button>
        <button type="button" title="Move down" aria-label="Move section down" style={railBtn} onClick={() => scope.onAction?.("down", node.id)}>
          ↓
        </button>
        <button type="button" title="Settings" aria-label="Section settings" style={railBtn} onClick={() => scope.onAction?.("settings", node.id)}>
          ⚙
        </button>
        <button type="button" title="Save as asset" aria-label="Save section as asset" style={railBtn} onClick={() => scope.onAction?.("save", node.id)}>
          💾
        </button>
      </div>

      <div
        contentEditable={false}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
        style={{ ...rail, right: 0, borderRadius: "0 0 0 8px" }}
      >
        <button
          type="button"
          title="Drag to move"
          aria-label={`Move ${node.name}`}
          style={{ ...railBtn, cursor: "grab", touchAction: "none" }}
          onPointerDown={(e) => scope.onStartDrag?.(node, e)}
        >
          ⠿
        </button>
        <button type="button" title="Duplicate (Ctrl+D)" aria-label="Duplicate section" style={railBtn} onClick={() => scope.onAction?.("duplicate", node.id)}>
          ⧉
        </button>
        <button type="button" title="Delete (Del)" aria-label="Delete section" style={{ ...railBtn, color: "#fff" }} onClick={() => scope.onAction?.("delete", node.id)}>
          🗑
        </button>
      </div>

      <div
        aria-hidden="true"
        style={{
          position: "absolute",
          bottom: -9,
          right: 0,
          background: "var(--accent)",
          color: "#fff",
          fontSize: 10,
          fontWeight: 800,
          letterSpacing: "0.04em",
          padding: "2px 10px",
          borderRadius: "8px 0 0 0",
          pointerEvents: "none",
          textTransform: "capitalize",
        }}
      >
        {node.type}
      </div>

      <button
        type="button"
        title="Add a section here"
        aria-label="Add a section here"
        onClick={(e) => {
          e.stopPropagation();
          scope.onInsertAfter?.(node.id);
        }}
        style={{
          position: "absolute",
          bottom: 0,
          left: "50%",
          transform: "translate(-50%, 50%)",
          width: 26,
          height: 26,
          borderRadius: "50%",
          border: "none",
          background: "var(--accent)",
          color: "#fff",
          fontSize: 15,
          lineHeight: 1,
          cursor: "pointer",
          zIndex: 41,
          boxShadow: "0 6px 16px rgba(0,0,0,0.35)",
        }}
      >
        +
      </button>
    </>
  );
}

function NodeShell({ node, scope, children }: { node: AnyNode; scope: RenderScope; children: ReactNode }) {
  const editor = scope.mode === "editor";
  const selected = editor && scope.selectedId === node.id;
  const dropTarget = editor && scope.dragOverParentId === node.id;

  const outline: CSSProperties = selected
    ? { outline: "2px solid var(--accent)", outlineOffset: 2, position: "relative" }
    : dropTarget
      ? { outline: "2px dashed #F472B6", outlineOffset: -2, background: "rgba(236,57,142,0.06)" }
      : {};

  return (
    <div
      data-bid={node.id}
      className={`b-${node.id}`}
      style={outline}
      onClick={
        editor
          ? (e) => {
              e.stopPropagation();
              scope.onSelect?.(node.id);
            }
          : undefined
      }
    >
      {children}
      {selected && (node.type === "section" ? <SectionChrome node={node} scope={scope} /> : <MiniToolbar node={node} scope={scope} />)}
    </div>
  );
}

function EmptyDropHint({ type }: { type: string }) {
  return (
    <div
      aria-hidden="true"
      style={{
        pointerEvents: "none",
        minHeight: type === "column" ? 40 : 52,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        border: "1px dashed rgba(236, 57, 142, 0.55)",
        borderRadius: 8,
        color: "inherit",
        opacity: 0.75,
        fontSize: type === "column" ? "13px" : "11px",
        fontWeight: 700,
        letterSpacing: "0.04em",
        textTransform: "uppercase",
        overflow: "hidden",
        whiteSpace: "nowrap",
      }}
    >
      {type === "column" ? "＋" : "Drop here ＋"}
    </div>
  );
}

function renderNode(node: AnyNode, scope: RenderScope): ReactNode {
  const ctx = {
    mode: scope.mode,
    selected: scope.selectedId === node.id,
    nodeId: node.id,
    navigate: (pageId: string) => scope.onNavigate?.(pageId),
    onEditText: (propKey: string, value: string) => scope.onEditText?.(node.id, propKey, value),
    onPatchProps: (patch: Props) => scope.onPatchProps?.(node.id, patch),
    pipelineId: scope.pipelineId ?? null,
    claimH1: () => { if (scope.h1.taken) return false; scope.h1.taken = true; return true; },
  };

  let content: ReactNode;
  if (isContainer(node)) {
    content = node.children.length
      ? node.children.map((child) => renderNode(child, scope))
      : scope.mode === "editor"
        ? <EmptyDropHint type={node.type} />
        : null;
  } else {
    const widget = widgetOf(node.type);
    content = widget ? widget.render(node.props, ctx) : <div>Unknown widget: {node.type}</div>;
  }

  return (
    <NodeShell key={node.id} node={node} scope={scope}>
      {content}
    </NodeShell>
  );
}

export function DocRenderer(props: DocRendererProps) {
  const scope: RenderScope = {
    ...props,
    h1: { taken: false },
    parentOf: (id: string) => {
      const walk = (nodes: AnyNode[], parent: AnyNode | null): AnyNode | null => {
        for (const n of nodes) {
          if (n.id === id) return parent;
          const nested = walk(childrenOf(n), n);
          if (nested) return nested;
        }
        return null;
      };
      return walk(props.tree, null);
    },
  };

  return (
    <>
      <style>{`${globalCss(props.global, props.scopeId ? `[data-doc-scope="${props.scopeId}"]` : ":root")}\n${treeCss(props.tree, (n) => widgetOf(n.type)?.defaultStyles ?? {})}`}</style>
      <div
        {...(props.thumbnail ? {} : { "data-canvas-root": true })}
        data-doc-scope={props.scopeId}
        style={{
          width: "100%",
          minHeight: "100%",
          background: props.canvasBackground ?? props.global.pageBg,
          color: props.global.text,
          fontFamily: props.global.font,
          boxSizing: "border-box",
          // Breakpoint queries evaluate against the canvas width (device frame),
          // not the browser window (plan §4.4 / §5.6). Named container — the
          // queries can never fall back to viewport matching.
          containerType: "inline-size",
          containerName: CONTAINER_NAME,
        }}
        onClick={props.mode === "editor" ? () => props.onSelect?.(null) : undefined}
      >
        {props.tree.map((node) => renderNode(node, scope))}
        {props.mode === "editor" && props.tree.length === 0 && (
          <div style={{ padding: "48px", textAlign: "center", color: props.global.muted, border: "1px dashed rgba(255,255,255,0.25)", margin: "24px", borderRadius: 12 }}>
            Drop a Section here to start building
          </div>
        )}
      </div>
    </>
  );
}
