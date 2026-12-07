"use client";

import { useMemo, useState } from "react";
import { HelpMarkdown, headingId, type AsideTitles } from "@/components/help-markdown";
import { splitSections, summaryOf } from "@/components/help-blocks";
import { slug, type HandbookId } from "@/help/handbooks";
import { useI18n } from "@/lib/i18n";

/** A `##` section: its anchor (as headingsOf names it), title, text and the anchors in it. */
interface Section {
  id: string;
  title: string;
  body: string;
  anchors: string[];
  /** How often each heading anchor came before the section's text, for the ids in it. */
  before: Record<string, number>;
}

const ANCHORED = /^(#{2,3})\s+(.+?)\s*#*\s*$/;

/** The anchor of a heading counted as headingsOf (help/handbooks.ts) counts it: a repeat gets -1, -2 … */
function count(seen: Map<string, number>, heading: string): string {
  const base = slug(heading.replace(/[*_`]/g, ""));
  const k = seen.get(base) ?? 0;
  seen.set(base, k + 1);
  return k ? `${base}-${k}` : base;
}

/** The page's opening text and its sections, with the anchors as the whole page would have them. */
export function sectionsOf(markdown: string): { intro: string; sections: Section[] } {
  const { intro, sections } = splitSections(markdown);
  const seen = new Map<string, number>();
  for (const line of intro.split("\n")) {
    const heading = ANCHORED.exec(line)?.[2];
    if (heading) count(seen, heading);
  }
  return {
    intro,
    sections: sections.map((s) => {
      const id = count(seen, s.title);
      const before = Object.fromEntries(seen);
      const anchors: string[] = [];
      for (const line of s.body.split("\n")) {
        const heading = ANCHORED.exec(line)?.[2];
        if (heading) anchors.push(count(seen, heading));
      }
      return { ...s, id, anchors, before };
    }),
  };
}

function Chevron({ open }: { open: boolean }) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 20 20"
      className={`mt-1 size-5 shrink-0 text-slate-400 transition-transform ${open ? "rotate-90" : ""}`}
    >
      <path
        fill="currentColor"
        d="M7.2 4.7a1 1 0 0 1 1.4 0l4.6 4.6a1 1 0 0 1 0 1.4l-4.6 4.6a1 1 0 1 1-1.4-1.4L11.1 10 7.2 6.1a1 1 0 0 1 0-1.4Z"
      />
    </svg>
  );
}

interface Shared {
  enlarge: string;
  asideTitles: AsideTitles;
  shown: HandbookId[];
  docsSite: string | null;
}

function SectionCard({
  section,
  number,
  open,
  onToggle,
  shared,
}: {
  section: Section;
  number: number;
  open: boolean;
  onToggle: () => void;
  shared: Shared;
}) {
  const summary = useMemo(() => summaryOf(section.body), [section.body]);
  const title = section.title.replace(/[*_`]/g, "");
  return (
    <section
      id={headingId(section.id)}
      className={`scroll-mt-24 rounded-2xl border bg-white shadow-sm dark:bg-slate-900 ${open ? "border-teal-300 dark:border-teal-700" : "border-slate-200 dark:border-slate-800"}`}
    >
      <h2>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={`${headingId(section.id)}-text`}
          onClick={onToggle}
          className="flex w-full items-start gap-3 rounded-2xl px-4 py-3.5 text-left hover:bg-slate-50 sm:px-6 dark:hover:bg-slate-800"
        >
          <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-teal-50 text-sm font-bold text-teal-700 dark:bg-teal-950 dark:text-teal-300">
            {number}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-lg font-semibold text-brand-600 dark:text-white">{title}</span>
            {!open && summary && (
              <span className="mt-0.5 block text-sm text-slate-500 dark:text-slate-400">{summary}</span>
            )}
          </span>
          <Chevron open={open} />
        </button>
      </h2>
      {open && (
        <div
          id={`${headingId(section.id)}-text`}
          className="border-t border-slate-100 px-4 pt-4 pb-6 text-[15px] sm:px-6 dark:border-slate-800"
        >
          <HelpMarkdown
            enlarge={shared.enlarge}
            asideTitles={shared.asideTitles}
            before={section.before}
            shown={shared.shown}
            docsSite={shared.docsSite}
          >
            {section.body}
          </HelpMarkdown>
        </div>
      )}
    </section>
  );
}

/**
 * A handbook page in parts: each `##` section a card of its own, folded to its title and first sentence
 * (or the headings it holds), so where one part ends and the next begins is plain. `part` (/help#page/part)
 * opens the section it is in, in the same render, so the help can scroll to it.
 */
export function HelpSections({
  sections,
  part,
  shown,
  docsSite,
}: {
  sections: Section[];
  part: string | undefined;
  shown: HandbookId[];
  docsSite: string | null;
}) {
  const { t } = useI18n();
  const holding = (anchor: string | undefined) =>
    anchor ? sections.find((s) => s.id === anchor || s.anchors.includes(anchor))?.id : undefined;
  // A page of one section has nothing to fold.
  const [opened, setOpened] = useState<Set<string>>(() => {
    const first = sections.length === 1 ? sections[0]?.id : holding(part);
    return new Set(first ? [first] : []);
  });
  const [linked, setLinked] = useState(part);
  if (part !== linked) {
    setLinked(part);
    const id = holding(part);
    if (id && !opened.has(id)) setOpened(new Set([...opened, id]));
  }
  const shared: Shared = {
    enlarge: t("help.enlarge"),
    asideTitles: {
      tip: t("help.aside.tip"),
      note: t("help.aside.note"),
      caution: t("help.aside.caution"),
      danger: t("help.aside.danger"),
    },
    shown,
    docsSite,
  };
  const all = sections.length > 0 && sections.every((s) => opened.has(s.id));
  const toggle = (id: string) =>
    setOpened((was) => {
      const next = new Set(was);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  if (!sections.length) return null;
  return (
    <div className="space-y-3">
      {sections.length > 1 && (
        <div className="flex items-center justify-between px-1 pt-1">
          <p className="text-xs font-semibold tracking-wide text-slate-500 uppercase dark:text-slate-400">
            {t("help.sections", { count: sections.length })}
          </p>
          <button
            type="button"
            onClick={() => setOpened(new Set(all ? [] : sections.map((s) => s.id)))}
            className="text-sm font-medium text-brand-600 hover:underline dark:text-sky-300"
          >
            {all ? t("help.closeAll") : t("help.openAll")}
          </button>
        </div>
      )}
      {sections.map((s, n) => (
        <SectionCard
          key={s.id}
          section={s}
          number={n + 1}
          open={opened.has(s.id)}
          onToggle={() => toggle(s.id)}
          shared={shared}
        />
      ))}
    </div>
  );
}
