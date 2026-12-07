/**
 * A small streaming XML reader for the parts of a spreadsheet (ADR 0473): elements, their
 * attributes and text, fed in pieces of any size. It knows no DTD: a document type or an entity
 * declaration stops it (no XXE, no entity bombs), and only the five predefined entities and
 * character references are decoded. Comments, processing instructions and CDATA are handled.
 */

export interface XmlHandler {
  open(name: string, attrs: Record<string, string>, selfClosing: boolean): void;
  close(name: string): void;
  text(text: string): void;
}

export class XmlRefused extends Error {}

const NAMED: Record<string, string> = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" };

/** `&lt;`, `&#228;`, `&#xE4;` decoded; any other entity is kept as written (it is never resolved). */
export function decodeEntities(text: string): string {
  if (!text.includes("&")) return text;
  return text.replace(/&(#x[0-9a-fA-F]{1,6}|#[0-9]{1,7}|[a-zA-Z]{2,4});/g, (m, ref: string) => {
    if (ref[0] !== "#") return NAMED[ref] ?? m;
    const code = ref[1] === "x" ? parseInt(ref.slice(2), 16) : parseInt(ref.slice(1), 10);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : m;
  });
}

const ATTR = /([^\s=/]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;

/** The longest piece of markup (a tag, a comment) held while waiting for its end. */
const MAX_MARKUP = 1 << 20;

export class XmlStream {
  private buffer = "";

  constructor(private readonly handler: XmlHandler) {}

  /** A piece of the document; complete markup in it is handed on, the rest waits for the next piece. */
  write(piece: string): void {
    this.buffer += piece;
    let at = 0;
    const b = this.buffer;
    for (;;) {
      const lt = b.indexOf("<", at);
      if (lt < 0) {
        // Text up to the end; keep a trailing "&…" that may be an entity cut in two.
        const amp = b.lastIndexOf("&");
        const keep = amp >= at && !b.slice(amp).includes(";") ? amp : b.length;
        if (keep > at) this.handler.text(decodeEntities(b.slice(at, keep)));
        at = keep;
        break;
      }
      if (lt > at) this.handler.text(decodeEntities(b.slice(at, lt)));
      const end = this.markupEnd(b, lt);
      if (end < 0) {
        at = lt;
        break;
      }
      this.markup(b.slice(lt, end));
      at = end;
    }
    this.buffer = b.slice(at);
    if (this.buffer.length > MAX_MARKUP) throw new XmlRefused("markup too long");
  }

  /** The end of the document: nothing may be left open. */
  end(): void {
    if (this.buffer.trim()) {
      if (this.buffer.includes("<")) throw new XmlRefused("unfinished markup");
      this.handler.text(decodeEntities(this.buffer));
    }
    this.buffer = "";
  }

  /** Where the markup starting at `lt` ends (just after it), or -1 when it isn't complete yet. */
  private markupEnd(b: string, lt: number): number {
    if (b.startsWith("<!--", lt)) {
      const e = b.indexOf("-->", lt + 4);
      return e < 0 ? -1 : e + 3;
    }
    if (b.startsWith("<![CDATA[", lt)) {
      const e = b.indexOf("]]>", lt + 9);
      return e < 0 ? -1 : e + 3;
    }
    if (b.startsWith("<?", lt)) {
      const e = b.indexOf("?>", lt + 2);
      return e < 0 ? -1 : e + 2;
    }
    // A tag ends at the first ">" outside quotes.
    let quote = "";
    for (let i = lt + 1; i < b.length; i++) {
      const c = b[i];
      if (quote) {
        if (c === quote) quote = "";
      } else if (c === '"' || c === "'") quote = c;
      else if (c === ">") return i + 1;
    }
    return -1;
  }

  private markup(m: string): void {
    if (m.startsWith("<!--") || m.startsWith("<?")) return;
    if (m.startsWith("<![CDATA[")) return this.handler.text(m.slice(9, -3));
    // A document type may declare entities (XXE, entity bombs): such a part isn't read at all.
    if (m.startsWith("<!")) throw new XmlRefused("document type or declaration");
    if (m.startsWith("</")) return this.handler.close(m.slice(2, -1).trim());
    const selfClosing = m.endsWith("/>");
    const inner = m.slice(1, selfClosing ? -2 : -1);
    const space = inner.search(/\s/);
    const name = space < 0 ? inner : inner.slice(0, space);
    const attrs: Record<string, string> = {};
    if (space >= 0)
      for (const a of inner.slice(space).matchAll(ATTR)) attrs[a[1]!] = decodeEntities(a[2] ?? a[3] ?? "");
    this.handler.open(name, attrs, selfClosing);
    if (selfClosing) this.handler.close(name);
  }
}
