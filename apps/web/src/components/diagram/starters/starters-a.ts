/** The small examples the templates open with: kanban, fishbone, timeline, funnel, matrix, venn, onion. */
import type { DiagramDocInput } from "@academy/contracts";
import { at, line, type T } from "./common";

/** The kanban template's example. */
export function kanbanStarter(t: T): DiagramDocInput {
  const columns = [
    { id: "ideas", title: t("diagrams.starter.colIdeas"), limit: null },
    { id: "doing", title: t("diagrams.starter.colDoing"), limit: 3 },
    { id: "review", title: t("diagrams.starter.colReview"), limit: null },
    { id: "done", title: t("diagrams.starter.colDone"), limit: null },
  ];
  const cards = (["ideas", "ideas", "doing", "doing", "review"] as const).map((column, i) =>
    at({
      id: `k${i + 1}`,
      label: t("diagrams.starter.task", { n: i + 1 }),
      cx: 130,
      cy: 40,
      w: 260,
      h: 80,
      shape: "round",
      color: "white",
      column,
      prio: i === 2 ? 3 : 0,
      status: column === "ideas" ? "open" : "doing",
    }),
  );
  return { nodes: cards, edges: [line("w1", "k4", "k3", "dependency")], columns };
}

/** The fishbone template's example. */
export function fishboneStarter(t: T): DiagramDocInput {
  const cats = (["people", "method", "material", "machine", "environment", "measurement"] as const).map((key, i) =>
    at({
      id: key,
      label: t(`diagrams.starter.${key}`),
      cx: 220 + (i % 3) * 300,
      cy: i < 3 ? 80 : 520,
      w: 160,
      h: 42,
      shape: "pill",
      color: "navySoft",
    }),
  );
  const causes = cats.flatMap((c, i) =>
    [0, 1].map((j) =>
      at({
        id: `${c.id}-${j}`,
        label: t("diagrams.starter.cause", { n: i * 2 + j + 1 }),
        cx: c.x + 80 + 60 + j * 40,
        cy: i < 3 ? 150 + j * 60 : 450 - j * 60,
        w: 150,
        h: 32,
        shape: "text",
        color: "white",
      }),
    ),
  );
  return {
    nodes: [
      at({ id: "spine", label: "", cx: 540, cy: 300, w: 900, h: 24, shape: "line", color: "navy" }),
      at({
        id: "head",
        label: t("diagrams.starter.problem"),
        cx: 1110,
        cy: 300,
        w: 220,
        h: 100,
        shape: "rect",
        color: "rose",
        icon: "alert",
      }),
      ...cats,
      ...causes,
    ],
    edges: [
      ...cats.map((c) => line(`e-${c.id}`, c.id, "head", "branch")),
      ...causes.map((n) => line(`e-${n.id}`, n.id.split("-")[0]!, n.id, "branch")),
    ],
  };
}

/** The timeline template's example. */
export function timelineStarter(t: T, locale: string): DiagramDocInput {
  const step = 1160 / 12,
    x = (month: number) => 60 + month * step;
  const months = Array.from({ length: 12 }, (_, m) =>
    new Intl.DateTimeFormat(locale, { month: "short", timeZone: "UTC" }).format(new Date(Date.UTC(2000, m, 15))),
  );
  const phases = (
    [
      [0, 3, 0, "tealSoft"],
      [3, 6, 0, "navySoft"],
      [6, 10, 0, "amber"],
      [4, 8, 1, "violet"],
      [10, 12, 0, "slate"],
    ] as const
  ).map(([from, to, lane, color], i) =>
    at({
      id: `ph${i + 1}`,
      label: t("diagrams.starter.phase", { n: i + 1 }),
      cx: (x(from) + x(to)) / 2,
      cy: 180 + lane * 44,
      w: x(to) - x(from) - 6,
      h: 34,
      shape: "pill",
      color,
    }),
  );
  const stones = [0.5, 3, 6, 9.5].map((m, i) =>
    at({
      id: `ms${i + 1}`,
      label: t("diagrams.starter.milestone", { n: i + 1 }),
      cx: x(m),
      cy: 324,
      shape: "milestone",
      color: "navy",
    }),
  );
  return {
    nodes: [
      at({
        id: "axis",
        // zone: viewer – a sample timeline's label: next year in the browser's calendar is good enough.
        label: String(new Date().getFullYear() + 1),
        cx: 640,
        cy: 300,
        w: 1170,
        h: 24,
        shape: "line",
        color: "navy",
      }),
      ...months.map((label, m) =>
        at({ id: `m${m + 1}`, label, cx: x(m + 0.5), cy: 268, w: 90, h: 26, shape: "text", color: "white" }),
      ),
      ...phases,
      ...stones,
    ],
    edges: [line("d1", "ms3", "ms2", "dependency")],
  };
}

/** The funnel template's example. */
export function funnelStarter(t: T): DiagramDocInput {
  const colors = ["navy", "teal", "navySoft", "tealSoft"] as const;
  return {
    nodes: colors.map((color, i) =>
      at({
        id: `st${i + 1}`,
        label: t("diagrams.starter.stage", { n: i + 1 }),
        cx: 450,
        cy: 105 + i * 100,
        w: 700 - i * 140,
        h: 92,
        shape: "band",
        color,
      }),
    ),
    edges: [],
  };
}

/** The matrix template's example. */
export function matrixStarter(t: T): DiagramDocInput {
  const fields = (
    [
      ["quick", 0, 0, "tealSoft"],
      ["big", 1, 0, "navySoft"],
      ["fill", 0, 1, "slate"],
      ["later", 1, 1, "rose"],
    ] as const
  ).map(([key, col, row, color]) =>
    at({
      id: key,
      label: t(`diagrams.starter.${key}`),
      cx: 290 + col * 380,
      cy: 190 + row * 260,
      w: 380,
      h: 260,
      shape: "zone",
      color,
    }),
  );
  return {
    nodes: [
      ...fields,
      at({
        id: "impact",
        label: t("diagrams.starter.impact"),
        cx: 160,
        cy: 36,
        w: 160,
        h: 30,
        shape: "text",
        color: "white",
      }),
      at({
        id: "effort",
        label: t("diagrams.starter.effort"),
        cx: 480,
        cy: 352 + 260,
        w: 160,
        h: 30,
        shape: "text",
        color: "white",
      }),
      ...[
        [230, 180],
        [600, 220],
        [260, 430],
      ].map(([cx, cy], i) =>
        at({
          id: `i${i + 1}`,
          label: t("diagrams.starter.idea", { n: i + 1 }),
          cx: cx!,
          cy: cy!,
          w: 150,
          h: 80,
          shape: "sticky",
          color: "sticky",
        }),
      ),
    ],
    edges: [],
  };
}

/** The venn template's example. */
export function vennStarter(t: T): DiagramDocInput {
  return {
    nodes: [
      ...(
        [
          [330, 250, "navySoft"],
          [530, 250, "tealSoft"],
          [430, 420, "amber"],
        ] as const
      ).map(([cx, cy, color], i) =>
        at({
          id: `a${i + 1}`,
          label: t("diagrams.starter.area", { n: i + 1 }),
          cx,
          cy,
          w: 320,
          h: 320,
          shape: "ring",
          color,
        }),
      ),
      at({
        id: "all",
        label: t("diagrams.starter.overlap"),
        cx: 430,
        cy: 315,
        w: 130,
        h: 30,
        shape: "text",
        color: "white",
      }),
    ],
    edges: [],
  };
}

/** The onion template's example. */
export function onionStarter(t: T): DiagramDocInput {
  return {
    nodes: [
      ...[600, 440, 280].map((size, i) =>
        at({
          id: `l${3 - i}`,
          label: t("diagrams.starter.layer", { n: 3 - i }),
          cx: 400,
          cy: 330,
          w: size,
          h: size,
          shape: "ring",
          color: (["navySoft", "tealSoft", "violet"] as const)[i]!,
        }),
      ),
      at({
        id: "core",
        label: t("diagrams.starter.core"),
        cx: 400,
        cy: 330,
        w: 130,
        h: 130,
        shape: "ellipse",
        color: "navy",
      }),
    ],
    edges: [],
  };
}
