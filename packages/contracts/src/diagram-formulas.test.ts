import { describe, expect, it } from "vitest";
import { diagramTotals, evaluateDiagram, evaluateFormula } from "./diagram-formulas";

const at = { cost: 100, budget: 1000, children: [200, 300, null] };

describe("evaluateFormula", () => {
  it("works out arithmetic, aggregates over the nodes below and the node's own values", () => {
    expect(evaluateFormula("=SUM(children.cost)", at)).toEqual({ value: 500 });
    expect(evaluateFormula("=SUMME(Kinder.Kosten) * 1,1", at).value).toBeCloseTo(550);
    expect(evaluateFormula("cost + sum(children)", at)).toEqual({ value: 600 });
    expect(evaluateFormula("=Budget - SUMME(Kinder.Kosten)", at)).toEqual({ value: 500 });
    expect(evaluateFormula("=ANZAHL(Kinder)", at)).toEqual({ value: 3 });
    expect(evaluateFormula("=MAX(children.cost) - MIN(children.cost)", at)).toEqual({ value: 100 });
    expect(evaluateFormula("=AVG(children.cost)", at)).toEqual({ value: 250 });
    expect(evaluateFormula("=Mittelwert(Kinder.Kosten)", at)).toEqual({ value: 250 });
    expect(evaluateFormula("=-(2 + 3) * 4 / 2", at)).toEqual({ value: -10 });
    expect(evaluateFormula("=Kosten * 20%", at)).toEqual({ value: 20 });
    expect(evaluateFormula("= 1.5 + 2,5", at)).toEqual({ value: 4 });
    expect(evaluateFormula("=SUM(children)", { cost: 0, budget: 0, children: [] })).toEqual({ value: 0 });
  });

  it("names what's wrong instead of guessing", () => {
    expect(evaluateFormula("=SUM(children.cost", at)).toEqual({ value: null, error: "syntax" });
    expect(evaluateFormula("=2 +", at).error).toBe("syntax");
    expect(evaluateFormula("=2 3", at).error).toBe("syntax");
    expect(evaluateFormula("=alert(1)", at).error).toBe("unknown");
    expect(evaluateFormula("=SUM(parent.cost)", at).error).toBe("unknown");
    expect(evaluateFormula("=price * 2", at).error).toBe("unknown");
    expect(evaluateFormula("=1; process.exit()", at).error).toBe("syntax");
    expect(evaluateFormula("=cost / (budget - 1000)", at).error).toBe("divide");
    expect(evaluateFormula("=", at).error).toBe("syntax");
  });
});

const node = (id: string, o: { cost?: number; formula?: string; budget?: number } = {}) => ({
  id,
  cost: o.cost ?? null,
  formula: o.formula ?? null,
  budget: o.budget ?? null,
});
const branch = (source: string, target: string) => ({ source, target, kind: "branch" });

describe("evaluateDiagram", () => {
  const doc = {
    nodes: [
      node("root", { formula: "=SUM(children.cost)", budget: 45000 }),
      node("prod", { formula: "=SUMME(Kinder.Kosten) * 1,1" }),
      node("shoot", { cost: 12500 }),
      node("voice", { cost: 2400 }),
      node("licences", { cost: 3600 }),
      node("note"),
    ],
    edges: [
      branch("root", "prod"),
      branch("prod", "shoot"),
      branch("prod", "voice"),
      branch("root", "licences"),
      { source: "note", target: "root", kind: "dependency" },
    ],
  };

  it("rolls sums up through every level", () => {
    const values = evaluateDiagram(doc);
    expect(values.get("prod")!.value).toBeCloseTo(16390);
    expect(values.get("root")!.value).toBeCloseTo(19990);
    expect(values.get("note")).toEqual({ value: null });
    expect(diagramTotals(doc)).toEqual({ cost: expect.closeTo(19990), budget: 45000 });
  });

  it("uses own costs only when formulas are switched off", () => {
    expect(evaluateDiagram(doc, false).get("root")).toEqual({ value: null });
    expect(diagramTotals(doc, false)).toEqual({ cost: null, budget: 45000 });
  });

  it("stops at circles of formulas", () => {
    const circle = {
      nodes: [node("a", { formula: "=SUM(children)" }), node("b", { formula: "=SUM(children) + 1" })],
      edges: [branch("a", "b"), branch("b", "a")],
    };
    expect(evaluateDiagram(circle).get("a")!.error).toBe("cycle");
    expect(evaluateDiagram(circle).get("b")!.error).toBe("cycle");
  });
});
