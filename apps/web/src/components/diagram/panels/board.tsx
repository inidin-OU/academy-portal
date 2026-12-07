"use client";

/** The board panel with its SmartRules, and a node's summary for readers. */

import Link from "next/link";
import { useContext } from "react";
import { type DiagramFile, type DiagramRules, type NodeValue } from "@academy/contracts";
import { useI18n } from "@/lib/i18n";
import { Icon } from "../look";
import { PRIO, type Relation, type ShapeData } from "../model";
import { PRIO_STYLE, Attach, linkKey, KIND_ICON, HREF, Chip, Section } from "./common";

/** The right column without a selection: counts and totals, the SmartRules, the formulas, the markers. */
export function BoardPanel({
  counts,
  totals,
  rules,
  onRules,
  money,
}: {
  counts: { label: string; value: number }[];
  totals: { cost: number | null; budget: number | null };
  rules: DiagramRules;
  onRules: (rules: DiagramRules) => void;
  money: (n: number) => string;
}) {
  const { t } = useI18n();
  return (
    <>
      <Section title={t("diagrams.board.title")}>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
          {counts.map((c) => (
            <div key={c.label} className="contents">
              <dt className="text-slate-500">{c.label}</dt>
              <dd className="font-semibold tabular-nums">{c.value}</dd>
            </div>
          ))}
          {totals.cost != null && (
            <>
              <dt className="text-slate-500">{t("diagrams.board.total")}</dt>
              <dd
                className={`font-semibold tabular-nums ${totals.budget != null && totals.cost > totals.budget ? "text-red-700" : ""}`}
              >
                {money(totals.cost)}
              </dd>
            </>
          )}
          {totals.budget != null && (
            <>
              <dt className="text-slate-500">{t("diagrams.panel.budget")}</dt>
              <dd className="font-semibold tabular-nums">{money(totals.budget)}</dd>
            </>
          )}
        </dl>
      </Section>
      <Section title={t("diagrams.rules.title")}>
        {(["formulas", "budget", "priority", "done"] as const).map((rule) => (
          <label
            key={rule}
            className="flex cursor-pointer gap-2.5 rounded-lg border border-slate-200 p-2.5 dark:border-slate-700"
          >
            <input
              type="checkbox"
              className="mt-0.5 accent-teal-600"
              checked={rules[rule]}
              onChange={(e) => onRules({ ...rules, [rule]: e.target.checked })}
            />
            <span>
              <span className="block text-sm font-medium">{t(`diagrams.rules.${rule}`)}</span>
              <span className="block text-xs text-slate-500">{t(`diagrams.rules.${rule}Text`)}</span>
            </span>
          </label>
        ))}
      </Section>
      <Section title={t("diagrams.board.formulas")}>
        <ul className="space-y-2">
          {(["sum", "own", "buffer", "count", "max", "rest"] as const).map((ex) => (
            <li key={ex}>
              <code className="inline-block max-w-full rounded bg-brand-50 px-1.5 py-0.5 font-mono text-xs break-all text-brand-600">
                {t(`diagrams.formula.examples.${ex}`)}
              </code>
              <span className="block pl-0.5 text-xs text-slate-500">{t(`diagrams.formula.examples.${ex}Text`)}</span>
            </li>
          ))}
        </ul>
        <p className="text-xs text-slate-500">{t("diagrams.formula.help")}</p>
      </Section>
      <Section title={t("diagrams.board.legend")}>
        <div className="flex flex-wrap gap-1.5">
          {[1, 2, 3].map((i) => (
            <Chip key={i} className={PRIO_STYLE[i]}>
              <Icon name="flag" className="size-2.5" />
              {t(`diagrams.priority.${PRIO[i]!}`)}
            </Chip>
          ))}
          <Chip className="border-green-300 text-green-800">
            <Icon name="check" className="size-2.5" />
            {t("diagrams.status.done")}
          </Chip>
        </div>
        <p className="text-xs text-slate-500">{t("diagrams.board.dependencies")}</p>
      </Section>
    </>
  );
}

/** What a node says, for looking at only: learners in a course, or the canvas while presenting. */
export function NodeSummary({
  data,
  result,
  rules,
  money,
  relations,
  nameOf,
  onSelect,
  links,
}: {
  data: ShapeData;
  result: NodeValue | undefined;
  rules: DiagramRules;
  money: (n: number) => string;
  relations: Relation[];
  nameOf: (id: string) => string;
  onSelect: (id: string) => void;
  /** Whether linked content opens (trainers); learners see its title. */
  links: boolean;
}) {
  const { t } = useI18n();
  const attach = useContext(Attach);
  const value = result?.value ?? null;
  const files = data.files.map((id) => attach?.files.get(id)).filter((f): f is DiagramFile => Boolean(f));
  return (
    <>
      <div className="border-b border-slate-200 px-4 pt-4 pb-3 dark:border-slate-700">
        <h3 className="text-base font-semibold break-words whitespace-pre-wrap">
          {data.label.trim() || t("diagrams.panel.unnamed")}
        </h3>
        <div className="mt-2 flex flex-wrap gap-1">
          <Chip
            className={data.status === "done" ? "border-green-300 text-green-800" : "border-slate-300 text-slate-600"}
          >
            {t(`diagrams.status.${data.status}`)}
          </Chip>
          {rules.priority && data.prio > 0 && (
            <Chip className={PRIO_STYLE[data.prio]}>
              <Icon name="flag" className="size-2.5" />
              {t(`diagrams.priority.${PRIO[data.prio]!}`)}
            </Chip>
          )}
          {result?.error ? (
            <Chip className="border-red-300 text-red-700">ƒ {t("diagrams.chips.error")}</Chip>
          ) : (
            value != null && <Chip className="border-brand-200 text-brand-600 tabular-nums">{money(value)}</Chip>
          )}
          {rules.budget && data.budget != null && value != null && (
            <Chip className={value > data.budget ? "border-red-300 text-red-700" : "border-green-300 text-green-800"}>
              {value > data.budget
                ? t("diagrams.chips.over", { amount: money(value - data.budget) })
                : t("diagrams.chips.within")}
            </Chip>
          )}
        </div>
      </div>
      {data.tags.length > 0 && (
        <Section title={t("diagrams.panel.tags")}>
          <div className="flex flex-wrap gap-1.5">
            {data.tags.map((tg) => (
              <span key={tg} className="rounded-full bg-brand-50 px-2.5 py-0.5 text-xs font-semibold text-brand-600">
                #{tg}
              </span>
            ))}
          </div>
        </Section>
      )}
      {data.note.trim() && (
        <Section title={t("diagrams.panel.note")}>
          <p className="text-sm break-words whitespace-pre-wrap text-slate-700 dark:text-slate-200">{data.note}</p>
        </Section>
      )}
      {data.links.length > 0 && (
        <Section title={t("diagrams.content.title")}>
          <ul className="space-y-1.5">
            {data.links.map((l) => {
              const c = attach?.linked.get(linkKey(l));
              return (
                <li key={linkKey(l)} className="flex items-center gap-2 text-xs">
                  <Icon name={KIND_ICON[l.kind]} className="size-4 text-brand-600" />
                  {c && links ? (
                    <Link
                      href={HREF[l.kind](l.id)}
                      target="_blank"
                      rel="noopener"
                      className="min-w-0 flex-1 truncate font-medium hover:text-brand-600"
                    >
                      {c.title}
                    </Link>
                  ) : (
                    <span className={`min-w-0 flex-1 truncate ${c ? "font-medium" : "text-slate-400 italic"}`}>
                      {c ? c.title : t("diagrams.content.gone")}
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        </Section>
      )}
      {files.length > 0 && (
        <Section title={t("diagrams.files.title")}>
          <ul className="space-y-1.5">
            {files.map((f) => (
              <li key={f.id}>
                <button
                  type="button"
                  onClick={() => attach?.download(f)}
                  className="flex w-full items-center gap-2 text-left text-xs font-medium hover:text-brand-600"
                >
                  <Icon name="file" className="size-4 text-slate-500" />
                  <span className="min-w-0 flex-1 truncate">{f.filename}</span>
                  <span className="shrink-0 text-[11px] text-teal-700">{t("diagrams.files.download")}</span>
                </button>
              </li>
            ))}
          </ul>
        </Section>
      )}
      {relations.length > 0 && (
        <Section title={t("diagrams.panel.relations")}>
          <ul className="space-y-1.5">
            {relations.map((r) => (
              <li key={r.edgeId} className="flex items-center gap-2 text-xs">
                <span
                  className={`shrink-0 rounded px-1.5 text-[11px] font-semibold ${r.kind === "dependency" ? "bg-teal-50 text-teal-800" : "bg-slate-100 text-slate-600"}`}
                >
                  {r.word}
                </span>
                <button
                  type="button"
                  onClick={() => onSelect(r.other)}
                  className="min-w-0 flex-1 truncate text-left hover:text-brand-600"
                >
                  {nameOf(r.other)}
                </button>
              </li>
            ))}
          </ul>
        </Section>
      )}
    </>
  );
}
