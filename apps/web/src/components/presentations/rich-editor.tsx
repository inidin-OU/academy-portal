"use client";

import { useEffect } from "react";
import { EditorContent, useEditor, useEditorState, type Editor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import TextAlign from "@tiptap/extension-text-align";
import { Color, FontSize, TextStyle } from "@tiptap/extension-text-style";
import type { RichNode } from "@academy/contracts";
import { Button } from "@/components/ui";
import { useI18n } from "@/lib/i18n";

/** Editor styles matching RichText, sized relative to the item's font size. */
export const RICH_CLASSES =
  "[&_.ProseMirror]:outline-none [&_p]:mb-[0.35em] [&_p]:min-h-[1em] [&_p]:leading-snug [&_h1]:mb-[0.3em] [&_h1]:text-[1.8em] [&_h1]:leading-tight [&_h1]:font-bold " +
  "[&_h2]:mb-[0.3em] [&_h2]:text-[1.4em] [&_h2]:leading-tight [&_h2]:font-bold [&_h3]:mb-[0.3em] [&_h3]:text-[1.15em] [&_h3]:font-bold " +
  "[&_ul]:mb-[0.35em] [&_ul]:list-disc [&_ul]:pl-[1.2em] [&_ol]:mb-[0.35em] [&_ol]:list-decimal [&_ol]:pl-[1.4em] [&_blockquote]:border-l-[0.15em] [&_blockquote]:pl-[0.6em] [&_blockquote]:italic";

export const FONT_SIZES = ["0.75em", "1em", "1.25em", "1.5em", "2em", "3em"] as const;
export const TEXT_COLORS = [
  "#0f172a",
  "#ffffff",
  "#0d9488",
  "#2563eb",
  "#dc2626",
  "#d97706",
  "#7c3aed",
  "#64748b",
] as const;

const extensions = [
  StarterKit.configure({
    heading: { levels: [1, 2, 3] },
    codeBlock: false,
    horizontalRule: false,
    link: { openOnClick: false },
  }),
  TextStyle,
  Color,
  FontSize,
  TextAlign.configure({ types: ["heading", "paragraph"] }),
];

/** Older text items hold Markdown-ish plain text: headings (#), bullets (-) and paragraphs. */
export function docFromPlain(text: string): RichNode {
  const content: RichNode[] = [];
  let list: RichNode | null = null;
  for (const raw of text.split("\n")) {
    const line = raw.trimEnd();
    const bullet = /^\s*[-*]\s+(.*)$/.exec(line);
    if (bullet) {
      list ??= { type: "bulletList", content: [] };
      list.content!.push({
        type: "listItem",
        content: [{ type: "paragraph", content: bullet[1] ? [{ type: "text", text: bullet[1] }] : [] }],
      });
      continue;
    }
    if (list) {
      content.push(list);
      list = null;
    }
    const heading = /^(#{1,3})\s+(.*)$/.exec(line);
    if (heading)
      content.push({
        type: "heading",
        attrs: { level: heading[1]!.length },
        content: heading[2] ? [{ type: "text", text: heading[2] }] : [],
      });
    else if (line) content.push({ type: "paragraph", content: [{ type: "text", text: line }] });
  }
  if (list) content.push(list);
  return { type: "doc", content: content.length ? content : [{ type: "paragraph" }] };
}

/**
 * Rich-text editing of one text item, in place on the canvas. Reports every change; `onDone`
 * runs on Escape. The toolbar is shown separately (see RichToolbar) and drives the same editor.
 */
export function RichEditorBox({
  doc,
  onChange,
  onDone,
  onReady,
}: {
  doc: RichNode;
  onChange: (doc: RichNode) => void;
  onDone: () => void;
  onReady: (editor: Editor | null) => void;
}) {
  const editor = useEditor({
    extensions,
    content: doc as object,
    immediatelyRender: false,
    autofocus: "end",
    onUpdate: ({ editor: e }) => onChange(e.getJSON() as RichNode),
    editorProps: {
      handleKeyDown: (_view, event) => {
        if (event.key !== "Escape") return false;
        onDone();
        return true;
      },
    },
  });
  useEffect(() => {
    onReady(editor);
    return () => onReady(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reported once per editor: onReady is the parent's state setter, and a new callback must not hand the editor over (and away) again.
  }, [editor]);
  return <EditorContent editor={editor} className={`h-full w-full cursor-text ${RICH_CLASSES}`} />;
}

const BTN = "px-2 py-1 text-xs min-w-7";

/** Formatting for the text being edited: style, headings, lists, alignment, size and colour. */
export function RichToolbar({ editor }: { editor: Editor }) {
  const { t } = useI18n();
  const state = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      bold: e.isActive("bold"),
      italic: e.isActive("italic"),
      underline: e.isActive("underline"),
      strike: e.isActive("strike"),
      h1: e.isActive("heading", { level: 1 }),
      h2: e.isActive("heading", { level: 2 }),
      h3: e.isActive("heading", { level: 3 }),
      bullets: e.isActive("bulletList"),
      numbers: e.isActive("orderedList"),
      left: e.isActive({ textAlign: "left" }),
      center: e.isActive({ textAlign: "center" }),
      right: e.isActive({ textAlign: "right" }),
      fontSize: (e.getAttributes("textStyle").fontSize as string | undefined) ?? "1em",
      color: (e.getAttributes("textStyle").color as string | undefined) ?? "",
    }),
  });
  const chain = () => editor.chain().focus();
  const toggle = (on: boolean, label: string, run: () => void, title?: string) => (
    <Button
      variant={on ? "primary" : "ghost"}
      className={BTN}
      aria-pressed={on}
      title={title}
      onMouseDown={(e) => e.preventDefault()}
      onClick={run}
    >
      {label}
    </Button>
  );
  return (
    <div
      className="flex flex-wrap items-center gap-1 rounded-lg border border-slate-200 bg-white p-1 dark:border-slate-700 dark:bg-slate-900"
      role="toolbar"
      aria-label={t("studio.presentations.rich.toolbar")}
    >
      {toggle(state.bold, "B", () => chain().toggleBold().run(), t("studio.presentations.rich.bold"))}
      {toggle(state.italic, "I", () => chain().toggleItalic().run(), t("studio.presentations.rich.italic"))}
      {toggle(state.underline, "U", () => chain().toggleUnderline().run(), t("studio.presentations.rich.underline"))}
      {toggle(state.strike, "S", () => chain().toggleStrike().run(), t("studio.presentations.rich.strike"))}
      <span className="mx-1 h-5 w-px bg-slate-200 dark:bg-slate-700" aria-hidden />
      {toggle(
        state.h1,
        "H1",
        () => chain().toggleHeading({ level: 1 }).run(),
        t("studio.presentations.rich.heading", { level: 1 }),
      )}
      {toggle(
        state.h2,
        "H2",
        () => chain().toggleHeading({ level: 2 }).run(),
        t("studio.presentations.rich.heading", { level: 2 }),
      )}
      {toggle(
        state.h3,
        "H3",
        () => chain().toggleHeading({ level: 3 }).run(),
        t("studio.presentations.rich.heading", { level: 3 }),
      )}
      {toggle(
        !state.h1 && !state.h2 && !state.h3,
        "¶",
        () => chain().setParagraph().run(),
        t("studio.presentations.rich.paragraph"),
      )}
      <span className="mx-1 h-5 w-px bg-slate-200 dark:bg-slate-700" aria-hidden />
      {toggle(state.bullets, "•", () => chain().toggleBulletList().run(), t("studio.presentations.rich.bullets"))}
      {toggle(state.numbers, "1.", () => chain().toggleOrderedList().run(), t("studio.presentations.rich.numbers"))}
      <span className="mx-1 h-5 w-px bg-slate-200 dark:bg-slate-700" aria-hidden />
      {toggle(state.left, "⇤", () => chain().setTextAlign("left").run(), t("studio.presentations.props.left"))}
      {toggle(state.center, "↔", () => chain().setTextAlign("center").run(), t("studio.presentations.props.center"))}
      {toggle(state.right, "⇥", () => chain().setTextAlign("right").run(), t("studio.presentations.props.right"))}
      <span className="mx-1 h-5 w-px bg-slate-200 dark:bg-slate-700" aria-hidden />
      <select
        aria-label={t("studio.presentations.props.fontSize")}
        value={state.fontSize}
        onChange={(e) =>
          e.target.value === "1em" ? chain().unsetFontSize().run() : chain().setFontSize(e.target.value).run()
        }
        className="rounded border border-slate-300 bg-white px-1 py-0.5 text-xs dark:border-slate-700 dark:bg-slate-900"
      >
        {FONT_SIZES.map((s) => (
          <option key={s} value={s}>
            {Math.round(parseFloat(s) * 100)} %
          </option>
        ))}
      </select>
      <span className="flex items-center gap-1 pl-1">
        {TEXT_COLORS.map((c) => (
          <button
            key={c}
            type="button"
            aria-label={c}
            aria-pressed={state.color === c}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => chain().setColor(c).run()}
            className={`size-5 rounded-full border border-slate-300 ${state.color === c ? "ring-2 ring-brand-500 ring-offset-1" : ""}`}
            style={{ background: c }}
          />
        ))}
        <input
          type="color"
          aria-label={t("studio.presentations.props.color")}
          onChange={(e) => chain().setColor(e.target.value).run()}
          className="h-5 w-7 cursor-pointer"
        />
      </span>
    </div>
  );
}
