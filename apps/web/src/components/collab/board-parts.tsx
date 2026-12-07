// The shared whiteboard's parts: its sizes, tools and colours, and plain render functions for the toolbar, the
// connectors, one item and the others' cursors.
import type { PointerEvent as ReactPointerEvent } from "react";
import type { BoardItem } from "@academy/contracts";
import type { useI18n } from "@/lib/i18n";
import type { Peer } from "./use-collab";

/** The texts of the person's language. */
type T = ReturnType<typeof useI18n>["t"];

/** The board's size in its own units. */
export const W = 2400;
/** The board's height in its own units. */
export const H = 1600;
/** What a click on the board makes or does. */
export type Tool = "select" | "note" | "rect" | "ellipse" | "arrow";

/** Sticky-note colours: light fills that keep dark text readable. */
export const NOTE_COLORS = ["#fef08a", "#bbf7d0", "#bfdbfe", "#fbcfe8", "#fed7aa"];
const COLOR_NAMES: Record<string, "yellow" | "green" | "blue" | "pink" | "orange"> = {
  "#fef08a": "yellow",
  "#bbf7d0": "green",
  "#bfdbfe": "blue",
  "#fbcfe8": "pink",
  "#fed7aa": "orange",
};

/** The tools with their keyboard shortcuts. */
export const tools: { id: Tool; key: string }[] = [
  { id: "select", key: "v" },
  { id: "note", key: "n" },
  { id: "rect", key: "r" },
  { id: "ellipse", key: "o" },
  { id: "arrow", key: "a" },
];

/** A short new item id. */
export const newId = () => (crypto.randomUUID?.() ?? Math.random().toString(36).slice(2)).slice(0, 12);
/** The centre of an item. */
export const center = (i: BoardItem) => ({ x: i.x + i.w / 2, y: i.y + i.h / 2 });

/** Where a line from an item's centre towards a point leaves the item's box. */
function edgePoint(i: BoardItem, toward: { x: number; y: number }) {
  const c = center(i);
  const dx = toward.x - c.x;
  const dy = toward.y - c.y;
  if (!dx && !dy) return c;
  const s = Math.min(Math.abs(i.w / 2 / (dx || 1e-9)), Math.abs(i.h / 2 / (dy || 1e-9)));
  return { x: c.x + dx * s, y: c.y + dy * s };
}

/** What the toolbar shows and does. */
export interface ToolbarOf {
  tool: Tool;
  color: string;
  selected: string | null;
  arrowFrom: string | null;
  pickTool: (tool: Tool) => void;
  pickColor: (color: string) => void;
  removeSelected: () => void;
}

/** The toolbar: the tools, the note colours, deleting the selection and what an arrow needs next. */
export function toolbarElement(
  tr: T,
  { tool, color, selected, arrowFrom, pickTool, pickColor, removeSelected }: ToolbarOf,
) {
  return (
    <div className="flex flex-wrap items-center gap-2" role="toolbar" aria-label={tr("hubs.board.toolbar")}>
      {tools.map((t) => (
        <button
          key={t.id}
          type="button"
          aria-pressed={tool === t.id}
          title={tr("hubs.board.toolTitle", { tool: tr(`hubs.board.tools.${t.id}`), key: t.key.toUpperCase() })}
          onClick={() => pickTool(t.id)}
          className={`rounded-md border px-2.5 py-1 text-sm ${
            tool === t.id
              ? "border-brand-500 bg-brand-50 text-brand-700 dark:bg-brand-700/20 dark:text-brand-100"
              : "border-slate-200 dark:border-slate-700"
          }`}
        >
          {tr(`hubs.board.tools.${t.id}`)}
        </button>
      ))}
      <span className="mx-1 h-5 w-px bg-slate-200 dark:bg-slate-700" aria-hidden />
      {NOTE_COLORS.map((c) => (
        <button
          key={c}
          type="button"
          aria-label={tr("hubs.board.noteColor", { color: tr(`hubs.board.colors.${COLOR_NAMES[c] ?? "yellow"}`) })}
          title={tr(`hubs.board.colors.${COLOR_NAMES[c] ?? "yellow"}`)}
          aria-pressed={color === c}
          onClick={() => pickColor(c)}
          className={`size-6 rounded-full border ${color === c ? "ring-2 ring-brand-500 ring-offset-1" : "border-slate-300"}`}
          style={{ background: c }}
        />
      ))}
      {selected && (
        <button
          type="button"
          className="ml-auto rounded-md px-2.5 py-1 text-sm text-red-700 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950"
          onClick={removeSelected}
        >
          {tr("common.delete")}
        </button>
      )}
      {tool === "arrow" && (
        <span className="text-xs text-slate-500">
          {arrowFrom ? tr("hubs.board.arrowSecond") : tr("hubs.board.arrowFirst")}
        </span>
      )}
    </div>
  );
}

/** What the board's items are drawn with: the items, the selection and the item's pointer handler. */
export interface ItemsOf {
  snapshot: Record<string, BoardItem>;
  selected: string | null;
  editing: string | null;
  arrowFrom: string | null;
  readOnly: boolean;
  onItemDown: (e: ReactPointerEvent, id: string, resize?: boolean) => void;
  setEditing: (id: string) => void;
}

/** The connectors between items, from edge to edge. */
export function arrowsElement(arrows: [string, BoardItem][], { snapshot, selected, onItemDown }: ItemsOf) {
  return arrows.map(([id, a]) => {
    const from = snapshot[a.from!];
    const to = snapshot[a.to!];
    if (!from || !to) return null;
    const p1 = edgePoint(from, center(to));
    const p2 = edgePoint(to, center(from));
    return (
      <g key={id} onPointerDown={(e) => onItemDown(e, id)} className="cursor-pointer">
        <line x1={p1.x} y1={p1.y} x2={p2.x} y2={p2.y} stroke="transparent" strokeWidth={16} />
        <line
          x1={p1.x}
          y1={p1.y}
          x2={p2.x}
          y2={p2.y}
          className={selected === id ? "stroke-brand-500" : "stroke-slate-500"}
          strokeWidth={2.5}
          markerEnd="url(#arrowhead)"
        />
      </g>
    );
  });
}

/** One item: its shape, its text, and while selected its frame and resize handle. */
export function shapeElement(tr: T, [id, i]: [string, BoardItem], o: ItemsOf) {
  const { selected, editing, arrowFrom, readOnly, onItemDown, setEditing } = o;
  return (
    <g
      key={id}
      data-testid={`board-item-${i.type}`}
      onPointerDown={(e) => onItemDown(e, id)}
      onDoubleClick={() => !readOnly && setEditing(id)}
      className={readOnly ? "" : "cursor-move"}
    >
      {i.type === "ellipse" ? (
        <ellipse
          cx={i.x + i.w / 2}
          cy={i.y + i.h / 2}
          rx={i.w / 2}
          ry={i.h / 2}
          className="fill-white stroke-slate-400 dark:fill-slate-800"
          strokeWidth={2}
        />
      ) : (
        <rect
          x={i.x}
          y={i.y}
          width={i.w}
          height={i.h}
          rx={i.type === "note" ? 4 : 8}
          fill={i.type === "note" ? i.color : undefined}
          className={i.type === "note" ? "drop-shadow-sm" : "fill-white stroke-slate-400 dark:fill-slate-800"}
          strokeWidth={i.type === "note" ? 0 : 2}
        />
      )}
      <foreignObject
        x={i.x + 8}
        y={i.y + 8}
        width={Math.max(0, i.w - 16)}
        height={Math.max(0, i.h - 16)}
        pointerEvents="none"
      >
        <div
          className={`h-full overflow-hidden text-[15px] leading-snug break-words whitespace-pre-wrap ${
            i.type === "note"
              ? "text-slate-900"
              : "flex items-center justify-center text-center text-slate-800 dark:text-slate-100"
          }`}
        >
          {editing === id ? "" : i.text}
        </div>
      </foreignObject>
      {selected === id && (
        <>
          <rect
            x={i.x - 3}
            y={i.y - 3}
            width={i.w + 6}
            height={i.h + 6}
            fill="none"
            className="stroke-brand-500"
            strokeWidth={2}
            strokeDasharray="6 4"
            rx={6}
          />
          {!readOnly && (
            <rect
              x={i.x + i.w - 7}
              y={i.y + i.h - 7}
              width={14}
              height={14}
              className="cursor-nwse-resize fill-white stroke-brand-500"
              strokeWidth={2}
              onPointerDown={(e) => onItemDown(e, id, true)}
              aria-label={tr("hubs.board.resize")}
            />
          )}
        </>
      )}
      {arrowFrom === id && (
        <rect
          x={i.x - 4}
          y={i.y - 4}
          width={i.w + 8}
          height={i.h + 8}
          fill="none"
          className="stroke-emerald-500"
          strokeWidth={3}
          rx={6}
        />
      )}
    </g>
  );
}

/** The others' cursors with their names. */
export function cursorsElement(peers: Peer[]) {
  return peers.map(
    (p) =>
      p.cursor && (
        <g
          key={p.clientId}
          transform={`translate(${p.cursor.x} ${p.cursor.y})`}
          pointerEvents="none"
          data-testid="remote-cursor"
        >
          <path d="M0,0 L0,22 L6,16 L11,26 L15,24 L10,14 L18,14 z" fill={p.color} stroke="white" strokeWidth={1.5} />
          <rect x={18} y={20} rx={4} height={22} width={p.name.length * 8 + 14} fill={p.color} />
          <text x={25} y={35} className="fill-white text-[13px] font-medium">
            {p.name}
          </text>
        </g>
      ),
  );
}
