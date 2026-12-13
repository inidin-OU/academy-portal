// Highlighting a lesson text's code block (ADR 0592): a read-only CodeMirror view in the language the block names,
// coloured by class names the course design's code colours (--course-code-*) fill. Loaded only where a page has code.
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { HighlightStyle, defaultHighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { blockLanguage } from "@/components/code-languages";

/** CodeMirror's own colour groups, named as the design's code colours are (see globals.css `.cc-*`). */
const GROUPS: Record<string, string> = {
  "#708": "keyword",
  "#219": "atom",
  "#164": "atom",
  "#a11": "string",
  "#e40": "regexp",
  "#00f": "def",
  "#00c": "def",
  "#30a": "def",
  "#085": "type",
  "#167": "type",
  "#256": "meta",
  "#404740": "meta",
  "#940": "comment",
  "#f00": "invalid",
};

/**
 * The tags CodeMirror highlights, taken from its default style so no package beyond the ones the editor already
 * uses is needed; each gets the class of its colour group, the rest (bold, italic, links) their own.
 */
const classes = HighlightStyle.define(
  defaultHighlightStyle.specs.map(({ tag, color, fontWeight, fontStyle, textDecoration }) => ({
    tag,
    class: color
      ? `cc-${GROUPS[String(color)] ?? "meta"}`
      : fontWeight
        ? "cc-strong"
        : fontStyle
          ? "cc-em"
          : textDecoration === "line-through"
            ? "cc-strike"
            : "cc-link",
  })),
);

const look = EditorView.theme({
  "&": { backgroundColor: "transparent", color: "var(--course-code-fg)", fontSize: "0.875rem" },
  "&.cm-focused": { outline: "none" },
  ".cm-scroller": { fontFamily: "var(--course-code-font)", lineHeight: "1.6" },
  ".cm-content": { padding: "12px 0", caretColor: "transparent" },
  ".cm-line": { padding: "0 16px" },
  ".cm-selectionBackground, &.cm-focused .cm-selectionBackground": { backgroundColor: "var(--course-code-select)" },
});

/**
 * Shows `code` highlighted as `language` in `parent`, read-only and selectable; answers how to take it away.
 * A language we don't know shows the code plain, in the design's code colours.
 */
export function showHighlighted(parent: HTMLElement, code: string, language: string | undefined, label: string) {
  const known = blockLanguage(language);
  const view = new EditorView({
    parent,
    state: EditorState.create({
      doc: code.replace(/\n$/, ""),
      extensions: [
        EditorState.readOnly.of(true),
        EditorView.editable.of(false),
        EditorView.contentAttributes.of({ "aria-label": label, "aria-readonly": "true" }),
        known ? known.make() : [],
        syntaxHighlighting(classes),
        look,
      ],
    }),
  });
  return () => view.destroy();
}
