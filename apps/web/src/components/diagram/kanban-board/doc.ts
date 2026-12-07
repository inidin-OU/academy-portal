/** The Kanban board's cards and how they are saved as a diagram document. */

import type { DiagramColumn, DiagramDoc, DiagramEdge, DiagramRules } from "@academy/contracts";
import type { ShapeData } from "../model";

/** A card on the board: a diagram node's data, with the column it sits in. */
export type Card = { id: string; data: ShapeData };
/** The drag data type that carries a card's id between columns. */
export const CARD_TYPE = "application/x-academy-card";
const WIDTH = 260,
  HEIGHT = 80;

/** The board as a diagram document, so it saves like the diagram editor. */
export const toDoc = (
  cards: Card[],
  columns: DiagramColumn[],
  edges: DiagramEdge[],
  rules: DiagramRules,
): DiagramDoc => ({
  // Cards keep their order in `nodes`; the position only says roughly where a card sits.
  nodes: cards.map((c, i) => ({
    id: c.id,
    label: c.data.label,
    x:
      Math.max(
        0,
        columns.findIndex((col) => col.id === c.data.column),
      ) *
      (WIDTH + 20),
    y: i * (HEIGHT + 10),
    w: WIDTH,
    h: HEIGHT,
    shape: "round",
    color: c.data.color,
    icon: c.data.icon,
    prio: c.data.prio,
    status: c.data.status,
    tags: c.data.tags,
    note: c.data.note,
    cost: c.data.cost,
    formula: c.data.formula,
    budget: c.data.budget,
    column: c.data.column,
    links: c.data.links,
    files: c.data.files,
  })),
  edges,
  rules,
  columns,
});
