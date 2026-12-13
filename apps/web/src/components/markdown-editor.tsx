"use client";
// The Markdown text field of lesson texts and other formatted texts: toolbar, shortcuts, pictures and preview.

import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { usePictureField } from "@/components/author/lesson-picture-dialog";
import { askText } from "@/components/dialogs";
import { Markdown } from "@/components/markdown";
import { ReadingPage } from "@/components/reading-page";
import { CoursePreview } from "@/components/course-look";
import type { StagePicture } from "@academy/contracts";
import { asControl, ErrorText } from "@/components/ui";
import { useI18n, type MessageKey } from "@/lib/i18n";
import {
  applyEdit,
  codeBlock,
  continueList,
  link,
  linkAllowed,
  picture,
  table,
  toggleInline,
  toggleLines,
  type Edit,
  type Selection,
} from "@/lib/markdown-format";

const cx = (...c: (string | false | undefined)[]) => c.filter(Boolean).join(" ");

type Action =
  | "heading"
  | "subheading"
  | "bold"
  | "italic"
  | "bullet"
  | "numbered"
  | "quote"
  | "code"
  | "codeBlock"
  | "link"
  | "picture"
  | "table";

/** The toolbar's buttons in order: label key, what it shows, its shortcut (key on the keyboard, with Shift?). */
const TOOLS: { action: Action; label: MessageKey; glyph: ReactNode; key?: string; shift?: boolean }[] = [
  { action: "heading", label: "author.format.heading", glyph: "H2", key: "2", shift: true },
  { action: "subheading", label: "author.format.subheading", glyph: "H3", key: "3", shift: true },
  { action: "bold", label: "author.format.bold", glyph: <strong>B</strong>, key: "B" },
  { action: "italic", label: "author.format.italic", glyph: <em className="font-serif">I</em>, key: "I" },
  { action: "bullet", label: "author.format.bullets", glyph: "•", key: "8", shift: true },
  { action: "numbered", label: "author.format.numbered", glyph: "1.", key: "7", shift: true },
  { action: "quote", label: "author.format.quote", glyph: "❝", key: "9", shift: true },
  { action: "code", label: "author.format.code", glyph: <code>{"<>"}</code>, key: "E" },
  { action: "codeBlock", label: "author.format.codeBlock", glyph: <code>{"{ }"}</code> },
  { action: "link", label: "author.format.link", glyph: "🔗", key: "K" },
  { action: "picture", label: "author.format.picture", glyph: "🖼" },
  { action: "table", label: "author.format.table", glyph: "▦" },
];

/**
 * A text field for Markdown with a formatting toolbar, keyboard shortcuts and a preview that shows
 * the text exactly as learners see it (ADR 0556). The text stays Markdown, as it was stored before.
 * Takes `id` and `aria-describedby` from `Field`, like a plain text area. With `course` (a course's lesson
 * texts), pictures can be uploaded into the text: the Picture button, or dropped or pasted into the field (ADR 0562),
 * and the preview shows the text in the course's design with the reading's own picture (ADR 0592).
 */
export const MarkdownEditor = asControl(function MarkdownEditor({
  value,
  onChange,
  rows = 8,
  maxLength,
  placeholder,
  id,
  "aria-describedby": describedBy,
  course,
  stagePicture,
}: {
  value: string;
  onChange: (value: string) => void;
  rows?: number;
  maxLength?: number;
  placeholder?: string;
  id?: string;
  "aria-describedby"?: string;
  /** The course whose lesson text this is: pictures may be uploaded into it, and the preview shows its design. */
  course?: string;
  /** The reading's own picture, shown in the preview as learners see it (ADR 0592). */
  stagePicture?: StagePicture | undefined;
}) {
  const { t } = useI18n();
  const area = useRef<HTMLTextAreaElement>(null);
  const [preview, setPreview] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [focus, setFocus] = useState(0);
  const [mac, setMac] = useState(false);
  const pending = useRef<Selection | null>(null);
  const pictures = usePictureField(course, area, (url, alt, at) =>
    apply(picture(area.current?.value ?? value, at, alt, url)),
  );
  const tools = pictures.on ? TOOLS : TOOLS.filter((x) => x.action !== "picture");
  useEffect(() => setMac(/Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent)), []);
  // After a change the field made through onChange (no typing available), put the selection back.
  useEffect(() => {
    const el = area.current;
    if (el && pending.current) {
      el.setSelectionRange(pending.current.start, pending.current.end);
      pending.current = null;
    }
  }, [value]);

  /** Applies an edit as typing, so undo takes it back; where the browser can't, through onChange. */
  const apply = (edit: Edit) => {
    const el = area.current;
    if (!el) return;
    const before = el.value;
    const expected = applyEdit(before, edit);
    if (maxLength !== undefined && expected.length > maxLength) return;
    el.focus();
    el.setSelectionRange(edit.from, edit.to);
    let typed = false;
    try {
      typed = edit.insert
        ? document.execCommand("insertText", false, edit.insert)
        : edit.from === edit.to || document.execCommand("delete");
    } catch {
      typed = false;
    }
    if (typed && el.value === expected) {
      el.setSelectionRange(edit.select.start, edit.select.end);
      return;
    }
    if (el.value === before) {
      pending.current = edit.select;
      onChange(expected);
    }
  };

  const run = async (action: Action) => {
    const el = area.current;
    if (!el || preview) return;
    setError(null);
    const text = el.value;
    const sel = { start: el.selectionStart, end: el.selectionEnd };
    if (action === "link") {
      const href = await askText(t("author.format.linkPrompt"), "https://", {
        container: el.closest("dialog") ?? undefined,
      });
      if (href === null || !href.trim() || href.trim() === "https://") return el.focus();
      if (!linkAllowed(href)) {
        setError(t("author.format.linkInvalid"));
        return el.focus();
      }
      return apply(link(el.value, sel, href));
    }
    if (action === "picture") return pictures.choose();
    if (action === "bold" || action === "italic" || action === "code") return apply(toggleInline(text, sel, action));
    if (action === "codeBlock") return apply(codeBlock(text, sel));
    if (action === "table") return apply(table(text, sel, (n) => t("author.format.column", { n })));
    apply(toggleLines(text, sel, action));
  };

  const shortcut = (tool: (typeof TOOLS)[number]) =>
    tool.key ? `${mac ? "⌘" : "Ctrl"}+${tool.shift ? (mac ? "⇧" : "Shift+") : ""}${tool.key}` : undefined;
  const ariaShortcut = (tool: (typeof TOOLS)[number]) =>
    tool.key ? `${mac ? "Meta" : "Control"}+${tool.shift ? "Shift+" : ""}${tool.key}` : undefined;

  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing) return;
    const mod = mac ? e.metaKey : e.ctrlKey;
    if (mod && !e.altKey) {
      // The physical key for digits (Shift changes the character), the letter for the others.
      const pressed = /^Digit\d$/.test(e.code) ? e.code.slice(5) : e.key.toUpperCase();
      const tool = tools.find((x) => x.key === pressed && !!x.shift === e.shiftKey);
      if (tool) {
        e.preventDefault();
        void run(tool.action);
      }
      return;
    }
    if (e.key === "Enter" && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const edit = continueList(e.currentTarget.value, {
        start: e.currentTarget.selectionStart,
        end: e.currentTarget.selectionEnd,
      });
      if (edit) {
        e.preventDefault();
        apply(edit);
      }
    }
  };

  // The toolbar is one stop for Tab; the arrow keys, Home and End move within it.
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const count = tools.length + 1;
  const onToolbarKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const next =
      e.key === "ArrowRight"
        ? (focus + 1) % count
        : e.key === "ArrowLeft"
          ? (focus - 1 + count) % count
          : e.key === "Home"
            ? 0
            : e.key === "End"
              ? count - 1
              : null;
    if (next === null) return;
    e.preventDefault();
    setFocus(next);
    buttons.current[next]?.focus();
  };

  const previewLabel = t("author.format.preview");
  return (
    <div className="rounded-lg border border-slate-300 bg-white shadow-sm focus-within:border-teal-500 focus-within:ring-2 focus-within:ring-teal-100 dark:border-slate-700 dark:bg-slate-900 dark:focus-within:ring-brand-700">
      <div
        role="toolbar"
        aria-label={t("author.format.toolbar")}
        aria-controls={id}
        onKeyDown={onToolbarKey}
        className="flex flex-wrap items-center gap-0.5 border-b border-slate-200 p-1 dark:border-slate-700"
      >
        {tools.map((tool, i) => {
          const label = t(tool.label);
          const keys = shortcut(tool);
          return (
            <button
              key={tool.action}
              ref={(b) => {
                buttons.current[i] = b;
              }}
              type="button"
              tabIndex={focus === i ? 0 : -1}
              aria-label={label}
              aria-keyshortcuts={ariaShortcut(tool)}
              title={keys ? `${label} (${keys})` : label}
              disabled={preview}
              onFocus={() => setFocus(i)}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => void run(tool.action)}
              className="min-h-9 min-w-9 rounded-md px-2 text-sm text-slate-700 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-brand-500 disabled:opacity-40 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <span aria-hidden>{tool.glyph}</span>
            </button>
          );
        })}
        <button
          ref={(b) => {
            buttons.current[tools.length] = b;
          }}
          type="button"
          tabIndex={focus === tools.length ? 0 : -1}
          aria-pressed={preview}
          onFocus={() => setFocus(tools.length)}
          onClick={() => {
            setError(null);
            setPreview((v) => !v);
          }}
          className={cx(
            "ml-auto min-h-9 rounded-md px-3 text-sm font-medium focus-visible:outline-2 focus-visible:outline-brand-500",
            preview
              ? "bg-brand-100 text-brand-700 dark:bg-slate-700 dark:text-slate-100"
              : "text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800",
          )}
        >
          {previewLabel}
        </button>
      </div>
      <textarea
        ref={area}
        id={id}
        aria-describedby={describedBy}
        rows={rows}
        maxLength={maxLength}
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={onKey}
        {...pictures.fieldProps}
        className={cx(
          preview ? "hidden" : "block",
          "w-full resize-y rounded-b-lg bg-transparent px-3 py-2 font-mono text-sm leading-relaxed focus:outline-none",
        )}
      />
      {preview && (
        <section
          aria-label={previewLabel}
          tabIndex={0}
          className="max-h-[32rem] min-h-32 overflow-y-auto px-4 py-3 focus-visible:outline-2 focus-visible:outline-brand-500"
        >
          {value.trim() && course ? (
            <CoursePreview courseId={course}>
              <ReadingPage body={value} picture={stagePicture} />
            </CoursePreview>
          ) : value.trim() ? (
            <Markdown mascot className="min-w-0 break-words text-course-text">
              {value}
            </Markdown>
          ) : (
            <p className="text-sm text-slate-500">{t("author.format.previewEmpty")}</p>
          )}
        </section>
      )}
      {error && (
        <div className="px-2 pb-2">
          <ErrorText error={error} />
        </div>
      )}
      {pictures.elements}
    </div>
  );
});
