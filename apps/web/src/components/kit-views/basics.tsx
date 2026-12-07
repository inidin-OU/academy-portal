"use client";

/** The studio's building blocks: headings, facts, lists, prose, stats, callouts and chips. */
import { useMemo, type ReactNode } from "react";
import { Badge } from "@/components/ui";

export type Tone = "slate" | "green" | "amber" | "brand";

/** A part that opens on a click; it lives in components/fold.tsx so every page can fold its parts. */
import { Fold } from "@/components/fold";
export { Fold };

/** A heading inside a part: the body's size, set apart by weight. */
export function SubHeading({ children, aside }: { children: ReactNode; aside?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">{children}</h4>
      {aside}
    </div>
  );
}

/** Label and value side by side (stacked on a phone). */
export function Facts({ children }: { children: ReactNode }) {
  return <dl className="divide-y divide-slate-100 dark:divide-slate-800/70">{children}</dl>;
}

export function Fact({ label, children }: { label: ReactNode; children: ReactNode }) {
  return (
    <div className="grid gap-1 py-2.5 first:pt-0 last:pb-0 sm:grid-cols-[11rem_minmax(0,1fr)] sm:gap-4">
      <dt className="text-xs font-medium text-slate-500 sm:pt-0.5">{label}</dt>
      <dd className="min-w-0 text-sm leading-relaxed text-slate-800 dark:text-slate-200">{children}</dd>
    </div>
  );
}

export function Bullets({ items, ordered = false }: { items: ReactNode[]; ordered?: boolean }) {
  if (!items.length) return null;
  const Tag = ordered ? "ol" : "ul";
  return (
    <Tag
      className={`${ordered ? "list-decimal" : "list-disc"} space-y-1 pl-5 text-sm leading-relaxed marker:text-slate-400`}
    >
      {items.map((x, i) => (
        <li key={i}>{x}</li>
      ))}
    </Tag>
  );
}

export const BULLET = /^\s*(?:[-•*]|\d+[.)])\s+/;

/** A model's text as paragraphs and lists: lines starting with a dash or a number become a list, the rest paragraphs. */
export function Prose({ text }: { text: string | null | undefined }) {
  const parts = useMemo(() => {
    const out: ({ kind: "p"; text: string } | { kind: "list"; ordered: boolean; items: string[] })[] = [];
    for (const raw of (text ?? "").split(/\n/)) {
      const line = raw.trim();
      if (!line) continue;
      if (BULLET.test(line)) {
        const ordered = /^\d/.test(line);
        const last = out.at(-1);
        const item = line.replace(BULLET, "");
        if (last?.kind === "list" && last.ordered === ordered) last.items.push(item);
        else out.push({ kind: "list", ordered, items: [item] });
      } else out.push({ kind: "p", text: line });
    }
    return out;
  }, [text]);
  if (!parts.length) return <span className="text-slate-400">–</span>;
  return (
    <div className="space-y-2">
      {parts.map((p, i) =>
        p.kind === "p" ? <p key={i}>{p.text}</p> : <Bullets key={i} items={p.items} ordered={p.ordered} />,
      )}
    </div>
  );
}

/** A few numbers at a glance. */
export function Stats({ items }: { items: { label: string; value: ReactNode }[] }) {
  return (
    <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
      {items.map((s) => (
        <div key={s.label} className="rounded-lg border border-slate-200 px-3 py-2 dark:border-slate-800">
          <dt className="text-xs text-slate-500">{s.label}</dt>
          <dd className="text-base font-semibold tabular-nums text-slate-900 dark:text-slate-100">{s.value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Callout({
  title,
  children,
  tone = "amber",
}: {
  title: ReactNode;
  children: ReactNode;
  tone?: "amber" | "brand";
}) {
  return (
    <div
      className={`rounded-lg border p-3 text-sm ${tone === "amber" ? "border-amber-200 bg-amber-50/70 dark:border-amber-900 dark:bg-amber-950/30" : "border-brand-200 bg-brand-50/60 dark:border-brand-900 dark:bg-brand-950/30"}`}
    >
      <div className="mb-1.5 text-sm font-semibold text-slate-900 dark:text-slate-100">{title}</div>
      {children}
    </div>
  );
}

export function Chips({ items, tone = "slate" }: { items: string[]; tone?: Tone }) {
  if (!items.length) return null;
  return (
    <span className="inline-flex flex-wrap gap-1">
      {items.map((x) => (
        <Badge key={x} tone={tone}>
          {x}
        </Badge>
      ))}
    </span>
  );
}
