import { z } from "zod";
import type { PresentationUse } from "./presentations";

/**
 * Diagrams (Unterrichten → Diagramme): mind maps, flowcharts, org charts and concept maps. Unlike a
 * whiteboard, a diagram is made of typed nodes and the lines between them, so a node can later carry
 * more than its words (priority, costs, linked course content).
 */
export const diagramTypes = [
  "mindmap",
  "flow",
  "org",
  "concept",
  "kanban",
  "fishbone",
  "timeline",
  "funnel",
  "matrix",
  "venn",
  "onion",
  "tags",
] as const;
export type DiagramType = (typeof diagramTypes)[number];

/** `zone`, `ring`, `band` and `line` lie behind the other nodes: matrix fields, Venn and onion circles, funnel stages, an axis or spine. */
export const diagramShapes = [
  "round",
  "rect",
  "pill",
  "ellipse",
  "diamond",
  "sticky",
  "text",
  "milestone",
  "zone",
  "ring",
  "band",
  "line",
] as const;
export type DiagramShape = (typeof diagramShapes)[number];

export const diagramColors = [
  "white",
  "navy",
  "teal",
  "navySoft",
  "tealSoft",
  "amber",
  "rose",
  "violet",
  "slate",
  "sticky",
] as const;
export type DiagramColor = (typeof diagramColors)[number];

/**
 * `branch`: the line from a node to one under it (mind map, org chart); `arrow`: a directed link,
 * optionally named; `dependency`: the source depends on the target (needs it done first).
 */
export const diagramEdgeKinds = ["branch", "arrow", "dependency"] as const;
export type DiagramEdgeKind = (typeof diagramEdgeKinds)[number];

export const diagramStatuses = ["open", "doing", "done"] as const;
export type DiagramStatus = (typeof diagramStatuses)[number];

const ref = z.string().min(1).max(64);

/** Academy content a node can point to. */
export const diagramLinkKinds = ["course", "video", "whiteboard", "presentation"] as const;
export type DiagramLinkKind = (typeof diagramLinkKinds)[number];
export const DiagramLink = z.object({ kind: z.enum(diagramLinkKinds), id: z.uuid() });
export type DiagramLink = z.infer<typeof DiagramLink>;

export const DiagramNode = z.object({
  id: ref,
  label: z.string().max(500),
  /** Top-left corner and size on the canvas, in px. */
  x: z.number().min(-100_000).max(100_000),
  y: z.number().min(-100_000).max(100_000),
  w: z.number().min(20).max(2000),
  h: z.number().min(20).max(2000),
  shape: z.enum(diagramShapes),
  color: z.enum(diagramColors),
  /** One of the editor's icon names; unknown names show no icon. */
  icon: z.string().max(40).nullable().default(null),
  /** 0 none, 1 low, 2 medium, 3 high. */
  prio: z.number().int().min(0).max(3).default(0),
  status: z.enum(diagramStatuses).default("open"),
  tags: z.array(z.string().trim().min(1).max(40)).max(20).default([]),
  note: z.string().max(5000).default(""),
  /** The node's own costs; with a formula the node shows the formula's result instead (diagram-formulas). */
  cost: z.number().min(-1e9).max(1e9).nullable().default(null),
  formula: z.string().trim().max(200).nullable().default(null),
  budget: z.number().min(0).max(1e9).nullable().default(null),
  /** On a Kanban board: the column the card is in; cards keep the order of `nodes`. */
  column: ref.nullable().default(null),
  /** Courses, Studio recordings, whiteboards and presentations of the organisation; titles are looked up when read. */
  links: z.array(DiagramLink).max(10).default([]),
  /** Files attached to the diagram (DiagramFile ids) that this node carries. */
  files: z.array(z.uuid()).max(20).default([]),
});
export type DiagramNode = z.infer<typeof DiagramNode>;

export const DiagramEdge = z.object({
  id: ref,
  source: ref,
  target: ref,
  kind: z.enum(diagramEdgeKinds),
  label: z.string().max(100).default(""),
});
export type DiagramEdge = z.infer<typeof DiagramEdge>;

/** The diagram's SmartRules: switches for what the editor works out and marks by itself. */
export const DiagramRules = z.object({
  /** Nodes with a formula take their value from it. */
  formulas: z.boolean().default(true),
  /** A node whose value is above its budget is marked red. */
  budget: z.boolean().default(true),
  /** Priorities show as flags on the nodes. */
  priority: z.boolean().default(true),
  /** Done nodes turn green. */
  done: z.boolean().default(true),
});
export type DiagramRules = z.infer<typeof DiagramRules>;

export const DiagramColumn = z.object({
  id: ref,
  title: z.string().trim().min(1).max(60),
  /** Most cards the column should hold (WIP limit). */
  limit: z.number().int().min(1).max(99).nullable().default(null),
});
export type DiagramColumn = z.infer<typeof DiagramColumn>;

export const DiagramDoc = z
  .object({
    nodes: z.array(DiagramNode).max(2000),
    edges: z.array(DiagramEdge).max(4000),
    rules: DiagramRules.prefault({}),
    /** A Kanban board's columns, left to right. */
    columns: z.array(DiagramColumn).max(12).default([]),
  })
  .superRefine((doc, ctx) => {
    const ids = new Set<string>();
    doc.nodes.forEach((n, i) => {
      if (ids.has(n.id)) ctx.addIssue({ code: "custom", path: ["nodes", i, "id"], message: "duplicate node id" });
      ids.add(n.id);
    });
    const columns = new Set(doc.columns.map((c) => c.id));
    if (columns.size !== doc.columns.length)
      ctx.addIssue({ code: "custom", path: ["columns"], message: "duplicate column id" });
    doc.nodes.forEach((n, i) => {
      if (n.column !== null && !columns.has(n.column))
        ctx.addIssue({
          code: "custom",
          path: ["nodes", i, "column"],
          message: "card must be in a column of the board",
        });
    });
    doc.edges.forEach((e, i) => {
      if (!ids.has(e.source) || !ids.has(e.target))
        ctx.addIssue({ code: "custom", path: ["edges", i], message: "edge must connect two nodes of the diagram" });
    });
  });
export type DiagramDoc = z.infer<typeof DiagramDoc>;
/** A document as sent: fields with a default may be left out. */
export type DiagramDocInput = z.input<typeof DiagramDoc>;

const title = z.string().trim().min(1).max(200);

/** A new diagram, empty or filled from a template. */
export const CreateDiagramRequest = z.object({
  title,
  type: z.enum(diagramTypes),
  doc: DiagramDoc.optional(),
});
export type CreateDiagramRequest = z.input<typeof CreateDiagramRequest>;

export const UpdateDiagramRequest = z.object({
  title: title.optional(),
  doc: DiagramDoc.optional(),
});
export type UpdateDiagramRequest = z.input<typeof UpdateDiagramRequest>;

export interface DiagramSummary {
  id: string;
  title: string;
  type: DiagramType;
  nodeCount: number;
  /** The top nodes' values and budgets added up (diagramTotals); null without any. */
  cost: number | null;
  budget: number | null;
  createdBy: string | null;
  updatedAt: string;
  /** Course items that show the diagram; it can't be deleted while there are any. Empty for learners. */
  usedIn: DiagramUse[];
}

/** A course item that shows a diagram. */
export type DiagramUse = PresentationUse;

/** Content of a diagram item in a course: learners see the diagram as it is now, without changing it. */
export const DiagramItemContent = z.object({ diagramId: z.uuid() });
export type DiagramItemContent = z.infer<typeof DiagramItemContent>;

/** The words in a diagram (node texts, notes, tags, line labels, column names), for search and the AI learning companion. */
export function diagramText(doc: { nodes?: unknown; edges?: unknown; columns?: unknown }): string {
  const list = (v: unknown) => (Array.isArray(v) ? (v as Record<string, unknown>[]) : []);
  const words = [
    ...list(doc.columns).map((c) => c.title),
    ...list(doc.nodes).flatMap((n) => [n.label, n.note, ...(Array.isArray(n.tags) ? n.tags : [])]),
    ...list(doc.edges).map((e) => e.label),
  ];
  return words
    .map((w) => (typeof w === "string" ? w.trim() : ""))
    .filter(Boolean)
    .join("\n");
}

/** A piece of Academy content as a node shows it. */
export interface DiagramContent {
  kind: DiagramLinkKind;
  id: string;
  title: string;
}

export interface DiagramFile {
  id: string;
  filename: string;
  contentType: string;
  sizeBytes: number;
  createdAt: string;
  /** Made by a model: its uploader said so, or its Content Credentials do (ADR 0317). Absent: not known to be. */
  aiGenerated?: boolean;
}

export interface Diagram extends DiagramSummary {
  doc: DiagramDoc;
  /** The content the nodes point to, as far as it still exists. */
  linked: DiagramContent[];
  files: DiagramFile[];
}
