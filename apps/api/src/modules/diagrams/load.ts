import type postgres from "postgres";
import {
  diagramTotals,
  type Diagram,
  type DiagramContent,
  type DiagramDoc,
  type DiagramFile,
  type DiagramLinkKind,
  type DiagramSummary,
  type DiagramType,
  type DiagramUse,
} from "@academy/contracts";
import type { Tx } from "../../db/client.js";

/** A diagram as the database holds it, with the name of whoever made it; `doc` only when asked for. */
export interface DiagramRow {
  id: string;
  title: string;
  type: DiagramType;
  nodeCount: number;
  totalCost: number | null;
  totalBudget: number | null;
  createdByName: string | null;
  updatedAt: Date;
  doc?: DiagramDoc;
}
type Row = DiagramRow;

/** A file attached to a diagram's node. */
export interface FileRow {
  aiGenerated?: boolean;
  id: string;
  filename: string;
  contentType: string;
  sizeBytes: string;
  storageKey: string;
  createdAt: Date;
}

/** The select of diagram rows, with the document when `withDoc`; a `where` or `order by` follows it. */
export const SELECT = (tx: Tx, withDoc: boolean) => tx`
  select d.id, d.title, d.type, u.name as created_by_name, d.updated_at,
    jsonb_array_length(d.doc -> 'nodes') as node_count, d.total_cost, d.total_budget
    ${withDoc ? tx`, d.doc` : tx``}
  from diagrams d left join users u on u.id = d.created_by
`;

/** A diagram in a list: its kind, size, sums and the course items that show it. */
export const toSummary = (r: Row, usedIn: DiagramUse[] = []): DiagramSummary => ({
  id: r.id,
  title: r.title,
  type: r.type,
  nodeCount: r.nodeCount,
  cost: r.totalCost,
  budget: r.totalBudget,
  createdBy: r.createdByName,
  updatedAt: r.updatedAt.toISOString(),
  usedIn,
});
/** A file of a diagram as viewers get it. */
export const toFile = (f: FileRow): DiagramFile => ({
  id: f.id,
  filename: f.filename,
  contentType: f.contentType,
  sizeBytes: Number(f.sizeBytes),
  createdAt: f.createdAt.toISOString(),
  ...(f.aiGenerated ? { aiGenerated: true } : {}),
});
/** The document of a new diagram. */
export const EMPTY_DIAGRAM: DiagramDoc = {
  nodes: [],
  edges: [],
  rules: { formulas: true, budget: true, priority: true, done: true },
  columns: [],
};
/** A document as the database stores it. */
export const diagramJson = (tx: Tx, doc: DiagramDoc) => tx.json(doc as unknown as postgres.JSONValue);
/** A document's cost and budget, as the diagram row keeps them. */
export const diagramSums = (doc: DiagramDoc) => diagramTotals(doc, doc.rules.formulas);

/** The organisation's content of each kind that a node can point to, by title; `ids` narrows it down. */
export async function content(tx: Tx, ids?: Map<DiagramLinkKind, string[]>): Promise<DiagramContent[]> {
  const only = (kind: DiagramLinkKind) => {
    if (!ids) return tx``;
    const list = ids.get(kind) ?? [];
    return list.length ? tx`and id in ${tx(list)}` : tx`and false`;
  };
  const rows = await tx<DiagramContent[]>`
    select 'course' as kind, id, title from courses where status <> 'archived' ${only("course")}
    union all
    select 'video', id, coalesce(nullif(title, ''), original_filename) from video_assets where status = 'ready' ${only("video")}
    union all
    select 'whiteboard', id, title from whiteboards where true ${only("whiteboard")}
    union all
    select 'presentation', id, title from presentations where true ${only("presentation")}
    order by 3
    limit 2000
  `;
  return rows.map((r) => ({ kind: r.kind, id: r.id, title: r.title }));
}

/** The content named by a document's nodes, as far as it still exists (other organisations' never does). */
function linkedIds(doc: DiagramDoc): Map<DiagramLinkKind, string[]> {
  const ids = new Map<DiagramLinkKind, string[]>();
  for (const n of doc.nodes)
    for (const l of n.links ?? []) ids.set(l.kind, [...new Set([...(ids.get(l.kind) ?? []), l.id])]);
  return ids;
}

/** One diagram of the organisation (with its document unless `withDoc` is false), or undefined. */
export const load = async (tx: Tx, id: string, withDoc = true) => {
  const [r] = await tx<Row[]>`${SELECT(tx, withDoc)} where d.id = ${id}`;
  return r;
};
/** A diagram as viewers get it: its document, the content it links to and its files. */
export const view = async (tx: Tx, r: Row, usedIn: DiagramUse[]): Promise<Diagram> => {
  const doc = r.doc ?? EMPTY_DIAGRAM;
  const files = await tx<FileRow[]>`select * from diagram_files where diagram_id = ${r.id} order by created_at`;
  return { ...toSummary(r, usedIn), doc, linked: await content(tx, linkedIds(doc)), files: files.map(toFile) };
};

/** A diagram as viewers get it (without the courses that show it), for those who see it some other way: on a live session's stage. */
export async function loadDiagram(tx: Tx, id: string): Promise<Diagram | null> {
  const r = await load(tx, id);
  return r ? view(tx, r, []) : null;
}
