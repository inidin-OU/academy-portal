/**
 * Exact decimal numbers for the server's calculations (ADR 0542): an integer and how many of its digits
 * stand after the decimal point. Sums, differences and products are exact; a quotient is cut at a fixed
 * number of places and says so. No binary floating point touches a value the person reads.
 */
export interface Dec {
  int: bigint;
  scale: number;
}

const TEN = 10n;
const pow10 = (n: number) => TEN ** BigInt(n);

/** The same value written with `scale` places (scale only grows here). */
const widen = (d: Dec, scale: number): bigint => d.int * pow10(scale - d.scale);

export const dec = (int: bigint | number, scale = 0): Dec => ({ int: BigInt(int), scale });

export function add(a: Dec, b: Dec): Dec {
  const scale = Math.max(a.scale, b.scale);
  return { int: widen(a, scale) + widen(b, scale), scale };
}

export const neg = (a: Dec): Dec => ({ int: -a.int, scale: a.scale });
export const sub = (a: Dec, b: Dec): Dec => add(a, neg(b));
export const mul = (a: Dec, b: Dec): Dec => ({ int: a.int * b.int, scale: a.scale + b.scale });
export const isZero = (a: Dec) => a.int === 0n;

/** Places a quotient is worked out to before it is rounded for showing. */
const QUOTIENT_PLACES = 12;

/** a / b, worked out to 12 places; `exact` false when it went on further. b must not be zero. */
export function div(a: Dec, b: Dec): { value: Dec; exact: boolean } {
  const num = a.int * pow10(QUOTIENT_PLACES + b.scale);
  const den = b.int * pow10(a.scale);
  const q = num / den;
  return { value: trim({ int: q, scale: QUOTIENT_PLACES }), exact: num % den === 0n };
}

/** Rounded half away from zero to `places`. */
export function round(a: Dec, places: number): Dec {
  if (a.scale <= places) return a;
  const cut = pow10(a.scale - places);
  const q = a.int / cut;
  const r = a.int % cut;
  const up = (r < 0n ? -r : r) * 2n >= cut;
  return { int: up ? q + (a.int < 0n ? -1n : 1n) : q, scale: places };
}

/** Without trailing zeros after the point, but keeping at least `keep` places. */
export function trim(a: Dec, keep = 0): Dec {
  let { int, scale } = a;
  while (scale > keep && int % TEN === 0n) {
    int /= TEN;
    scale--;
  }
  return { int, scale };
}

/** Whether the value is a whole number. */
export const isWhole = (a: Dec) => a.int % pow10(a.scale) === 0n;

/** As a plain decimal string ("-1234.50"), which Intl.NumberFormat formats without going through a float. */
export function plain(a: Dec): string {
  const negative = a.int < 0n;
  const digits = (negative ? -a.int : a.int).toString().padStart(a.scale + 1, "0");
  const whole = digits.slice(0, digits.length - a.scale);
  const frac = a.scale ? `.${digits.slice(digits.length - a.scale)}` : "";
  return `${negative ? "-" : ""}${whole}${frac}`;
}

export const compare = (a: Dec, b: Dec): number => {
  const d = sub(a, b).int;
  return d === 0n ? 0 : d < 0n ? -1 : 1;
};

/** As a JavaScript number, for counting whole days and the like only, never for a shown value. */
export const toNumber = (a: Dec) => Number(plain(a));

/** A number as a document writes it: digits with separators. */
export const NUMBER_TEXT = /[-−]?\d{1,3}(?:[   '’.,]\d{3})+(?:[.,]\d+)?|[-−]?\d+(?:[.,]\d+)?/;

/**
 * The decimal mark of a region ("DE" → ",", "GB" → "."), from Intl for the region's likely language; null
 * without a region (ADR 0514).
 */
export function decimalMarkOf(region: string | null | undefined): "," | "." | null {
  if (!region) return null;
  try {
    const mark = new Intl.NumberFormat(new Intl.Locale("und", { region }).maximize().baseName)
      .formatToParts(1.5)
      .find((p) => p.type === "decimal")?.value;
    return mark === "," || mark === "." ? mark : null;
  } catch {
    return null;
  }
}

/**
 * A number as a document writes it, read: "1.234,50", "1,234.50", "1 234,5", "12,5", "0.15". With both
 * marks, the last one is the decimal mark. One mark followed by exactly three digits ("1.500", "1,500") is
 * a thousands mark or a decimal mark depending on the region: without one it stays ambiguous (the product
 * rules: no region assumed for all).
 */
export function readNumber(text: string, region?: string | null): Dec | "ambiguous" | null {
  const t = text.trim().replace(/^−/, "-");
  if (!new RegExp(`^${NUMBER_TEXT.source}$`).test(t)) return null;
  const sign = t.startsWith("-") ? "-" : "";
  const body = t.replace(/^-/, "").replace(/[   '’]/g, "");
  const marks = body.replace(/\d/g, "");
  let whole: string;
  let frac = "";
  if (!marks) whole = body;
  else if (new Set(marks).size === 2) {
    const decimal = marks.slice(-1);
    const at = body.lastIndexOf(decimal);
    whole = body.slice(0, at).replace(/[.,]/g, "");
    frac = body.slice(at + 1);
  } else if (marks.length > 1) whole = body.replace(/[.,]/g, "");
  else {
    const [left = "", right = ""] = body.split(marks);
    if (right.length === 3 && left.length <= 3 && left !== "0") {
      const mark = decimalMarkOf(region);
      if (!mark) return "ambiguous";
      if (mark !== marks) {
        whole = left + right;
      } else {
        whole = left;
        frac = right;
      }
    } else {
      whole = left;
      frac = right;
    }
  }
  return { int: BigInt(`${sign}${whole}${frac}` || "0"), scale: frac.length };
}
