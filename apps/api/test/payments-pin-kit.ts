/**
 * Shared by the pinning tests of the payment helpers (payments-pin-*.test.ts): a fetch double that records each
 * request and answers from the test's script, and a stand-in for the database client that records each query it
 * runs (text with blanks squeezed, and its values) and answers from the test's rows, and the clock fixed while a
 * case runs. No database, no network.
 */

/** One request as the pins compare it: method, address, headers and body as sent. */
export interface SentRequest {
  method: string;
  url: string;
  headers: Record<string, string>;
  body: string | null;
}

/** What the fetch double answers: a status and a JSON body. */
export interface Answer {
  status: number;
  json: unknown;
}

/** A fetch double: records every request and answers with what `answer` says for it. */
export function fetchDouble(answer: (r: SentRequest) => Answer) {
  const sent: SentRequest[] = [];
  const fetch = async (url: string | URL, init: RequestInit = {}) => {
    const r: SentRequest = {
      method: String(init.method ?? "GET"),
      url: String(url),
      headers: { ...(init.headers as Record<string, string> | undefined) },
      body: init.body === undefined || init.body === null ? null : String(init.body),
    };
    sent.push(r);
    const a = answer(r);
    return new Response(JSON.stringify(a.json), { status: a.status, headers: { "content-type": "application/json" } });
  };
  return { sent, fetch: fetch as unknown as typeof globalThis.fetch };
}

/** One query as the pins compare it: its text (blanks squeezed, fragments in place) and its values. */
export interface RanQuery {
  text: string;
  values: unknown[];
}

const FRAGMENT = Symbol("fragment");
const squeeze = (s: string) => s.replace(/\s+/g, " ").trim();
const valueOf = (v: unknown): unknown =>
  v instanceof Date ? `date:${v.toISOString()}` : v && typeof v === "object" && FRAGMENT in v ? "[fragment]" : v;

/**
 * A stand-in for the `sql` tagged template: every query is recorded and answered with what `rows` gives for its
 * text; a fragment put inside another query takes its place there and leaves the record.
 */
export function sqlDouble(rows: (text: string, values: unknown[]) => unknown[]) {
  const ran: RanQuery[] = [];
  const render = (strings: TemplateStringsArray, values: unknown[]): RanQuery => {
    let text = strings[0]!;
    const out: unknown[] = [];
    values.forEach((v, i) => {
      if (v && typeof v === "object" && FRAGMENT in v) {
        const f = (v as unknown as { [FRAGMENT]: RanQuery })[FRAGMENT];
        const at = ran.indexOf(f);
        if (at >= 0) ran.splice(at, 1);
        text += f.text;
        out.push(...f.values);
      } else {
        text += "$";
        out.push(valueOf(v));
      }
      text += strings[i + 1]!;
    });
    return { text: squeeze(text), values: out };
  };
  const sql = (strings: TemplateStringsArray, ...values: unknown[]) => {
    const q = render(strings, values);
    ran.push(q);
    const answer = Object.assign([...rows(q.text, q.values)], { count: 0 });
    return Object.assign(Promise.resolve(answer), { [FRAGMENT]: q });
  };
  return { ran, sql: sql as never };
}

/** The status, code and text an async call was refused with, or "resolved" with its value. */
export async function outcome<T>(p: Promise<T>): Promise<{ ok: T } | { error: Record<string, unknown> }> {
  try {
    return { ok: await p };
  } catch (err) {
    const e = err as { status?: number; statusCode?: number; code?: string; message?: string; constructor: Function };
    return {
      error: {
        type: e.constructor.name,
        status: e.status ?? e.statusCode ?? null,
        code: e.code ?? null,
        message: e.message ?? null,
      },
    };
  }
}

/** The clock of every case that reads it: noon UTC on 1 June 2026. */
export const NOW = Date.parse("2026-06-01T12:00:00Z");

/** Runs `run` with `fetch` and the clock replaced, and puts both back after. */
export async function withDoubles<T>(answer: (r: SentRequest) => Answer, run: () => Promise<T>) {
  const real = globalThis.fetch;
  const realNow = Date.now;
  const double = fetchDouble(answer);
  globalThis.fetch = double.fetch;
  Date.now = () => NOW;
  try {
    return { result: await run(), sent: double.sent };
  } finally {
    globalThis.fetch = real;
    Date.now = realNow;
  }
}
