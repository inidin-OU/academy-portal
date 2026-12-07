/** The editor's flow model: nodes and lines as React Flow holds them, the document they make, the contexts the views read, and the stops of a presentation. */

import { createContext } from "react";
import { MarkerType, type Edge, type Node } from "@xyflow/react";
import {
  type DiagramContent,
  type DiagramDoc,
  type DiagramEdgeKind,
  type DiagramRules,
  type DiagramShape,
  type DiagramType,
  type NodeValue,
} from "@academy/contracts";
import { PATH, SIZE, type IconName } from "../look";
import { ALL_RULES, BACKDROP, dataOf, type ShapeData } from "../model";

export type ShapeNode = Node<ShapeData, "shape">;
export type LineData = { kind: DiagramEdgeKind; label: string };
export type LineEdge = Edge<LineData, "line">;

export const TEAL = "#0e8c88";
export const ARROW = { type: MarkerType.ArrowClosed, color: "#5a6a84", width: 18, height: 18 };
export const DEPENDS = { type: MarkerType.ArrowClosed, color: TEAL, width: 18, height: 18 };
export const marker = (kind: DiagramEdgeKind) =>
  kind === "arrow" ? ARROW : kind === "dependency" ? DEPENDS : undefined;
/** What the library hands over when something is dragged onto the canvas. */
export const DRAG_TYPE = "application/x-academy-diagram";
export type Dragged = { shape: DiagramShape } | { icon: IconName } | { content: DiagramContent };
/** Backgrounds lie under the lines and the other nodes. */
export const layer = (shape: DiagramShape) => (BACKDROP.has(shape) ? -1 : 0);

export const toNode = (n: DiagramDoc["nodes"][number]): ShapeNode => ({
  id: n.id,
  type: "shape",
  position: { x: n.x, y: n.y },
  width: n.w,
  height: n.h,
  zIndex: layer(n.shape),
  data: dataOf(n),
});
export const toEdge = (e: DiagramDoc["edges"][number]): LineEdge => ({
  id: e.id,
  source: e.source,
  target: e.target,
  type: "line",
  data: { kind: e.kind, label: e.label ?? "" },
  markerEnd: marker(e.kind),
});
export const size = (v: number | undefined, fallback: number) => Math.max(20, Math.round(v ?? fallback));
export const toDoc = (nodes: ShapeNode[], edges: LineEdge[], rules: DiagramRules): DiagramDoc => ({
  nodes: nodes.map((n) => ({
    id: n.id,
    label: n.data.label,
    x: Math.round(n.position.x),
    y: Math.round(n.position.y),
    w: size(n.width ?? n.measured?.width, SIZE[n.data.shape][0]),
    h: size(n.height ?? n.measured?.height, SIZE[n.data.shape][1]),
    shape: n.data.shape,
    color: n.data.color,
    icon: n.data.icon,
    prio: n.data.prio,
    status: n.data.status,
    tags: n.data.tags,
    note: n.data.note,
    cost: n.data.cost,
    formula: n.data.formula,
    budget: n.data.budget,
    column: null,
    links: n.data.links,
    files: n.data.files,
  })),
  edges: edges.map((e) => ({
    id: e.id,
    source: e.source,
    target: e.target,
    kind: e.data?.kind ?? "arrow",
    label: e.data?.label ?? "",
  })),
  rules,
  columns: [],
});

export const PathStyle = createContext<(typeof PATH)[DiagramType]>("bezier");
/** What every node needs to show beyond its own data: the worked-out values and the SmartRules. */
export const Live = createContext<{
  values: Map<string, NodeValue>;
  rules: DiagramRules;
  money: (n: number) => string;
  readOnly: boolean;
}>({ values: new Map(), rules: ALL_RULES, money: String, readOnly: false });

export type EditorProps = {
  doc: DiagramDoc;
  type: DiagramType;
  /** Name for exported pictures. */
  title: string;
  onChange?: (doc: DiagramDoc) => void;
  /** Learners: look at it, open the info of a node, download its files; change nothing. */
  readOnly?: boolean;
  /**
   * On a live session's stage: the view goes to the presenter's step (as when presenting here, but
   * without full screen). With `onStep` (the one presenting), the steps are moved from here.
   */
  follow?: { step: number; onStep?: (step: number) => void };
  /** Off for a diagram on a creative canvas, which is small and placed by the canvas itself. */
  overview?: boolean;
};

/**
 * The stops of a presentation: first the whole diagram, then each branch of its top node (or each
 * top node with everything under it), in the order they were made.
 */
export function stopsOf(nodes: ShapeNode[], edges: LineEdge[]): (string[] | null)[] {
  const below = new Map<string, string[]>();
  for (const e of edges) if (e.data?.kind === "branch") below.set(e.source, [...(below.get(e.source) ?? []), e.target]);
  const under = new Set(edges.filter((e) => e.data?.kind === "branch").map((e) => e.target));
  const tops = nodes.filter((n) => !under.has(n.id) && !BACKDROP.has(n.data.shape));
  const subtree = (id: string) => {
    const seen = new Set<string>([id]);
    for (const at of seen) for (const c of below.get(at) ?? []) seen.add(c);
    return [...seen];
  };
  const parts =
    tops.length === 1
      ? (below.get(tops[0]!.id) ?? []).map((c) => [tops[0]!.id, ...subtree(c)])
      : tops.map((n) => subtree(n.id));
  return [null, ...parts.filter((p) => p.length > 1 || tops.length > 1)];
}
