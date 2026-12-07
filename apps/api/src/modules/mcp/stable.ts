import { z } from "zod";
import { DictationQuery, ReadAloudRequest } from "@academy/contracts";
import type { ToolSpec } from "./tools.js";

/**
 * Stable tools (ADR 0347): the tools the learning app builds on keep the promise of the automation
 * API v1. Their names, routes, scopes, input fields and output fields are only ever added to; a
 * change that would break that comes as a new tool beside the old one, announced 12 months before
 * the old one goes. `docs/integrations/mcp-stable-v1.json` is the contract, and
 * `test/mcp-stable.test.ts` holds the tools to it. The routes behind them are stable as well.
 */
export const STABLE_TOOLS: readonly string[] = [
  "whoami",
  "my_session",
  "my_courses",
  "get_course",
  "my_course_progress",
  "get_course_package",
  "update_lesson_progress",
  "add_note",
  "my_notes",
  "my_calendar",
  "list_messages",
  "my_plan",
  // Asked for by the learning app (ADR 0348).
  "read_conversation",
  "reply_in_conversation",
  "unread_messages_count",
  "register_for_live_session",
  "unregister_from_live_session",
];

/**
 * REST routes without a tool that the learning app uses (ADR 0348), under the same promise: what they
 * take (the query or body schema) and, for reading routes, what they answer. Dictation answers
 * `{ text, heardIn? }`; read-aloud answers the audio itself.
 */
export const STABLE_ROUTES: readonly { method: string; path: string; scope: string; input?: z.ZodObject }[] = [
  { method: "GET", path: "/v1/me/dictation", scope: "voice" },
  { method: "POST", path: "/v1/me/dictation", scope: "voice", input: DictationQuery },
  { method: "GET", path: "/v1/me/read-aloud", scope: "voice" },
  { method: "POST", path: "/v1/me/read-aloud", scope: "voice", input: ReadAloudRequest },
  // The notice before the microphone (ADR 0435).
  { method: "GET", path: "/v1/me/voice-notice", scope: "voice" },
];

const stable = new Set(STABLE_TOOLS);
export const isStable = (tool: Pick<ToolSpec, "name">) => stable.has(tool.name);

/** What a tool's input promises: each field with its JSON types, and the fields it requires. */
export interface InputShape {
  properties: Record<string, string[]>;
  required: string[];
}

type JsonSchema = {
  type?: string | string[];
  anyOf?: JsonSchema[];
  oneOf?: JsonSchema[];
  const?: unknown;
  enum?: unknown[];
  properties?: Record<string, JsonSchema>;
  required?: string[];
};

function typesOf(schema: JsonSchema): string[] {
  const out = new Set<string>();
  const walk = (s: JsonSchema) => {
    if (Array.isArray(s.type)) s.type.forEach((t) => out.add(t));
    else if (s.type) out.add(s.type);
    else if (s.const !== undefined) out.add(s.const === null ? "null" : typeof s.const);
    else if (s.enum) s.enum.forEach((v) => out.add(v === null ? "null" : typeof v));
    for (const sub of [...(s.anyOf ?? []), ...(s.oneOf ?? [])]) walk(sub);
  };
  walk(schema);
  // Integers are numbers to a client.
  return [...out]
    .map((t) => (t === "integer" ? "number" : t))
    .filter((t, i, a) => a.indexOf(t) === i)
    .sort();
}

export function inputShape(tool: Pick<ToolSpec, "input">): InputShape {
  const schema = z.toJSONSchema(tool.input, { io: "input", unrepresentable: "any" }) as JsonSchema;
  return {
    properties: Object.fromEntries(Object.entries(schema.properties ?? {}).map(([k, v]) => [k, typesOf(v)])),
    required: [...(schema.required ?? [])].sort(),
  };
}

/** A key that names one of many (an id, a number, a date): the shape doesn't depend on which. */
const VARIABLE_KEY = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|\d+|\d{4}-\d{2}-\d{2}.*)$/i;

/**
 * What an answer looks like: every path ("$.course.modules[].title") with the JSON types seen
 * there. Arrays are read element by element (the first 50); keys that are ids become "{key}".
 */
export function outputShape(
  value: unknown,
  path = "$",
  out: Record<string, string[]> = {},
  depth = 0,
): Record<string, string[]> {
  const type = value === null ? "null" : Array.isArray(value) ? "array" : typeof value;
  const seen = (out[path] ??= []);
  if (!seen.includes(type)) {
    seen.push(type);
    seen.sort();
  }
  if (depth >= 12) return out;
  if (Array.isArray(value)) for (const v of value.slice(0, 50)) outputShape(v, `${path}[]`, out, depth + 1);
  else if (type === "object") {
    for (const [k, v] of Object.entries(value as Record<string, unknown>))
      outputShape(v, `${path}.${VARIABLE_KEY.test(k) ? "{key}" : k}`, out, depth + 1);
  }
  return out;
}

export interface StableToolContract {
  method: string;
  path: string;
  scope: string;
  input: InputShape;
  output: Record<string, string[]>;
}

const overlaps = (a: string[], b: string[]) => a.some((t) => b.includes(t));

/**
 * Where `now` breaks what `was` promised. Additions are fine. An output path not seen now is
 * fine only when this run had nothing there to look into: its parent was null or an empty list.
 */
export function breaks(name: string, was: StableToolContract, now: StableToolContract): string[] {
  const out: string[] = [];
  if (was.method !== now.method || was.path !== now.path)
    out.push(`${name}: route ${was.method} ${was.path} became ${now.method} ${now.path}`);
  if (was.scope !== now.scope) out.push(`${name}: scope ${was.scope} became ${now.scope}`);
  for (const [field, types] of Object.entries(was.input.properties)) {
    const current = now.input.properties[field];
    if (!current) out.push(`${name}: input field ${field} was removed`);
    else if (types.length && current.length && !types.every((t) => current.includes(t)))
      out.push(`${name}: input field ${field} no longer takes ${types.join("|")} (now ${current.join("|")})`);
  }
  for (const field of now.input.required)
    if (!was.input.required.includes(field)) out.push(`${name}: input field ${field} became required`);
  for (const [path, types] of Object.entries(was.output)) {
    const current = now.output[path];
    if (current) {
      const solid = types.filter((t) => t !== "null");
      const currentSolid = current.filter((t) => t !== "null");
      if (solid.length && currentSolid.length && !overlaps(solid, currentSolid))
        out.push(`${name}: output ${path} was ${types.join("|")}, is ${current.join("|")}`);
      continue;
    }
    if (!emptyAbove(path, now.output)) out.push(`${name}: output ${path} is gone`);
  }
  return out;
}

/** Whether this run had nothing to look into above `path`: a parent that was only null, or a list without elements. */
function emptyAbove(path: string, output: Record<string, string[]>): boolean {
  let p = path;
  while (p !== "$") {
    const cut = Math.max(p.lastIndexOf("."), p.endsWith("[]") ? p.length - 2 : -1);
    const parent = p.slice(0, cut);
    if (!parent) return false;
    const types = output[parent];
    if (types) {
      if (types.every((t) => t === "null")) return true;
      if (p === `${parent}[]`) return !Object.keys(output).some((k) => k.startsWith(`${parent}[]`));
      return false;
    }
    p = parent;
  }
  return false;
}

/** The union of two shapes: what the contract keeps after a run (it only grows). */
export function mergeShape(a: Record<string, string[]>, b: Record<string, string[]>): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const k of [...new Set([...Object.keys(a), ...Object.keys(b)])].sort())
    out[k] = [...new Set([...(a[k] ?? []), ...(b[k] ?? [])])].sort();
  return out;
}
