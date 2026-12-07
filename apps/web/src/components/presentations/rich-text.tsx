import { cloneElement, isValidElement, type CSSProperties, type ReactElement, type ReactNode } from "react";
import type { DeckEffect, RichNode } from "@academy/contracts";
import { ContentLink } from "@/components/external-link";

/**
 * Shows a rich-text document from the canvas editor without the editor: plain React elements, so
 * presenting stays light and nothing in the document can inject markup. Sizes are relative to the
 * text item's font size, so text scales with the camera.
 */

const safeColor = (v: unknown) =>
  typeof v === "string" && /^(#[0-9a-fA-F]{3,8}|rgba?\([\d\s.,%]+\))$/.test(v) ? v : undefined;
const safeSize = (v: unknown) => (typeof v === "string" && /^\d+(\.\d+)?(em|%)$/.test(v) ? v : undefined);
const safeHref = (v: unknown) => (typeof v === "string" && /^(https?:|mailto:)/i.test(v) ? v : undefined);
const align = (n: RichNode): "left" | "center" | "right" | "justify" | undefined => {
  const a = n.attrs?.textAlign;
  return a === "left" || a === "center" || a === "right" || a === "justify" ? a : undefined;
};

function marked(node: RichNode, key: number): ReactNode {
  let out: ReactNode = node.text ?? "";
  for (const mark of node.marks ?? []) {
    switch (mark.type) {
      case "bold":
        out = <strong>{out}</strong>;
        break;
      case "italic":
        out = <em>{out}</em>;
        break;
      case "underline":
        out = <u>{out}</u>;
        break;
      case "strike":
        out = <s>{out}</s>;
        break;
      case "code":
        out = <code className="rounded bg-black/5 px-[0.2em]">{out}</code>;
        break;
      case "link": {
        const href = safeHref(mark.attrs?.href);
        if (href) {
          out = (
            <ContentLink href={href} className="underline">
              {out}
            </ContentLink>
          );
        }
        break;
      }
      case "textStyle": {
        const color = safeColor(mark.attrs?.color);
        const fontSize = safeSize(mark.attrs?.fontSize);
        if (color || fontSize) out = <span style={{ color, fontSize }}>{out}</span>;
        break;
      }
    }
  }
  return <span key={key}>{out}</span>;
}

function block(node: RichNode, key: number): ReactNode {
  const children = (node.content ?? []).map((c, i) => (c.type === "text" ? marked(c, i) : block(c, i)));
  const style = { textAlign: align(node) };
  switch (node.type) {
    case "doc":
      return <>{children}</>;
    case "paragraph":
      return (
        <p key={key} className="mb-[0.35em] min-h-[1em] leading-snug last:mb-0" style={style}>
          {children}
        </p>
      );
    case "heading": {
      const level = Number(node.attrs?.level) || 1;
      const size = level === 1 ? "text-[1.8em]" : level === 2 ? "text-[1.4em]" : "text-[1.15em]";
      return (
        <div
          key={key}
          role="heading"
          aria-level={level}
          className={`mb-[0.3em] leading-tight font-bold ${size}`}
          style={style}
        >
          {children}
        </div>
      );
    }
    case "bulletList":
      return (
        <ul key={key} className="mb-[0.35em] list-disc space-y-[0.1em] pl-[1.2em]">
          {children}
        </ul>
      );
    case "orderedList":
      return (
        <ol key={key} className="mb-[0.35em] list-decimal space-y-[0.1em] pl-[1.4em]">
          {children}
        </ol>
      );
    case "listItem":
      return <li key={key}>{children}</li>;
    case "blockquote":
      return (
        <blockquote key={key} className="mb-[0.35em] border-l-[0.15em] border-current/30 pl-[0.6em] italic">
          {children}
        </blockquote>
      );
    case "codeBlock":
      return (
        <pre key={key} className="mb-[0.35em] rounded bg-black/5 p-[0.4em] text-[0.85em] whitespace-pre-wrap">
          {children}
        </pre>
      );
    case "hardBreak":
      return <br key={key} />;
    case "horizontalRule":
      return <hr key={key} className="my-[0.4em] border-current/30" />;
    default:
      return null;
  }
}

/** How a line not yet reached stands: invisible, and lowered or smaller for those effects. */
const waiting = (effect: DeckEffect | undefined): CSSProperties => ({
  opacity: 0,
  transform: effect === "rise" ? "translateY(0.6em)" : effect === "zoom" ? "scale(0.85)" : undefined,
});
const MOVE = "opacity 0.5s ease, transform 0.5s cubic-bezier(0.2, 0.8, 0.2, 1)";

/** A line of the document with the look of its stage: there, or still to come. */
function staged(node: ReactNode, shown: boolean, effect: DeckEffect | undefined) {
  if (!isValidElement(node)) return node;
  const el = node as ReactElement<{ style?: CSSProperties }>;
  return cloneElement(el, { style: { ...el.props.style, transition: MOVE, ...(shown ? {} : waiting(effect)) } });
}

/**
 * The document; with `revealed`, only that many of its lines show (paragraphs and headings, and
 * each point of a list), the others wait in place, so the box keeps its layout while they come.
 */
export function RichText({ doc, revealed, effect }: { doc: RichNode; revealed?: number; effect?: DeckEffect }) {
  if (revealed === undefined) return <>{block(doc, 0)}</>;
  let line = 0;
  return (
    <>
      {(doc.content ?? []).map((b, i) => {
        if (b.type !== "bulletList" && b.type !== "orderedList") return staged(block(b, i), line++ < revealed, effect);
        const list = block({ ...b, content: [] }, i) as ReactElement<{ children?: ReactNode }>;
        const points = (b.content ?? []).map((p, k) => staged(block(p, k), line++ < revealed, effect));
        if (!b.content?.length) line++;
        return cloneElement(list, {}, points);
      })}
    </>
  );
}
