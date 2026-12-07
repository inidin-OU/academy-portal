/**
 * Formulas on diagram nodes: a node's value worked out from its own costs, its budget and the nodes
 * under it (the targets of its branch lines), such as `=SUM(children.cost) * 1.1`. A small parser of
 * its own, no eval: numbers, + - * / ( ) %, the aggregates SUM, COUNT, MAX, MIN, AVG over the nodes
 * below, and the node's own `cost` and `budget`. Names work in English and German (SUMME(Kinder.Kosten)),
 * in any case; decimals take a point or a comma, thousands separators are not allowed.
 */

export type FormulaError = "syntax" | "unknown" | "cycle" | "divide";
export interface NodeValue {
  value: number | null;
  error?: FormulaError;
}

interface FormulaNode {
  id: string;
  cost?: number | null;
  budget?: number | null;
  formula?: string | null;
}
interface FormulaEdge {
  source: string;
  target: string;
  kind: string;
}

const AGGREGATES: Record<string, (values: number[], count: number) => number> = {
  sum: (v) => v.reduce((a, b) => a + b, 0),
  count: (_, n) => n,
  max: (v) => (v.length ? Math.max(...v) : 0),
  min: (v) => (v.length ? Math.min(...v) : 0),
  avg: (v) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0),
};
const ALIASES: Record<string, string> = {
  summe: "sum",
  anzahl: "count",
  mittel: "avg",
  mittelwert: "avg",
  average: "avg",
};
/** What an aggregate runs over: the values of the nodes below. */
const CHILDREN = new Set(["children", "children.cost", "children.value", "kinder", "kinder.kosten", "kinder.wert"]);
const VARIABLES: Record<string, "cost" | "budget"> = { cost: "cost", costs: "cost", kosten: "cost", budget: "budget" };

type Token = { kind: "number"; value: number } | { kind: "name"; value: string } | { kind: "op"; value: string };

class Fail {
  constructor(readonly code: FormulaError) {}
}

function tokens(source: string): Token[] {
  const s = source.trim().replace(/^=/, "");
  const out: Token[] = [];
  let i = 0;
  while (i < s.length) {
    const rest = s.slice(i);
    const space = /^\s+/.exec(rest);
    const num = /^\d+(?:[.,]\d+)?/.exec(rest);
    const name = /^[\p{L}_][\p{L}\p{N}_]*(?:\.[\p{L}_]+)?/u.exec(rest);
    if (space) i += space[0].length;
    else if (num) {
      out.push({ kind: "number", value: Number(num[0].replace(",", ".")) });
      i += num[0].length;
    } else if (name) {
      out.push({ kind: "name", value: name[0].toLowerCase() });
      i += name[0].length;
    } else if ("+-*/()%".includes(s[i]!)) {
      out.push({ kind: "op", value: s[i]! });
      i++;
    } else throw new Fail("syntax");
  }
  return out;
}

/** Works out one formula for a node with these own costs, budget and values below it (null: no value). */
export function evaluateFormula(
  formula: string,
  at: { cost: number; budget: number; children: (number | null)[] },
): NodeValue {
  try {
    const list = tokens(formula);
    let pos = 0;
    const peek = () => list[pos];
    const isOp = (v: string) => peek()?.kind === "op" && peek()!.value === v;
    const expect = (v: string) => {
      if (!isOp(v)) throw new Fail("syntax");
      pos++;
    };
    const expr = (): number => {
      let v = term();
      while (isOp("+") || isOp("-")) v = list[pos++]!.value === "+" ? v + term() : v - term();
      return v;
    };
    const term = (): number => {
      let v = factor();
      while (isOp("*") || isOp("/")) {
        const op = list[pos++]!.value;
        const r = factor();
        if (op === "/" && r === 0) throw new Fail("divide");
        v = op === "*" ? v * r : v / r;
      }
      return v;
    };
    const factor = (): number => {
      const t = peek();
      if (!t) throw new Fail("syntax");
      if (t.kind === "op" && (t.value === "-" || t.value === "+")) {
        pos++;
        return t.value === "-" ? -factor() : factor();
      }
      let v: number;
      if (t.kind === "number") {
        pos++;
        v = t.value;
      } else if (t.kind === "op" && t.value === "(") {
        pos++;
        v = expr();
        expect(")");
      } else if (t.kind === "name") {
        pos++;
        if (isOp("(")) {
          const fn = AGGREGATES[ALIASES[t.value] ?? t.value];
          if (!fn) throw new Fail("unknown");
          pos++;
          const arg = peek();
          if (arg?.kind !== "name" || !CHILDREN.has(arg.value)) throw new Fail("unknown");
          pos++;
          expect(")");
          v = fn(
            at.children.filter((c): c is number => c !== null),
            at.children.length,
          );
        } else {
          const variable = VARIABLES[t.value];
          if (!variable) throw new Fail("unknown");
          v = at[variable];
        }
      } else throw new Fail("syntax");
      if (isOp("%")) {
        pos++;
        v /= 100;
      }
      return v;
    };
    const value = expr();
    if (pos !== list.length) throw new Fail("syntax");
    return Number.isFinite(value) ? { value } : { value: null, error: "divide" };
  } catch (e) {
    if (e instanceof Fail) return { value: null, error: e.code };
    throw e;
  }
}

/**
 * The value of every node: its formula's result when it has one (and formulas are switched on),
 * otherwise its own costs. Nodes below count with their own value, so sums roll up through all levels.
 */
export function evaluateDiagram(
  doc: { nodes: FormulaNode[]; edges: FormulaEdge[] },
  formulas = true,
): Map<string, NodeValue> {
  const byId = new Map(doc.nodes.map((n) => [n.id, n]));
  const below = new Map<string, string[]>();
  for (const e of doc.edges)
    if (e.kind === "branch" && byId.has(e.target)) below.set(e.source, [...(below.get(e.source) ?? []), e.target]);
  const out = new Map<string, NodeValue>();
  const working = new Set<string>();
  const valueOf = (id: string): NodeValue => {
    const known = out.get(id);
    if (known) return known;
    if (working.has(id)) return { value: null, error: "cycle" };
    const n = byId.get(id)!;
    let r: NodeValue;
    if (formulas && n.formula?.trim()) {
      working.add(id);
      const children = (below.get(id) ?? []).map((c) => valueOf(c));
      working.delete(id);
      r = children.some((c) => c.error === "cycle")
        ? { value: null, error: "cycle" }
        : evaluateFormula(n.formula, {
            cost: n.cost ?? 0,
            budget: n.budget ?? 0,
            children: children.map((c) => c.value),
          });
    } else r = { value: n.cost ?? null };
    out.set(id, r);
    return r;
  };
  for (const n of doc.nodes) valueOf(n.id);
  return out;
}

/**
 * The diagram's costs as a whole: the values of its top nodes (those under no other node) added up,
 * and their budgets added up. Null when no top node has a value, or none has a budget.
 */
export function diagramTotals(
  doc: { nodes: FormulaNode[]; edges: FormulaEdge[] },
  formulas = true,
): { cost: number | null; budget: number | null } {
  const values = evaluateDiagram(doc, formulas);
  const under = new Set(doc.edges.filter((e) => e.kind === "branch").map((e) => e.target));
  const tops = doc.nodes.filter((n) => !under.has(n.id));
  const costs = tops.map((n) => values.get(n.id)?.value).filter((v): v is number => v != null);
  const budgets = tops.map((n) => n.budget).filter((v): v is number => v != null);
  return {
    cost: costs.length ? costs.reduce((a, b) => a + b, 0) : null,
    budget: budgets.length ? budgets.reduce((a, b) => a + b, 0) : null,
  };
}
