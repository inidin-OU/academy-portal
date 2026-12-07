"use client";

import { useEffect, useRef } from "react";
import { EditorView, basicSetup } from "codemirror";
import { Compartment, EditorState, type Extension } from "@codemirror/state";
import { keymap } from "@codemirror/view";
import { indentWithTab } from "@codemirror/commands";
import { markdown } from "@codemirror/lang-markdown";
import { python } from "@codemirror/lang-python";
import { javascript } from "@codemirror/lang-javascript";
import { php } from "@codemirror/lang-php";
import { StreamLanguage } from "@codemirror/language";
import { go } from "@codemirror/legacy-modes/mode/go";
import { java } from "@codemirror/legacy-modes/mode/clike";
import { powerShell } from "@codemirror/legacy-modes/mode/powershell";
import { cobol } from "@codemirror/legacy-modes/mode/cobol";
import { css } from "@codemirror/legacy-modes/mode/css";
import { html } from "@codemirror/legacy-modes/mode/xml";
import { sqlite } from "@codemirror/legacy-modes/mode/sql";
import { yaml } from "@codemirror/legacy-modes/mode/yaml";
import * as Y from "yjs";
import { yCollab } from "y-codemirror.next";
import type { Awareness } from "y-protocols/awareness";
import type { LabLanguage } from "@academy/contracts";

export type EditorLanguage = "markdown" | "html" | "css" | "sql" | "yaml" | LabLanguage;

// The legacy modes are typed against @codemirror/streamparser, the same shape as StreamLanguage expects.
const legacy = (parser: unknown) => StreamLanguage.define(parser as Parameters<typeof StreamLanguage.define>[0]);

const languages: Record<EditorLanguage, () => Extension> = {
  markdown: () => markdown(),
  python: () => python(),
  javascript: () => javascript(),
  go: () => legacy(go),
  java: () => legacy(java),
  powershell: () => legacy(powerShell),
  cobol: () => legacy(cobol),
  // PHP within HTML, as a page mixes them.
  php: () => php(),
  sql: () => legacy(sqlite),
  html: () => legacy(html),
  css: () => legacy(css),
  // The workplace lab's scenarios (ADR 0549).
  yaml: () => legacy(yaml),
};

const theme = EditorView.theme({
  "&": { fontSize: "14px", height: "100%" },
  ".cm-scroller": { fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace", lineHeight: "1.6" },
  ".cm-content": { padding: "12px 0" },
  "&.cm-focused": { outline: "none" },
});

/**
 * CodeMirror 6 editor. With a shared Y.Text it is collaborative (remote
 * cursors and selections from awareness, per-user undo); without one it is
 * a plain local editor.
 */
export function CodeEditor({
  language,
  ytext,
  awareness,
  readOnly = false,
  initial = "",
  onChange,
  label,
  className,
}: {
  language: EditorLanguage;
  ytext?: Y.Text;
  awareness?: Awareness;
  readOnly?: boolean;
  initial?: string;
  onChange?: (text: string) => void;
  label: string;
  className?: string;
}) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const editable = useRef(new Compartment());
  const labelled = useRef(new Compartment());
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  useEffect(() => {
    const extensions = [
      basicSetup,
      keymap.of([indentWithTab]),
      languages[language](),
      theme,
      EditorView.lineWrapping,
      labelled.current.of(EditorView.contentAttributes.of({ "aria-label": label })),
      editable.current.of([EditorView.editable.of(!readOnly), EditorState.readOnly.of(readOnly)]),
      EditorView.updateListener.of((u) => u.docChanged && onChangeRef.current?.(u.state.doc.toString())),
    ];
    if (ytext && awareness) extensions.push(yCollab(ytext, awareness, { undoManager: new Y.UndoManager(ytext) }));
    view.current = new EditorView({
      parent: host.current!,
      state: EditorState.create({ doc: ytext ? ytext.toString() : initial, extensions }),
    });
    return () => {
      view.current?.destroy();
      view.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- initial is only the starting text (rebuilding on it would drop the cursor and undo), and readOnly and label are kept current by the effects below without a rebuild.
  }, [ytext, awareness, language]);

  useEffect(() => {
    view.current?.dispatch({
      effects: editable.current.reconfigure([EditorView.editable.of(!readOnly), EditorState.readOnly.of(readOnly)]),
    });
  }, [readOnly]);

  // The label follows the language without rebuilding the editor.
  useEffect(() => {
    view.current?.dispatch({
      effects: labelled.current.reconfigure(EditorView.contentAttributes.of({ "aria-label": label })),
    });
  }, [label]);

  return <div ref={host} className={className} data-testid="code-editor" />;
}
