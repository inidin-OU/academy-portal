/** What the starter diagrams share: the translator's type, a node placed by its centre, and a line. */
import type { DiagramEdge, DiagramEdgeKind, DiagramNode } from "@academy/contracts";
import type { useI18n } from "@/lib/i18n";
import { SIZE } from "../shape-size";

export type T = ReturnType<typeof useI18n>["t"];
export type Place = Pick<DiagramNode, "id" | "label" | "shape" | "color"> &
  Partial<
    Pick<DiagramNode, "icon" | "prio" | "status" | "tags" | "note" | "cost" | "formula" | "budget" | "column">
  > & { cx: number; cy: number; w?: number; h?: number };

/** A node placed by its centre. */
export const at = ({ cx, cy, w, h, icon = null, ...rest }: Place): DiagramNode => {
  const [dw, dh] = SIZE[rest.shape];
  const width = w ?? dw,
    height = h ?? dh;
  return {
    prio: 0,
    status: "open",
    tags: [],
    note: "",
    cost: null,
    formula: null,
    budget: null,
    column: null,
    links: [],
    files: [],
    ...rest,
    icon,
    w: width,
    h: height,
    x: cx - width / 2,
    y: cy - height / 2,
  };
};
export const line = (id: string, source: string, target: string, kind: DiagramEdgeKind, label = ""): DiagramEdge => ({
  id,
  source,
  target,
  kind,
  label,
});

/** The small example each template opens with. */
