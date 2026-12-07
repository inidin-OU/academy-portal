/**
 * Rich posts are TipTap (ProseMirror) documents. What the browser sends is rebuilt from an allow-list:
 * unknown nodes, marks and attributes are dropped, links keep only http(s) and mailto, and pictures
 * are references to files uploaded for the post — never an outside address (ADR 0083).
 */

import { HttpError } from "../errors.js";

/** One node of a rich post: its type, attributes, children, text and marks. */
export interface RichNode {
  type: string;
  attrs?: Record<string, unknown>;
  content?: RichNode[];
  text?: string;
  marks?: { type: string; attrs?: Record<string, unknown> }[];
}

const BLOCKS = new Set([
  "paragraph",
  "heading",
  "bulletList",
  "orderedList",
  "listItem",
  "blockquote",
  "codeBlock",
  "horizontalRule",
  "hardBreak",
  "communityImage",
  "text",
]);
const MARKS = new Set(["bold", "italic", "strike", "underline", "code", "link"]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_NODES = 5000,
  MAX_DEPTH = 20,
  MAX_TEXT = 20000,
  MAX_JSON = 200_000;

const safeHref = (v: unknown): string | null => {
  if (typeof v !== "string" || v.length > 2000) return null;
  try {
    const u = new URL(v);
    return ["http:", "https:", "mailto:"].includes(u.protocol) ? u.toString() : null;
  } catch {
    return null;
  }
};

/** A text node with its allowed marks (links only to safe addresses); null for no text. */
function textNode(node: RichNode): (RichNode & { text: string }) | null {
  if (typeof node.text !== "string" || !node.text) return null;
  const marks = (Array.isArray(node.marks) ? node.marks : []).flatMap((m) => {
    if (!m || !MARKS.has(m.type)) return [];
    if (m.type !== "link") return [{ type: m.type }];
    const href = safeHref(m.attrs?.href);
    return href ? [{ type: "link", attrs: { href } }] : [];
  });
  return marks.length ? { type: "text", text: node.text, marks } : { type: "text", text: node.text };
}

/** A picture: a reference to a file uploaded for the post, with its alt text; null for anything else. */
function imageNode(node: RichNode): (RichNode & { attrs: { fileId: string; alt: string } }) | null {
  const fileId = node.attrs?.fileId;
  if (typeof fileId !== "string" || !UUID.test(fileId)) return null;
  const alt = typeof node.attrs?.alt === "string" ? node.attrs.alt.slice(0, 200) : "";
  return { type: "communityImage", attrs: { fileId: fileId.toLowerCase(), alt } };
}

/** The attributes a block keeps: a heading's level, an ordered list's start, a code block's language. */
function blockAttrs(node: RichNode): Record<string, unknown> {
  const attrs: Record<string, unknown> = {};
  if (node.type === "heading") attrs.level = [2, 3].includes(Number(node.attrs?.level)) ? Number(node.attrs?.level) : 2;
  if (node.type === "orderedList" && Number.isInteger(node.attrs?.start) && (node.attrs!.start as number) > 0)
    attrs.start = Math.min(node.attrs!.start as number, 10000);
  if (
    node.type === "codeBlock" &&
    typeof node.attrs?.language === "string" &&
    /^[a-z0-9+#-]{1,20}$/i.test(node.attrs.language)
  )
    attrs.language = node.attrs.language;
  return attrs;
}

/** A cleaned post: the rebuilt document, its plain text and the files it shows. */
export interface CleanDoc {
  doc: RichNode;
  text: string;
  images: string[];
}

/** Rebuilds a post from the allow-list; refuses one too long, too deep, empty or of another format. */
export function cleanDoc(input: unknown): CleanDoc {
  if (JSON.stringify(input ?? null).length > MAX_JSON)
    throw new HttpError(413, "community_too_long", "this post is too long");
  let nodes = 0,
    length = 0;
  const images: string[] = [],
    text: string[] = [];
  const bad = () => new HttpError(400, "community_bad_doc", "the post's format is not supported");
  const walk = (n: unknown, depth: number): RichNode | null => {
    if (!n || typeof n !== "object" || ++nodes > MAX_NODES || depth > MAX_DEPTH) throw bad();
    const node = n as RichNode;
    if (!BLOCKS.has(node.type)) return null;
    if (node.type === "text") {
      const kept = textNode(node);
      if (kept) {
        length += kept.text.length;
        text.push(kept.text);
      }
      return kept;
    }
    if (node.type === "communityImage") {
      const kept = imageNode(node);
      if (kept) images.push(kept.attrs.fileId);
      return kept;
    }
    if (node.type === "hardBreak") {
      text.push("\n");
      return { type: "hardBreak" };
    }
    if (node.type === "horizontalRule") return { type: "horizontalRule" };
    const attrs = blockAttrs(node);
    const content = (Array.isArray(node.content) ? node.content : [])
      .map((c) => walk(c, depth + 1))
      .filter((c): c is RichNode => !!c);
    if (["paragraph", "heading", "blockquote", "codeBlock", "listItem"].includes(node.type)) text.push("\n");
    return { type: node.type, ...(Object.keys(attrs).length ? { attrs } : {}), ...(content.length ? { content } : {}) };
  };
  const root = input as RichNode;
  if (!root || root.type !== "doc" || !Array.isArray(root.content)) throw bad();
  const content = root.content.map((c) => walk(c, 1)).filter((c): c is RichNode => !!c);
  if (length > MAX_TEXT) throw new HttpError(413, "community_too_long", "this post is too long");
  const plain = text
    .join("")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  if (!plain && !images.length) throw new HttpError(400, "community_empty", "write something first");
  return { doc: { type: "doc", content }, text: plain.slice(0, MAX_TEXT), images: [...new Set(images)] };
}
