import { marked } from "marked";
import sanitizeHtml from "sanitize-html";

/*
 * An organisation's own legal texts written in the portal (ADR 0350). They become public on its
 * profile on the website, so the API renders and sanitises them itself on saving: HTML a client
 * sends is never taken. The rules are the admin console's for the operator's own texts
 * (renderLegalMarkdown, ADR 0280), so both kinds of text have the same plain structure.
 */

/** Markdown as HTML the portal and the website show: headings from h2, paragraphs, lists, tables, links, emphasis. */
export function renderLegalMarkdown(markdown: string): string {
  const raw = marked.parse(markdown, { async: false, gfm: true, breaks: false });
  return sanitizeHtml(raw, {
    allowedTags: [
      "h2",
      "h3",
      "h4",
      "p",
      "br",
      "strong",
      "b",
      "em",
      "i",
      "u",
      "ul",
      "ol",
      "li",
      "a",
      "blockquote",
      "hr",
      "code",
      "table",
      "thead",
      "tbody",
      "tr",
      "th",
      "td",
    ],
    allowedAttributes: { a: ["href", "target", "rel"] },
    allowedSchemes: ["http", "https", "mailto"],
    allowedSchemesAppliedToAttributes: ["href"],
    allowProtocolRelative: false,
    transformTags: {
      h1: "h2",
      h5: "h4",
      h6: "h4",
      a: (tagName, attribs) => {
        const href = (attribs.href ?? "").trim();
        const kept: Record<string, string> = /^https?:/i.test(href)
          ? { href, target: "_blank", rel: "noopener noreferrer" }
          : { href };
        return { tagName, attribs: kept };
      },
    },
  }).trim();
}
