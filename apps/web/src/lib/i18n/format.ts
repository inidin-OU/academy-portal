/**
 * Message formatting: `{name}` placeholders and ICU-style plurals,
 * `{count, plural, =0 {none} one {# item} other {# items}}` (`#` is the
 * number, formatted for the locale).
 */
export type Values = Record<string, string | number>;

function findClose(s: string, open: number): number {
  let depth = 0;
  for (let i = open; i < s.length; i++) {
    if (s[i] === "{") depth++;
    else if (s[i] === "}" && --depth === 0) return i;
  }
  return -1;
}

function plural(locale: string, body: string, n: number): string {
  // body: "=0 {…} one {…} other {…}"
  const branches = new Map<string, string>();
  let i = 0;
  while (i < body.length) {
    const open = body.indexOf("{", i);
    if (open < 0) break;
    const key = body.slice(i, open).trim();
    const close = findClose(body, open);
    if (close < 0) break;
    branches.set(key, body.slice(open + 1, close));
    i = close + 1;
  }
  const branch =
    branches.get(`=${n}`) ?? branches.get(new Intl.PluralRules(locale).select(n)) ?? branches.get("other") ?? "";
  return branch.replace(/#/g, new Intl.NumberFormat(locale).format(n));
}

export function format(locale: string, message: string, values: Values = {}): string {
  let out = "";
  let i = 0;
  while (i < message.length) {
    const open = message.indexOf("{", i);
    if (open < 0) {
      out += message.slice(i);
      break;
    }
    out += message.slice(i, open);
    const close = findClose(message, open);
    if (close < 0) {
      out += message.slice(open);
      break;
    }
    const inner = message.slice(open + 1, close);
    const m = /^\s*(\w+)\s*,\s*plural\s*,(.*)$/s.exec(inner);
    if (m) {
      const n = Number(values[m[1]!] ?? 0);
      out += format(locale, plural(locale, m[2]!, n), values);
    } else {
      const v = values[inner.trim()];
      out += v === undefined ? `{${inner}}` : typeof v === "number" ? new Intl.NumberFormat(locale).format(v) : v;
    }
    i = close + 1;
  }
  return out;
}

/** Placeholder names used by a message, including those inside plural branches (for checking translations). */
export function placeholders(message: string): string[] {
  const names = new Set<string>();
  const walk = (text: string) => {
    let i = 0;
    while (i < text.length) {
      const open = text.indexOf("{", i);
      if (open < 0) return;
      const close = findClose(text, open);
      if (close < 0) return;
      const inner = text.slice(open + 1, close);
      const plural = /^\s*(\w+)\s*,\s*plural\s*,(.*)$/s.exec(inner);
      if (plural) {
        names.add(plural[1]!);
        // Branch texts: "=0 {…} one {…} other {…}".
        const body = plural[2]!;
        let j = 0;
        while (j < body.length) {
          const bo = body.indexOf("{", j);
          if (bo < 0) break;
          const bc = findClose(body, bo);
          if (bc < 0) break;
          walk(body.slice(bo + 1, bc));
          j = bc + 1;
        }
      } else if (/^\s*\w+\s*$/.test(inner)) names.add(inner.trim());
      i = close + 1;
    }
  };
  walk(message);
  return [...names].sort();
}
