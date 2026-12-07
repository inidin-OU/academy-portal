/** The small examples the templates open with: tags, costs, mindmap, flow, org, concept. */
import type { DiagramDocInput } from "@academy/contracts";
import { at, line, type T } from "./common";

/** The tags template's example. */
export function tagsStarter(t: T): DiagramDocInput {
  const colors = ["navy", "teal", "tealSoft", "navySoft", "amber", "violet", "rose", "slate"] as const;
  let x = 40,
    y = 120;
  const tags = Array.from({ length: 10 }, (_, i) => {
    const w = 150 + (i % 3) * 30;
    if (x + w > 800) [x, y] = [40, y + 70];
    const node = at({
      id: `t${i + 1}`,
      label: t("diagrams.starter.tag", { n: i + 1 }),
      cx: x + w / 2,
      cy: y,
      w,
      h: 46,
      shape: "pill",
      color: colors[i % colors.length]!,
      icon: "tag",
    });
    x += w + 16;
    return node;
  });
  return {
    nodes: [
      at({
        id: "topic",
        label: t("diagrams.starter.topic"),
        cx: 420,
        cy: 40,
        w: 400,
        h: 44,
        shape: "text",
        color: "white",
      }),
      ...tags,
    ],
    edges: [],
  };
}

/** The costs template's example. */
export function costsStarter(t: T): DiagramDocInput {
  const sum = t("diagrams.formula.sum");
  const packages = [150, 420, 690].map((cx, i) =>
    at({
      id: `p${i + 1}`,
      label: t("diagrams.starter.package", { n: i + 1 }),
      cx,
      cy: 220,
      w: 200,
      h: 72,
      shape: "rect",
      color: "navySoft",
      formula: sum,
    }),
  );
  const items = [
    [1800, 2600],
    [4200, 3100],
    [2900, 1500],
  ].flatMap((costs, i) =>
    costs.map((cost, j) =>
      at({
        id: `p${i + 1}-${j + 1}`,
        label: t("diagrams.starter.item", { n: i * 2 + j + 1 }),
        cx: packages[i]!.x + 100 + (j ? 65 : -65),
        cy: 380,
        w: 120,
        h: 68,
        shape: "round",
        color: "white",
        cost,
      }),
    ),
  );
  return {
    nodes: [
      at({
        id: "root",
        label: t("diagrams.starter.project"),
        cx: 420,
        cy: 60,
        w: 240,
        h: 76,
        shape: "rect",
        color: "navy",
        icon: "chart",
        formula: sum,
        budget: 20000,
      }),
      ...packages,
      ...items,
    ],
    edges: [
      ...packages.map((p) => line(`e-${p.id}`, "root", p.id, "branch")),
      ...items.map((n) => line(`e-${n.id}`, n.id.split("-")[0]!, n.id, "branch")),
    ],
  };
}

/** The mindmap template's example. */
export function mindmapStarter(t: T): DiagramDocInput {
  const branches = [
    { id: "a", cx: 700, cy: 120, color: "tealSoft", icon: "target" },
    { id: "b", cx: 700, cy: 380, color: "navySoft", icon: "layers" },
    { id: "c", cx: 140, cy: 120, color: "amber", icon: "calendar" },
    { id: "d", cx: 140, cy: 380, color: "violet", icon: "users" },
  ] as const;
  return {
    nodes: [
      at({
        id: "root",
        label: t("diagrams.starter.topic"),
        cx: 420,
        cy: 250,
        w: 200,
        h: 60,
        shape: "pill",
        color: "navy",
        icon: "bulb",
      }),
      ...branches.map((b, i) => at({ ...b, label: t("diagrams.starter.idea", { n: i + 1 }), shape: "round" })),
    ],
    edges: branches.map((b) => line(`e-${b.id}`, "root", b.id, "branch")),
  };
}

/** The flow template's example. */
export function flowStarter(t: T): DiagramDocInput {
  return {
    nodes: [
      at({ id: "start", label: t("diagrams.starter.start"), cx: 300, cy: 40, shape: "pill", color: "navy" }),
      at({
        id: "s1",
        label: t("diagrams.starter.step", { n: 1 }),
        cx: 300,
        cy: 150,
        shape: "rect",
        color: "white",
      }),
      at({ id: "d", label: t("diagrams.starter.decision"), cx: 300, cy: 290, shape: "diamond", color: "amber" }),
      at({
        id: "s2",
        label: t("diagrams.starter.step", { n: 2 }),
        cx: 300,
        cy: 430,
        shape: "rect",
        color: "white",
      }),
      at({
        id: "s3",
        label: t("diagrams.starter.step", { n: 3 }),
        cx: 620,
        cy: 290,
        shape: "rect",
        color: "white",
      }),
      at({ id: "end", label: t("diagrams.starter.end"), cx: 300, cy: 540, shape: "pill", color: "navy" }),
    ],
    edges: [
      line("e1", "start", "s1", "arrow"),
      line("e2", "s1", "d", "arrow"),
      line("e3", "d", "s2", "arrow", t("diagrams.starter.yes")),
      line("e4", "d", "s3", "arrow", t("diagrams.starter.no")),
      line("e5", "s3", "s1", "arrow"),
      line("e6", "s2", "end", "arrow"),
    ],
  };
}

/** The org template's example. */
export function orgStarter(t: T): DiagramDocInput {
  const teams = [150, 400, 650].map((cx, i) =>
    at({
      id: `t${i + 1}`,
      label: t("diagrams.starter.team", { n: i + 1 }),
      cx,
      cy: 220,
      w: 180,
      h: 56,
      shape: "rect",
      color: "navySoft",
      icon: "users",
    }),
  );
  return {
    nodes: [
      at({
        id: "lead",
        label: t("diagrams.starter.lead"),
        cx: 400,
        cy: 60,
        w: 200,
        h: 56,
        shape: "rect",
        color: "navy",
        icon: "building",
      }),
      ...teams,
    ],
    edges: teams.map((n) => line(`e-${n.id}`, "lead", n.id, "branch")),
  };
}

/** The concept template's example. */
export function conceptStarter(t: T): DiagramDocInput {
  const around = [
    { id: "b", cx: 130, cy: 80, color: "tealSoft" },
    { id: "c", cx: 690, cy: 80, color: "amber" },
    { id: "d", cx: 410, cy: 430, color: "violet" },
  ] as const;
  return {
    nodes: [
      at({
        id: "a",
        label: t("diagrams.starter.concept", { n: 1 }),
        cx: 410,
        cy: 240,
        w: 210,
        h: 80,
        shape: "ellipse",
        color: "navy",
      }),
      ...around.map((n, i) => at({ ...n, label: t("diagrams.starter.concept", { n: i + 2 }), shape: "ellipse" })),
    ],
    edges: around.map((n) => line(`e-${n.id}`, "a", n.id, "arrow", t("diagrams.starter.relates"))),
  };
}
