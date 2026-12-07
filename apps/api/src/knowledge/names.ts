import { providerCall } from "../integrations/http.js";

/**
 * The local name finder (ADR 0470): Presidio with spaCy's pipelines, run next to the API in a
 * sandbox without network (deploy/install-names.sh). It gets passages and gives the names of people
 * in each; nothing is stored there and nothing leaves the server, so it costs no AI budget and reads
 * any amount. Its address comes only from the operator's NAMES_URL (127.0.0.1), so it may be
 * private; redirects are refused so that this exception reaches no other address.
 */
const CALL = { allowPrivate: true, redirect: "error" } as const;
/**
 * What one request carries at most. The service reads one request at a time on one core (Presidio
 * with spaCy, a few thousand characters a second on a busy server): a page of a large document as
 * one request of 400,000 characters didn't finish within the timeout. In requests this size each
 * takes seconds, and the timeout is far off.
 */
export const REQUEST_CHARS = 50_000;
/** Passages per request at most. */
const REQUEST_TEXTS = 100;

export interface NameFinder {
  /** The names in each text, in the same order. Throws when the finder can't be reached. */
  find(language: string | null, texts: string[]): Promise<string[][]>;
}

export class LocalNameFinder implements NameFinder {
  constructor(private readonly opts: { url: string; apiKey: string | null; timeoutMs?: number }) {}

  async find(language: string | null, texts: string[]): Promise<string[][]> {
    // A text longer than one request goes in pieces; its names are those of all its pieces.
    const pieces = texts.flatMap((text, owner) => piecesOf(text).map((piece) => ({ owner, piece })));
    const out: string[][] = texts.map(() => []);
    for (const group of groups(pieces)) {
      const { names } = await providerCall<{ names: string[][] }>(
        "names",
        `${this.opts.url}/v1/names`,
        this.opts.apiKey ? { "x-api-key": this.opts.apiKey } : {},
        {
          ...CALL,
          body: { language: language ?? "", texts: group.map((g) => g.piece) },
          timeoutMs: this.opts.timeoutMs ?? 120_000,
        },
      );
      for (const [i, g] of group.entries())
        for (const name of Array.isArray(names[i]) ? names[i]! : []) out[g.owner]!.push(String(name));
    }
    return out;
  }
}

/** A text in pieces that fit one request, cut at a line or space where there is one. */
function piecesOf(text: string): string[] {
  const out: string[] = [];
  let rest = text;
  while (rest.length > REQUEST_CHARS) {
    const window = rest.slice(0, REQUEST_CHARS);
    const at = Math.max(window.lastIndexOf("\n"), window.lastIndexOf(" "));
    const cut = at > REQUEST_CHARS / 2 ? at : REQUEST_CHARS;
    out.push(rest.slice(0, cut));
    rest = rest.slice(cut);
  }
  out.push(rest);
  return out;
}

/** Pieces in requests of about REQUEST_CHARS and at most REQUEST_TEXTS texts. */
function groups<T extends { piece: string }>(pieces: T[]): T[][] {
  const out: T[][] = [];
  let current: T[] = [];
  let size = 0;
  for (const p of pieces) {
    if (current.length && (size + p.piece.length > REQUEST_CHARS || current.length >= REQUEST_TEXTS)) {
      out.push(current);
      current = [];
      size = 0;
    }
    current.push(p);
    size += p.piece.length;
  }
  if (current.length) out.push(current);
  return out;
}

/** The name finder the operator set up (NAMES_URL), or none: the organisation's model then searches alone. */
export const nameFinderFrom = (k: { namesUrl: string | null; namesApiKey: string | null }) =>
  k.namesUrl ? new LocalNameFinder({ url: k.namesUrl, apiKey: k.namesApiKey }) : null;
