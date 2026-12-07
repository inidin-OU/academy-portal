import type {
  DiagramColor,
  DiagramDoc,
  DiagramEdgeKind,
  DiagramLink,
  DiagramRules,
  DiagramShape,
  DiagramStatus,
} from "@academy/contracts";
import type { useI18n } from "@/lib/i18n";

/** What the editors keep about a node besides where it sits. */
export type ShapeData = {
  label: string;
  shape: DiagramShape;
  color: DiagramColor;
  icon: string | null;
  prio: number;
  status: DiagramStatus;
  tags: string[];
  note: string;
  cost: number | null;
  formula: string | null;
  budget: number | null;
  /** The Kanban column the card is in. */
  column: string | null;
  links: DiagramLink[];
  files: string[];
};

export const PRIO = ["none", "low", "medium", "high"] as const;
export const ALL_RULES: DiagramRules = { formulas: true, budget: true, priority: true, done: true };
export const BLANK: Omit<ShapeData, "label" | "shape" | "color"> = {
  icon: null,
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
};
export const uid = () => crypto.randomUUID().slice(0, 13);

/** Shapes that lie behind the rest as a background (Venn circles, funnel bands, matrix fields, an axis). */
export const BACKDROP = new Set<DiagramShape>(["zone", "ring", "band", "line"]);

// Documents saved before a field existed lack it: they get its default.
export const dataOf = (n: DiagramDoc["nodes"][number]): ShapeData => ({
  label: n.label,
  shape: n.shape,
  color: n.color,
  icon: n.icon ?? null,
  prio: n.prio ?? 0,
  status: n.status ?? "open",
  tags: n.tags ?? [],
  note: n.note ?? "",
  cost: n.cost ?? null,
  formula: n.formula ?? null,
  budget: n.budget ?? null,
  column: n.column ?? null,
  links: n.links ?? [],
  files: n.files ?? [],
});

export type Relation = { edgeId: string; other: string; word: string; kind: DiagramEdgeKind };

/** Everything a node is connected to, worded from its side. */
export function relationsOf(
  id: string,
  edges: { id: string; source: string; target: string; kind: DiagramEdgeKind }[],
  t: ReturnType<typeof useI18n>["t"],
): Relation[] {
  return edges.flatMap((e) => {
    const out = e.source === id;
    if (!out && e.target !== id) return [];
    const word =
      e.kind === "branch"
        ? out
          ? t("diagrams.panel.above")
          : t("diagrams.panel.under")
        : e.kind === "dependency"
          ? out
            ? t("diagrams.panel.dependsOn")
            : t("diagrams.panel.neededBy")
          : out
            ? t("diagrams.panel.leadsTo")
            : t("diagrams.panel.comesFrom");
    return [{ edgeId: e.id, other: out ? e.target : e.source, word, kind: e.kind }];
  });
}
