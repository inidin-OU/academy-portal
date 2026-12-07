// Limits incoming CSP reports and logs a single sanitized line for each of the first ten violations.

/**
 * Receives the browser's reports of what the Content Security Policy would block (lib/csp.ts) and
 * writes one short line per report to the web server's log, where the switch to enforcing is
 * decided. Nothing is stored; addresses are cut to their origin and path.
 */
export async function POST(request: Request) {
  const text = await readReport(request);
  if (text === TOO_LARGE) return new Response(null, { status: 413 });
  if (!text) return new Response(null, { status: 204 });
  try {
    const body = JSON.parse(text) as { "csp-report"?: Record<string, unknown> } | { body?: Record<string, unknown> }[];
    const reports = Array.isArray(body) ? body.map((r) => r.body ?? {}) : [body["csp-report"] ?? {}];
    for (const r of reports.slice(0, 10)) {
      const directive = plain(
        String(r["effective-directive"] ?? r.effectiveDirective ?? r["violated-directive"] ?? "?"),
        60,
      );
      const blocked = short(r["blocked-uri"] ?? r.blockedURL);
      const page = short(r["document-uri"] ?? r.documentURL);
      console.warn(`csp-report ${directive} blocked=${blocked} page=${page}`);
    }
  } catch {
    /* not a report: nothing to log */
  }
  return new Response(null, { status: 204 });
}

function short(value: unknown): string {
  const v = String(value ?? "");
  try {
    const u = new URL(v);
    if (u.protocol !== "http:" && u.protocol !== "https:") return u.protocol;
    return plain(`${u.origin}${u.pathname}`, 200);
  } catch {
    return plain(v.split(/[?#]/, 1)[0] ?? "", 40);
  }
}

function plain(value: string, limit: number): string {
  return value.slice(0, limit).replace(/[\p{Cc}\p{Zl}\p{Zp}]/gu, "?");
}

const MAX_CHARACTERS = 8192;
// A UTF-16 code unit needs at most three UTF-8 bytes, plus an optional byte-order mark.
const MAX_BYTES = 3 * MAX_CHARACTERS + 3;
const TOO_LARGE = Symbol("CSP report too large");

/** Enforce the report limit during streaming, including when a browser omits the length header. */
async function readReport(request: Request) {
  const stream = request.body;
  if (Number(request.headers.get("content-length")) > MAX_BYTES) {
    if (stream && !stream.locked) void stream.cancel().catch(() => {});
    return TOO_LARGE;
  }
  if (!stream || stream.locked) return null;
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let bytes = 0;
  let text = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) {
        text += decoder.decode();
        return text.length > MAX_CHARACTERS ? TOO_LARGE : text;
      }
      if (value.byteLength > MAX_BYTES - bytes) break;
      bytes += value.byteLength;
      text += decoder.decode(value, { stream: true });
      if (text.length > MAX_CHARACTERS) break;
    }
    void reader.cancel().catch(() => {});
    return TOO_LARGE;
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
}
