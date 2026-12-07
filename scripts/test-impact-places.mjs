/**
 * Where a change sits in a source file, for scripts/test-impact.mjs's choice: the changed lines of a diff, and
 * which function, route call or module-level code each one falls in. Its own part because it parses with Vite.
 */
import { parseAst } from "vite";

/**
 * The lines (1-based, new side) each hunk of a unified diff with -U0 changes; a pure deletion counts the lines
 * around it.
 */
export function changedLines(diff) {
  const lines = [];
  for (const m of diff.matchAll(/^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/gm)) {
    const start = Number(m[1]);
    const count = m[2] === undefined ? 1 : Number(m[2]);
    if (count === 0) lines.push(start, start + 1);
    else for (let l = start; l < start + count; l++) lines.push(l);
  }
  return lines;
}

/** The name V8 gives a function node, as far as the source shows it ("" for an anonymous callback). */
function v8Name(node, parent, grand) {
  const key = (k) =>
    k && (k.type === "Identifier" || k.type === "PrivateIdentifier")
      ? k.name
      : k && k.type === "Literal"
        ? String(k.value)
        : "";
  if (node.id && node.id.name) return node.id.name;
  if (!parent) return "";
  if (parent.type === "MethodDefinition" || parent.type === "TSAbstractMethodDefinition") {
    if (parent.kind === "constructor") return grand?.parentClass?.id?.name ?? "";
    return parent.kind === "get" || parent.kind === "set" ? `${parent.kind} ${key(parent.key)}` : key(parent.key);
  }
  if (parent.type === "Property")
    return parent.kind === "get" || parent.kind === "set" ? `${parent.kind} ${key(parent.key)}` : key(parent.key);
  if (parent.type === "VariableDeclarator") return key(parent.id);
  if (parent.type === "PropertyDefinition" || parent.type === "AssignmentPattern")
    return key(parent.key ?? parent.left);
  return "";
}

const FUNCTIONS = new Set(["FunctionDeclaration", "FunctionExpression", "ArrowFunctionExpression"]);
/** Fastify's route calls: a change in one (its path, schema or options) concerns that route, not the app's start. */
const ROUTE_CALLS = new Set(["get", "post", "put", "patch", "delete", "head", "options", "all", "route"]);
const ROUTE_OWNERS = new Set(["app", "scope", "hook", "smart"]);
/**
 * A call's first argument is a path ("/v1/…" or `/v1/${…}`): then any named owner registers a route (files.post,
 * tab.get).
 */
const pathArgument = (node) => {
  const first = node.arguments?.[0];
  if (first?.type === "Literal") return typeof first.value === "string" && first.value.startsWith("/");
  return first?.type === "TemplateLiteral" && !!first.quasis[0]?.value.cooked?.startsWith("/");
};

/** A call that registers a route: app.get(…), scope.post(…), or any named object's with a path (ADR 0538). */
const registersRoute = (node) => {
  const callee = node.type === "CallExpression" ? node.callee : null;
  if (callee?.type !== "MemberExpression" || !ROUTE_CALLS.has(callee.property?.name)) return false;
  return ROUTE_OWNERS.has(callee.object?.name) || (callee.object?.type === "Identifier" && pathArgument(node));
};

const QUIET = new Set([
  "ImportDeclaration",
  "TSTypeAliasDeclaration",
  "TSInterfaceDeclaration",
  "TSDeclareFunction",
  "TSModuleDeclaration",
  "TSEnumDeclaration",
]);

/**
 * Where a source file's changed lines are: the innermost function's name for each line inside one, and
 * whether any line is code outside every function (a constant, a module-level statement). Imports,
 * types and comments don't count. Parsed with Vite's parser (TypeScript 7 has no JavaScript API).
 */
export function placeChanges(source, lines, fileName = "file.ts") {
  const lang = fileName.endsWith(".tsx") ? "tsx" : /\.m?js$/.test(fileName) ? "js" : "ts";
  const ast = parseAst(source, { lang });
  const starts = [0];
  for (let i = 0; i < source.length; i++) if (source.charCodeAt(i) === 10) starts.push(i + 1);
  const lineOf = (pos) => {
    let lo = 0;
    let hi = starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (starts[mid] <= pos) lo = mid;
      else hi = mid - 1;
    }
    return lo + 1;
  };
  const fns = [];
  const quiet = [];
  const routes = [];
  const plugins = new Set();
  const visit = (node, parent, grand, cls) => {
    if (registersRoute(node)) {
      routes.push({ from: lineOf(node.start), to: lineOf(node.end), start: node.start, end: node.end });
    }
    if (FUNCTIONS.has(node.type) && node.body) {
      fns.push({
        from: lineOf(node.start),
        to: lineOf(node.end),
        start: node.start,
        end: node.end,
        size: node.end - node.start,
        name: v8Name(node, parent, { parentClass: cls }),
      });
    }
    if (
      QUIET.has(node.type) ||
      node.declare ||
      (node.type === "ExportNamedDeclaration" &&
        (node.exportKind === "type" || (node.declaration && QUIET.has(node.declaration.type))))
    ) {
      quiet.push({ from: lineOf(node.start), to: lineOf(node.end) });
    }
    const inClass = node.type === "ClassDeclaration" || node.type === "ClassExpression" ? node : cls;
    for (const value of Object.values(node)) {
      if (Array.isArray(value)) {
        for (const child of value) if (child && typeof child.type === "string") visit(child, node, parent, inClass);
      } else if (value && typeof value.type === "string" && value !== parent) visit(value, node, parent, inClass);
    }
  };
  visit(ast, null, null, null);
  // A route plugin: a named function that itself registers a route (not only through a nested function).
  for (const r of routes) {
    const owner = fns.filter((f) => f.start <= r.start && r.end <= f.end).sort((a, b) => a.size - b.size)[0];
    if (owner?.name) plugins.add(owner.name);
  }
  const all = source.split("\n");
  const names = new Set();
  let topLevel = false;
  let routeLines = false;
  for (const line of lines) {
    const raw = (all[line - 1] ?? "").trim();
    if (!raw || /^(\/\/|\/\*|\*)/.test(raw)) continue;
    const inner = fns.filter((f) => f.from <= line && line <= f.to).sort((a, b) => a.size - b.size)[0];
    if (inner) {
      // A line of a route call inside the function (its path, schema, options) counts as that route's.
      const route = routes.find((r) => r.from <= line && line <= r.to && r.start >= inner.start && r.end <= inner.end);
      // The line a handler starts on often holds the route's path too (app.get("/x", async () => {).
      const opening =
        inner.from === line &&
        routes.some((r) => r.from <= line && line <= r.to && r.start <= inner.start && inner.end <= r.end);
      if (route || opening) routeLines = true;
      names.add(route ? "" : inner.name);
      continue;
    }
    if (quiet.some((q) => q.from <= line && line <= q.to)) continue;
    topLevel = true;
  }
  return {
    names: [...names],
    topLevel,
    routes: routeLines,
    plugins: [...plugins].sort(),
    hasRoutes: routes.length > 0,
  };
}
