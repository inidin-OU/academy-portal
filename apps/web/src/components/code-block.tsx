"use client";
/**
 * A code block of a lesson text (ADR 0592): its language and a copy button above, the code highlighted in the course
 * design's code colours below. Shown plain at once; CodeMirror is loaded only when a page has a code block.
 */
import { useEffect, useRef, useState } from "react";
import { useI18n } from "@/lib/i18n";
import { blockLanguageName } from "@/components/code-block-name";

/** One code block: `language` as written after its ```, or none. */
export function CodeBlock({ code, language }: { code: string; language?: string | undefined }) {
  const { t } = useI18n();
  const host = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(false);
  const [copied, setCopied] = useState(false);
  const name = blockLanguageName(language);
  const label = name ? t("courseDesign.code.labelIn", { language: name }) : t("courseDesign.code.label");

  useEffect(() => {
    let gone = false;
    let undo: (() => void) | undefined;
    void import("@/components/code-highlight").then(({ showHighlighted }) => {
      if (gone || !host.current) return;
      undo = showHighlighted(host.current, code, language, label);
      setShown(true);
    });
    return () => {
      gone = true;
      undo?.();
    };
  }, [code, language, label]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(code.replace(/\n$/, ""));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Without the clipboard (an old browser, a page not allowed to), the code can still be selected and copied.
    }
  }

  return (
    <figure className="course-code my-4 overflow-hidden rounded-lg border border-course-code-line bg-course-code-bg">
      <figcaption className="flex items-center gap-2 border-b border-course-code-line bg-course-code-bar px-3 py-1 text-xs text-course-code-bar-fg">
        <span className="mr-auto font-medium">{name ?? t("courseDesign.code.plain")}</span>
        <button
          type="button"
          onClick={() => void copy()}
          className="rounded px-2 py-0.5 hover:bg-course-code-select focus-visible:outline-2 focus-visible:outline-current"
        >
          <span aria-live="polite">{copied ? t("courseDesign.code.copied") : t("courseDesign.code.copy")}</span>
        </button>
      </figcaption>
      <div ref={host} />
      {!shown && (
        <pre className="overflow-x-auto px-4 py-3 font-(family-name:--course-code-font) text-sm leading-relaxed text-course-code-fg">
          <code>{code.replace(/\n$/, "")}</code>
        </pre>
      )}
    </figure>
  );
}
