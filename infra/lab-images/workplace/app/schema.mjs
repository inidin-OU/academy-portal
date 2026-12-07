/*
 * A small JSON Schema check (the part of draft 2020-12 that scenario.schema.json uses): type, enum,
 * properties, required, additionalProperties, propertyNames, items, pattern, minimum/maximum,
 * minLength/maxLength and local $ref. Each finding names the path, so the scenario loader can give
 * the line (ADR 0549).
 */

const typeOf = (v) => {
  if (v === null) return "null";
  if (Array.isArray(v)) return "array";
  if (Number.isInteger(v)) return "integer";
  return typeof v;
};

const fits = (value, type) => {
  const actual = typeOf(value);
  return actual === type || (type === "number" && actual === "integer");
};

function resolve(root, schema) {
  let s = schema;
  for (let i = 0; s?.$ref && i < 10; i++) {
    s = s.$ref
      .replace(/^#\//, "")
      .split("/")
      .reduce((o, k) => o?.[k], root);
  }
  return s ?? {};
}

function checkScalar(value, s, path, out) {
  if (s.enum && !s.enum.includes(value)) out.push({ path, kind: "enum", allowed: s.enum, value });
  if (typeof value === "string") {
    if (s.minLength !== undefined && value.length < s.minLength) out.push({ path, kind: "empty" });
    if (s.maxLength !== undefined && value.length > s.maxLength) out.push({ path, kind: "long", max: s.maxLength });
    if (s.pattern && !new RegExp(s.pattern, "u").test(value)) out.push({ path, kind: "pattern", value });
  }
  if (typeof value === "number") {
    if (s.minimum !== undefined && value < s.minimum) out.push({ path, kind: "min", min: s.minimum });
    if (s.maximum !== undefined && value > s.maximum) out.push({ path, kind: "max", max: s.maximum });
  }
}

function checkObject(root, value, s, path, out) {
  for (const key of s.required ?? [])
    if (value[key] === undefined) out.push({ path, kind: "required", key, keyPath: [...path, key] });
  for (const [key, v] of Object.entries(value)) {
    const keyPath = [...path, key];
    if (s.propertyNames?.pattern && !new RegExp(s.propertyNames.pattern, "u").test(key))
      out.push({ path: keyPath, kind: "key", key, onKey: true });
    if (s.properties?.[key]) check(root, v, s.properties[key], keyPath, out);
    else if (s.additionalProperties === false) out.push({ path: keyPath, kind: "unknown", key, onKey: true });
    else if (s.additionalProperties && typeof s.additionalProperties === "object")
      check(root, v, s.additionalProperties, keyPath, out);
  }
}

/** Findings for the value against the schema: { path, kind, … } each. */
export function check(root, value, schema, path = [], out = []) {
  const s = resolve(root, schema);
  const types = s.type === undefined ? null : [s.type].flat();
  if (types && !types.some((t) => fits(value, t))) {
    out.push({ path, kind: "type", expected: types, value });
    return out;
  }
  checkScalar(value, s, path, out);
  if (typeOf(value) === "object") checkObject(root, value, s, path, out);
  if (Array.isArray(value) && s.items) value.forEach((v, i) => check(root, v, s.items, [...path, i], out));
  return out;
}
