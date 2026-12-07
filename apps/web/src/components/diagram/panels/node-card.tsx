"use client";

/** The info card of one node: amounts, its outcome, relations and the card itself. */

import { useState, type ReactNode } from "react";
import {
  diagramColors,
  diagramShapes,
  diagramStatuses,
  type DiagramRules,
  type DiagramShape,
  type DiagramStatus,
  type NodeValue,
} from "@academy/contracts";
import { Button, Field, Input, Select, Textarea } from "@/components/ui";
import { useI18n } from "@/lib/i18n";
import { ICONS, Icon, PALETTE, isIcon } from "../look";
import { PRIO, type Relation, type ShapeData } from "../model";
import { Section } from "./common";
import { Attached } from "./content";

export const decimalComma = (locale: string) => new Intl.NumberFormat(locale).format(1.5).includes(",");

/** An amount in euros as typed (in the reader's way of writing decimals); empty means none. */
export function AmountInput({
  value,
  onChange,
  min,
  placeholder,
}: {
  value: number | null;
  onChange: (v: number | null) => void;
  min?: number;
  placeholder?: string;
}) {
  const { locale } = useI18n();
  const comma = decimalComma(locale);
  const [draft, setDraft] = useState(value == null ? "" : comma ? String(value).replace(".", ",") : String(value));
  const parse = (text: string): number | null | undefined => {
    const s = text.replace(/[\s €]/g, "");
    if (!s) return null;
    const n = Number(comma ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, ""));
    return Number.isFinite(n) && Math.abs(n) <= 1e9 && (min === undefined || n >= min) ? n : undefined;
  };
  const parsed = parse(draft);
  return (
    <div
      className={`flex overflow-hidden rounded-lg border bg-white dark:bg-slate-900 ${parsed === undefined ? "border-red-400" : "border-slate-300 dark:border-slate-600"}`}
    >
      <input
        inputMode="decimal"
        value={draft}
        placeholder={placeholder ?? "0"}
        aria-invalid={parsed === undefined}
        onChange={(e) => {
          setDraft(e.target.value);
          const v = parse(e.target.value);
          if (v !== undefined) onChange(v);
        }}
        className="min-w-0 flex-1 bg-transparent px-2.5 py-1.5 text-right text-sm tabular-nums outline-none"
      />
      <span className="grid place-items-center border-l border-slate-200 bg-slate-50 px-2.5 text-xs text-slate-500 dark:border-slate-700 dark:bg-slate-800">
        €
      </span>
    </div>
  );
}

/** The outcome's colours: red over the budget, green within it while the budget rule is on, else the brand's. */
export const outcomeTone = (
  budget: number | null | undefined,
  value: number | null,
  budgetRule: boolean,
  over: boolean,
) =>
  budget != null && value != null && budgetRule
    ? over
      ? "bg-red-50 text-red-700"
      : "bg-green-50 text-green-800"
    : "bg-brand-50 text-brand-600";

/** What the node's costs and formula come to, and how that compares with its budget. */
export function Outcome({
  data,
  result,
  rules,
  money,
}: {
  data: ShapeData;
  result: NodeValue | undefined;
  rules: DiagramRules;
  money: (n: number) => string;
}) {
  const { t } = useI18n();
  const { formula, budget } = data;
  const calculated = Boolean(formula?.trim()) && rules.formulas;
  if (calculated && result?.error)
    return (
      <p className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">
        {t(`diagrams.formula.errors.${result.error}`)}
      </p>
    );
  const value = result?.value ?? null;
  const over = budget != null && value != null && value > budget;
  const tone = outcomeTone(budget, value, rules.budget, over);
  return (
    <div className={`space-y-0.5 rounded-lg px-3 py-2 ${tone}`}>
      <p className="text-xs">{calculated ? t("diagrams.panel.computed") : t("diagrams.panel.value")}</p>
      <p className="text-lg font-semibold tabular-nums">{value != null ? money(value) : "–"}</p>
      {budget != null && value != null && (
        <p className="text-xs">
          {over
            ? t("diagrams.panel.overBy", { amount: money(value - budget), budget: money(budget) })
            : t("diagrams.panel.underBy", { amount: money(budget - value), budget: money(budget) })}
        </p>
      )}
      {formula?.trim() && !rules.formulas && <p className="text-xs">{t("diagrams.rules.off")}</p>}
    </div>
  );
}

/** A node's relations: each with its word and the other node, to open or remove; adding a child or a dependency. */
export function NodeRelations({
  id,
  relations,
  nameOf,
  dependFrom,
  onSelect,
  onRemoveEdge,
  onAddChild,
  onDepend,
}: {
  id: string;
  relations: Relation[];
  nameOf: (id: string) => string;
  dependFrom: string | null;
  onSelect: (id: string) => void;
  onRemoveEdge: (edgeId: string) => void;
  onAddChild?: (() => void) | undefined;
  onDepend: () => void;
}) {
  const { t } = useI18n();
  return (
    <Section title={t("diagrams.panel.relations")}>
      {relations.length ? (
        <ul className="space-y-1.5">
          {relations.map((r) => (
            <li
              key={r.edgeId}
              className="flex items-center gap-2 rounded-lg border border-slate-200 px-2 py-1.5 dark:border-slate-700"
            >
              <span
                className={`shrink-0 rounded px-1.5 text-[11px] font-semibold ${r.kind === "dependency" ? "bg-teal-50 text-teal-800" : "bg-slate-100 text-slate-600"}`}
              >
                {r.word}
              </span>
              <button
                type="button"
                onClick={() => onSelect(r.other)}
                className="min-w-0 flex-1 truncate text-left text-xs hover:text-brand-600"
              >
                {nameOf(r.other)}
              </button>
              <button
                type="button"
                aria-label={t("diagrams.panel.removeRelation")}
                title={t("diagrams.panel.removeRelation")}
                onClick={() => onRemoveEdge(r.edgeId)}
                className="grid size-6 shrink-0 place-items-center rounded text-slate-400 hover:bg-slate-100 hover:text-red-600"
              >
                <Icon name="x" className="size-3.5" />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-xs text-slate-500">{t("diagrams.panel.noRelations")}</p>
      )}
      <div className="flex flex-wrap gap-2">
        {onAddChild && (
          <Button variant="secondary" className="px-2.5 py-1 text-xs" onClick={onAddChild}>
            {t("diagrams.panel.addChild")}
          </Button>
        )}
        <Button variant="secondary" className="px-2.5 py-1 text-xs" aria-pressed={dependFrom === id} onClick={onDepend}>
          {t("diagrams.panel.addDependency")}
        </Button>
      </div>
    </Section>
  );
}

/**
 * The info card of one node (or Kanban card): text, priority, status, looks, tags, costs and formula,
 * note and relations. `onShape` and `onAddChild` are left out where they make no sense (Kanban).
 */
export function NodeCard({
  id,
  data,
  labelId,
  result,
  rules,
  money,
  relations,
  childCount,
  nameOf,
  dependFrom,
  onPatch,
  onShape,
  onAddChild,
  onDepend,
  onSelect,
  onRemoveEdge,
  onDelete,
  extra,
}: {
  id: string;
  data: ShapeData;
  labelId: string;
  result: NodeValue | undefined;
  rules: DiagramRules;
  money: (n: number) => string;
  relations: Relation[];
  childCount: number;
  nameOf: (id: string) => string;
  dependFrom: string | null;
  onPatch: (patch: Partial<ShapeData>) => void;
  onShape?: (shape: DiagramShape) => void;
  onAddChild?: () => void;
  onDepend: () => void;
  onSelect: (id: string) => void;
  onRemoveEdge: (edgeId: string) => void;
  onDelete: () => void;
  extra?: ReactNode;
}) {
  const { t } = useI18n();
  const [tag, setTag] = useState("");
  const addTag = () => {
    const v = tag.trim().replace(/^#/, "").slice(0, 40);
    if (v && !data.tags.includes(v) && data.tags.length < 20) onPatch({ tags: [...data.tags, v] });
    setTag("");
  };
  return (
    <>
      <div className="border-b border-slate-200 px-4 pt-4 pb-3 dark:border-slate-700">
        <Field label={t("diagrams.panel.label")}>
          <Textarea
            id={labelId}
            rows={2}
            maxLength={500}
            value={data.label}
            onChange={(e) => onPatch({ label: e.target.value })}
            className="font-semibold"
          />
        </Field>
      </div>
      {extra}
      <Section title={t("diagrams.priority.label")}>
        <div
          className="grid grid-cols-4 overflow-hidden rounded-lg border border-slate-300 dark:border-slate-600"
          role="group"
          aria-label={t("diagrams.priority.label")}
        >
          {PRIO.map((p, i) => (
            <button
              key={p}
              type="button"
              aria-pressed={data.prio === i}
              onClick={() => onPatch({ prio: i })}
              className={`border-r border-slate-200 py-1.5 text-xs font-semibold last:border-r-0 dark:border-slate-600 ${data.prio === i ? "bg-brand-600 text-white" : "hover:bg-slate-50 dark:hover:bg-slate-800"}`}
            >
              {t(`diagrams.priority.${p}`)}
            </button>
          ))}
        </div>
      </Section>
      <Section title={t("diagrams.panel.looks")}>
        <div className="grid grid-cols-2 gap-2">
          <Field label={t("diagrams.status.label")}>
            <Select value={data.status} onChange={(e) => onPatch({ status: e.target.value as DiagramStatus })}>
              {diagramStatuses.map((s) => (
                <option key={s} value={s}>
                  {t(`diagrams.status.${s}`)}
                </option>
              ))}
            </Select>
          </Field>
          {onShape && (
            <Field label={t("diagrams.panel.shape")}>
              <Select value={data.shape} onChange={(e) => onShape(e.target.value as DiagramShape)}>
                {diagramShapes.map((s) => (
                  <option key={s} value={s}>
                    {t(`diagrams.shapes.${s}`)}
                  </option>
                ))}
              </Select>
            </Field>
          )}
        </div>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label={t("diagrams.panel.color")}>
          {diagramColors.map((c) => (
            <button
              key={c}
              type="button"
              title={t(`diagrams.colors.${c}`)}
              aria-label={t(`diagrams.colors.${c}`)}
              aria-pressed={data.color === c}
              onClick={() => onPatch({ color: c })}
              className={`size-7 rounded-lg border ${data.color === c ? "ring-2 ring-teal-500 ring-offset-2" : ""}`}
              style={{ background: PALETTE[c].fill, borderColor: PALETTE[c].stroke }}
            />
          ))}
        </div>
        <Field label={t("diagrams.panel.icon")}>
          <Select
            value={isIcon(data.icon) ? data.icon : ""}
            onChange={(e) => onPatch({ icon: e.target.value || null })}
          >
            <option value="">{t("diagrams.icons.none")}</option>
            {ICONS.map((i) => (
              <option key={i} value={i}>
                {t(`diagrams.icons.${i}`)}
              </option>
            ))}
          </Select>
        </Field>
      </Section>
      <Section title={t("diagrams.panel.tags")}>
        {data.tags.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            {data.tags.map((tg) => (
              <span
                key={tg}
                className="inline-flex items-center gap-0.5 rounded-full bg-brand-50 py-0.5 pr-1 pl-2.5 text-xs font-semibold text-brand-600"
              >
                #{tg}
                <button
                  type="button"
                  aria-label={t("diagrams.panel.tagRemove", { tag: tg })}
                  title={t("diagrams.panel.tagRemove", { tag: tg })}
                  onClick={() => onPatch({ tags: data.tags.filter((x) => x !== tg) })}
                  className="grid size-4 place-items-center rounded-full hover:bg-brand-100"
                >
                  <Icon name="x" className="size-3" />
                </button>
              </span>
            ))}
          </div>
        )}
        <Input
          value={tag}
          maxLength={40}
          onChange={(e) => setTag(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === ",") {
              e.preventDefault();
              addTag();
            }
          }}
          onBlur={() => tag.trim() && addTag()}
          placeholder={t("diagrams.panel.tagAdd")}
          aria-label={t("diagrams.panel.tagAdd")}
          className="py-1.5 text-sm"
        />
      </Section>
      <Section title={t("diagrams.panel.costs")}>
        <Field label={t("diagrams.panel.cost")}>
          <AmountInput key={`cost-${id}`} value={data.cost} onChange={(cost) => onPatch({ cost })} />
        </Field>
        <Field label={t("diagrams.panel.formula")}>
          <Input
            value={data.formula ?? ""}
            maxLength={200}
            spellCheck={false}
            onChange={(e) => onPatch({ formula: e.target.value.trim() ? e.target.value : null })}
            placeholder={t("diagrams.formula.sum")}
            className="font-mono text-xs"
          />
        </Field>
        <Field label={t("diagrams.panel.budget")}>
          <AmountInput
            key={`budget-${id}`}
            value={data.budget}
            min={0}
            placeholder={t("diagrams.panel.noBudget")}
            onChange={(budget) => onPatch({ budget })}
          />
        </Field>
        <Outcome data={data} result={result} rules={rules} money={money} />
        <p className="text-xs text-slate-500">{t("diagrams.panel.childrenCount", { count: childCount })}</p>
      </Section>
      <Attached data={data} onPatch={onPatch} />
      <Section title={t("diagrams.panel.note")}>
        <Textarea
          rows={3}
          maxLength={5000}
          value={data.note}
          onChange={(e) => onPatch({ note: e.target.value })}
          placeholder={t("diagrams.panel.notePlaceholder")}
          aria-label={t("diagrams.panel.note")}
        />
      </Section>
      <NodeRelations
        id={id}
        relations={relations}
        nameOf={nameOf}
        dependFrom={dependFrom}
        onSelect={onSelect}
        onRemoveEdge={onRemoveEdge}
        onAddChild={onAddChild}
        onDepend={onDepend}
      />
      <div className="px-4 py-3">
        <Button variant="ghost" className="px-2.5 py-1 text-xs text-red-600!" onClick={onDelete}>
          {t("diagrams.panel.delete")}
        </Button>
      </div>
    </>
  );
}
