// A post's text with its marks (bold, italic, underline, struck, code, a link): only web and mail links become links.
import { Fragment, type ReactNode } from "react";
import { ContentLink } from "@/components/external-link";

/** A text node of a post as written: its marks wrapped around it, in order; other link targets stay plain text. */
export function textNode(node: { text?: string; marks?: { type: string; attrs?: Record<string, unknown> }[] }) {
  let out: ReactNode = node.text ?? "";
  for (const m of node.marks ?? []) {
    if (m.type === "bold") out = <strong>{out}</strong>;
    else if (m.type === "italic") out = <em>{out}</em>;
    else if (m.type === "underline") out = <u>{out}</u>;
    else if (m.type === "strike") out = <s>{out}</s>;
    else if (m.type === "code") out = <code>{out}</code>;
    else if (m.type === "link" && typeof m.attrs?.href === "string" && /^(https?:|mailto:)/i.test(m.attrs.href))
      out = (
        <ContentLink href={m.attrs.href} nofollow>
          {out}
        </ContentLink>
      );
  }
  return <Fragment>{out}</Fragment>;
}
