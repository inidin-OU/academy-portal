"use client";

// The shared whiteboard: sticky notes, shapes and connectors edited together, with the others' cursors.
import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { COLLAB_FIELDS, type BoardItem } from "@academy/contracts";
import type { CollabProvider } from "@/lib/collab";
import { useI18n } from "@/lib/i18n";
import type { Peer } from "./use-collab";
import {
  arrowsElement,
  cursorsElement,
  H,
  newId,
  NOTE_COLORS,
  shapeElement,
  toolbarElement,
  tools,
  W,
  type ItemsOf,
  type Tool,
} from "./board-parts";

/**
 * Shared whiteboard (HLD §11.1): sticky notes, shapes and connectors in a
 * Y.Map, so concurrent edits merge (last writer wins per item), with live
 * cursors from awareness.
 */
export function Board({ provider, readOnly, peers }: { provider: CollabProvider; readOnly: boolean; peers: Peer[] }) {
  const { t: tr } = useI18n();
  const items = provider.doc.getMap<BoardItem>(COLLAB_FIELDS.items);
  const [snapshot, setSnapshot] = useState<Record<string, BoardItem>>({});
  const [tool, setTool] = useState<Tool>("select");
  const [selected, setSelected] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [arrowFrom, setArrowFrom] = useState<string | null>(null);
  const [color, setColor] = useState(NOTE_COLORS[0]!);
  const svg = useRef<SVGSVGElement>(null);
  const drag = useRef<{ id: string; dx: number; dy: number; resize: boolean } | null>(null);
  const lastCursor = useRef(0);

  useEffect(() => {
    const update = () => setSnapshot(items.toJSON() as Record<string, BoardItem>);
    update();
    items.observe(update);
    return () => items.unobserve(update);
  }, [items]);

  const point = useCallback((e: { clientX: number; clientY: number }) => {
    const r = svg.current!.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * W, y: ((e.clientY - r.top) / r.height) * H };
  }, []);

  const set = (id: string, item: BoardItem) => items.set(id, item);
  const remove = (id: string) =>
    provider.doc.transact(() => {
      items.delete(id);
      // Connectors attached to it go too.
      items.forEach((v, k) => (v.from === id || v.to === id) && items.delete(k));
    });

  // Keyboard: tool shortcuts, Delete removes the selection.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (editing || (e.target as HTMLElement).closest("input, textarea, [contenteditable]")) return;
      if ((e.key === "Delete" || e.key === "Backspace") && selected && !readOnly) {
        remove(selected);
        setSelected(null);
      }
      const t = tools.find((x) => x.key === e.key.toLowerCase());
      if (t && !readOnly && !e.metaKey && !e.ctrlKey) setTool(t.id);
      if (e.key === "Escape") {
        setTool("select");
        setArrowFrom(null);
        setSelected(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  function onCanvasDown(e: ReactPointerEvent<SVGSVGElement>) {
    if (e.target !== svg.current && (e.target as Element).getAttribute("data-bg") !== "1") return;
    setSelected(null);
    setArrowFrom(null);
    if (readOnly || tool === "select" || tool === "arrow") return;
    // Keep focus on the text box we are about to open (mousedown would move it to the page).
    e.preventDefault();
    const p = point(e);
    const id = newId();
    const size = tool === "note" ? { w: 180, h: 140 } : { w: 200, h: 120 };
    set(id, {
      type: tool,
      x: Math.round(p.x - size.w / 2),
      y: Math.round(p.y - size.h / 2),
      ...size,
      text: "",
      color: tool === "note" ? color : undefined,
    });
    setSelected(id);
    setTool("select");
    if (tool === "note") setEditing(id);
  }

  function onItemDown(e: ReactPointerEvent, id: string, resize = false) {
    e.stopPropagation();
    if (readOnly) return setSelected(id);
    if (tool === "arrow") {
      if (!arrowFrom) return setArrowFrom(id);
      if (arrowFrom !== id) set(newId(), { type: "arrow", x: 0, y: 0, w: 0, h: 0, from: arrowFrom, to: id });
      setArrowFrom(null);
      setTool("select");
      return;
    }
    setSelected(id);
    const item = items.get(id);
    if (!item) return;
    const p = point(e);
    drag.current = resize
      ? { id, dx: item.x + item.w - p.x, dy: item.y + item.h - p.y, resize }
      : { id, dx: p.x - item.x, dy: p.y - item.y, resize };
    (e.target as Element).setPointerCapture?.(e.pointerId);
  }

  function onMove(e: ReactPointerEvent<SVGSVGElement>) {
    const p = point(e);
    if (Date.now() - lastCursor.current > 40) {
      lastCursor.current = Date.now();
      provider.awareness.setLocalStateField("cursor", { x: Math.round(p.x), y: Math.round(p.y) });
    }
    const d = drag.current;
    const item = d && items.get(d.id);
    if (!d || !item) return;
    if (d.resize)
      set(d.id, {
        ...item,
        w: Math.max(60, Math.round(p.x + d.dx - item.x)),
        h: Math.max(40, Math.round(p.y + d.dy - item.y)),
      });
    else set(d.id, { ...item, x: Math.round(p.x - d.dx), y: Math.round(p.y - d.dy) });
  }

  const entries = Object.entries(snapshot);
  const shapes = entries.filter(([, i]) => i.type !== "arrow");
  const arrows = entries.filter(([, i]) => i.type === "arrow");
  const editItem = editing ? snapshot[editing] : undefined;

  /** Picks a tool; an arrow begun is dropped. */
  const pickTool = (id: Tool) => {
    setTool(id);
    setArrowFrom(null);
  };
  /** Picks the note colour, and gives it to the selected note. */
  const pickColor = (c: string) => {
    setColor(c);
    const item = selected ? items.get(selected) : undefined;
    if (item?.type === "note") set(selected!, { ...item, color: c });
  };
  const removeSelected = () => (remove(selected!), setSelected(null));
  const itemsOf: ItemsOf = { snapshot, selected, editing, arrowFrom, readOnly, onItemDown, setEditing };

  return (
    <div className="space-y-2">
      {!readOnly && toolbarElement(tr, { tool, color, selected, arrowFrom, pickTool, pickColor, removeSelected })}
      <div
        className="relative overflow-auto rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900"
        style={{ height: "70vh" }}
      >
        <svg
          ref={svg}
          viewBox={`0 0 ${W} ${H}`}
          width={W * 0.75}
          height={H * 0.75}
          className={`touch-none select-none ${tool !== "select" && !readOnly ? "cursor-crosshair" : ""}`}
          onPointerDown={onCanvasDown}
          onPointerMove={onMove}
          onPointerUp={() => (drag.current = null)}
          data-testid="board"
          role="application"
          aria-label={tr("hubs.board.canvas")}
        >
          <defs>
            <pattern id="dots" width="40" height="40" patternUnits="userSpaceOnUse">
              <circle cx="1" cy="1" r="1.5" className="fill-slate-200 dark:fill-slate-700" />
            </pattern>
            <marker
              id="arrowhead"
              viewBox="0 0 10 10"
              refX="9"
              refY="5"
              markerWidth="8"
              markerHeight="8"
              orient="auto-start-reverse"
            >
              <path d="M0,0 L10,5 L0,10 z" className="fill-slate-500" />
            </marker>
          </defs>
          <rect width={W} height={H} fill="url(#dots)" data-bg="1" />
          {arrowsElement(arrows, itemsOf)}
          {shapes.map((entry) => shapeElement(tr, entry, itemsOf))}
          {cursorsElement(peers)}
        </svg>
        {editItem && editing && (
          <textarea
            autoFocus
            aria-label={tr("hubs.board.itemText")}
            defaultValue={editItem.text}
            className="absolute resize-none rounded border-2 border-brand-500 bg-white/95 p-1.5 text-sm text-slate-900 outline-none"
            style={{
              left: editItem.x * 0.75,
              top: editItem.y * 0.75,
              width: editItem.w * 0.75,
              height: editItem.h * 0.75,
            }}
            onBlur={(e) => {
              const cur = items.get(editing);
              if (cur) set(editing, { ...cur, text: e.target.value.slice(0, 2000) });
              setEditing(null);
            }}
            onKeyDown={(e) => e.key === "Escape" && (e.target as HTMLTextAreaElement).blur()}
          />
        )}
      </div>
      <p className="text-xs text-slate-500">{readOnly ? tr("hubs.board.viewOnlyHint") : tr("hubs.board.hint")}</p>
    </div>
  );
}
