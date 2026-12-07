"use client";

// The Kanban board's parts: the bar above the columns (hint, presenting, export), one column with its settings and
// cards, and the side panel (the selected card's info card, or the board's figures).
import type { Dispatch, DragEvent, SetStateAction } from "react";
import { CARD_TYPE, type Card } from "./doc";
import { KanbanCardItem } from "./card-item";
import type { DiagramColumn, DiagramEdge, DiagramRules, diagramTotals, evaluateDiagram } from "@academy/contracts";
import { Button, Field, Input, Select } from "@/components/ui";
import type { I18n } from "@/lib/i18n";
import { Icon } from "../look";
import { relationsOf, type ShapeData } from "../model";
import { BoardPanel, CARD, NodeCard, NodeSummary, Section } from "../panels";

/** What the bar above the columns needs: still or presenting, picking a dependency, and the export. */
export interface Toolbar {
  still: boolean;
  presenting: boolean;
  setPresenting: (on: boolean) => void;
  dependFrom: string | null;
  setDependFrom: Dispatch<SetStateAction<string | null>>;
  nameOf: (id: string) => string;
  exportPng: () => Promise<void>;
}

/** The bar above the columns: the hint (or picking a dependency), presenting, and the export as a picture. */
export function toolbarElement(
  t: I18n["t"],
  { still, presenting, setPresenting, dependFrom, setDependFrom, nameOf, exportPng }: Toolbar,
) {
  return (
    <div className="mb-3 flex flex-wrap items-start gap-2">
      {!still && (
        <p
          className={`max-w-2xl flex-1 rounded-lg border px-3 py-2 text-xs ${dependFrom ? "border-teal-300 bg-teal-50 text-teal-900" : "border-slate-200 bg-white text-slate-600"}`}
        >
          {dependFrom ? t("diagrams.panel.dependHint", { label: nameOf(dependFrom) }) : t("diagrams.kanban.hint")}
          {dependFrom && (
            <button type="button" className="ml-2 font-semibold underline" onClick={() => setDependFrom(null)}>
              {t("diagrams.panel.cancel")}
            </button>
          )}
        </p>
      )}
      <div className="ml-auto flex gap-1.5">
        {presenting ? (
          <Button variant="secondary" className="px-2.5 py-1 text-xs" onClick={() => setPresenting(false)}>
            {t("diagrams.present.end")}
          </Button>
        ) : (
          <>
            <Button variant="secondary" className="px-2.5 py-1 text-xs" onClick={() => setPresenting(true)}>
              <Icon name="play" className="size-3.5" />
              {t("diagrams.present.start")}
            </Button>
            <Button
              variant="secondary"
              className="px-2.5 py-1 text-xs"
              title={t("diagrams.export.hint")}
              onClick={() => void exportPng()}
            >
              {t("diagrams.export.png")}
            </Button>
          </>
        )}
      </div>
    </div>
  );
}

/** A card's figures and the board's totals. */
export interface Figures {
  values: ReturnType<typeof evaluateDiagram>;
  totals: ReturnType<typeof diagramTotals>;
}

/** What a column needs: the board's columns, cards, edges and rules, what is open or picked, and the actions. */
export interface ColumnOf {
  still: boolean;
  over: string | null;
  setOver: Dispatch<SetStateAction<string | null>>;
  onDrop: (e: DragEvent, column: string) => void;
  settings: string | null;
  setSettings: Dispatch<SetStateAction<string | null>>;
  patchColumn: (id: string, p: Partial<DiagramColumn>) => void;
  setColumns: Dispatch<SetStateAction<DiagramColumn[]>>;
  columns: DiagramColumn[];
  cards: Card[];
  rules: DiagramRules;
  figures: Figures;
  edges: DiagramEdge[];
  selected: string | null;
  dependFrom: string | null;
  money: (n: number) => string;
  nameOf: (id: string) => string;
  clickCard: (id: string) => void;
  addCard: (column: string) => void;
}

/** One column: its title, count and WIP limit, its settings, its cards (a drop target) and adding a card. */
export function columnElement(t: I18n["t"], col: DiagramColumn, of: ColumnOf) {
  const { still, over, setOver, onDrop, settings, setSettings, patchColumn, setColumns, columns, cards } = of;
  const { rules, figures, edges, selected, dependFrom, money, nameOf, clickCard, addCard } = of;
  const inColumn = cards.filter((c) => c.data.column === col.id);
  const full = col.limit != null && inColumn.length > col.limit;
  return (
    <section
      key={col.id}
      aria-label={col.title}
      onDragOver={(e) => {
        if (still || !e.dataTransfer.types.includes(CARD_TYPE)) return;
        e.preventDefault();
        setOver(col.id);
      }}
      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as globalThis.Node | null) && setOver(null)}
      onDrop={(e) => onDrop(e, col.id)}
      className={`flex w-68 shrink-0 flex-col rounded-xl border ${over === col.id ? "border-teal-400 bg-teal-50" : "border-slate-200 bg-slate-100"} dark:border-slate-700 dark:bg-slate-800`}
    >
      <header className="flex items-center gap-2 px-3 pt-3 pb-2">
        <h3 className="min-w-0 flex-1 truncate text-sm font-semibold">{col.title}</h3>
        <span className={`text-xs font-semibold tabular-nums ${full ? "text-red-700" : "text-slate-500"}`}>
          {inColumn.length}
          {col.limit != null && ` / ${col.limit}`}
        </span>
        {!still && (
          <button
            type="button"
            aria-label={t("diagrams.kanban.settings")}
            title={t("diagrams.kanban.settings")}
            aria-expanded={settings === col.id}
            onClick={() => setSettings(settings === col.id ? null : col.id)}
            className="grid size-7 place-items-center rounded-md text-slate-500 hover:bg-white hover:text-slate-800"
          >
            <svg viewBox="0 0 24 24" className="size-4" fill="currentColor" aria-hidden>
              <circle cx="5" cy="12" r="1.7" />
              <circle cx="12" cy="12" r="1.7" />
              <circle cx="19" cy="12" r="1.7" />
            </svg>
          </button>
        )}
      </header>
      {settings === col.id && !still && (
        <div className="mx-3 mb-2 space-y-2 rounded-lg border border-slate-200 bg-white p-2.5 dark:border-slate-700 dark:bg-slate-900">
          <Field label={t("diagrams.kanban.columnTitle")}>
            <Input
              value={col.title}
              maxLength={60}
              onChange={(e) => patchColumn(col.id, { title: e.target.value })}
              onBlur={(e) => !e.target.value.trim() && patchColumn(col.id, { title: t("diagrams.kanban.newColumn") })}
              className="py-1.5 text-sm"
            />
          </Field>
          <Field label={t("diagrams.kanban.limit")}>
            <Input
              type="number"
              min={1}
              max={99}
              value={col.limit ?? ""}
              placeholder={t("diagrams.kanban.noLimit")}
              onChange={(e) => {
                const n = Math.round(Number(e.target.value));
                patchColumn(col.id, { limit: e.target.value && n >= 1 && n <= 99 ? n : null });
              }}
              className="py-1.5 text-sm"
            />
          </Field>
          <Button
            variant="ghost"
            className="px-2 py-1 text-xs text-red-600!"
            disabled={inColumn.length > 0 || columns.length === 1}
            title={inColumn.length > 0 ? t("diagrams.kanban.deleteColumnBlocked") : undefined}
            onClick={() => {
              setColumns((cs) => cs.filter((c) => c.id !== col.id));
              setSettings(null);
            }}
          >
            {t("diagrams.kanban.deleteColumn")}
          </Button>
        </div>
      )}
      {full && (
        <p className="mx-3 mb-2 rounded-md bg-red-50 px-2 py-1 text-xs font-semibold text-red-700">
          {t("diagrams.kanban.overLimit", { limit: col.limit! })}
        </p>
      )}
      <ul className="flex min-h-12 flex-col gap-2 px-2.5 pb-2.5">
        {inColumn.map((c) => (
          <KanbanCardItem
            key={c.id}
            card={c}
            done={rules.done && c.data.status === "done"}
            result={figures.values.get(c.id)}
            waits={edges.filter((e) => e.kind === "dependency" && e.source === c.id)}
            selected={selected === c.id}
            picking={Boolean(dependFrom)}
            still={still}
            rules={rules}
            money={money}
            nameOf={nameOf}
            onClick={() => clickCard(c.id)}
          />
        ))}
      </ul>
      {!still && (
        <button
          type="button"
          onClick={() => addCard(col.id)}
          className="mx-2.5 mb-2.5 rounded-lg border border-dashed border-slate-300 py-1.5 text-xs font-semibold text-slate-500 hover:border-teal-500 hover:bg-white hover:text-teal-700"
        >
          {t("diagrams.kanban.addCard")}
        </button>
      )}
    </section>
  );
}

/** What the side panel needs: the selected card, the board's figures and rules, and the card's actions. */
export interface Side {
  still: boolean;
  card: Card | undefined;
  presenting: boolean;
  readOnly: boolean;
  labelId: string;
  figures: Figures;
  rules: DiagramRules;
  setRules: Dispatch<SetStateAction<DiagramRules>>;
  money: (n: number) => string;
  edges: DiagramEdge[];
  setEdges: Dispatch<SetStateAction<DiagramEdge[]>>;
  columns: DiagramColumn[];
  cards: Card[];
  dependFrom: string | null;
  setDependFrom: Dispatch<SetStateAction<string | null>>;
  nameOf: (id: string) => string;
  setSelected: Dispatch<SetStateAction<string | null>>;
  patch: (id: string, p: Partial<ShapeData>) => void;
  move: (id: string, column: string, before: string | null) => void;
  removeCard: (id: string) => void;
}

/** The side panel: the selected card's summary (still) or info card, else the board's counts and totals. */
export function sideElement(t: I18n["t"], s: Side) {
  const { still, card, presenting, readOnly, labelId, figures, rules, setRules, money, edges, setEdges } = s;
  const { columns, cards, dependFrom, setDependFrom, nameOf, setSelected, patch, move, removeCard } = s;
  return still ? (
    card && !presenting && (
      <aside
        className={`absolute inset-y-2 right-2 z-10 w-72 overflow-y-auto xl:static xl:w-80 xl:shrink-0 ${CARD}`}
        aria-label={t("diagrams.panel.node")}
      >
        <NodeSummary
          data={card.data}
          result={figures.values.get(card.id)}
          rules={rules}
          money={money}
          relations={relationsOf(card.id, edges, t)}
          nameOf={nameOf}
          onSelect={setSelected}
          links={!readOnly}
        />
      </aside>
    )
  ) : card ? (
    <aside
      className={`absolute inset-y-2 right-2 z-10 w-72 overflow-y-auto xl:static xl:w-80 xl:shrink-0 ${CARD}`}
      aria-label={t("diagrams.panel.node")}
    >
      <NodeCard
        key={card.id}
        id={card.id}
        data={card.data}
        labelId={labelId}
        result={figures.values.get(card.id)}
        rules={rules}
        money={money}
        relations={relationsOf(card.id, edges, t)}
        childCount={0}
        nameOf={nameOf}
        dependFrom={dependFrom}
        onPatch={(p) => patch(card.id, p)}
        onDepend={() => setDependFrom(dependFrom === card.id ? null : card.id)}
        onSelect={setSelected}
        onRemoveEdge={(id) => setEdges((es) => es.filter((e) => e.id !== id))}
        onDelete={() => removeCard(card.id)}
        extra={
          <Section title={t("diagrams.kanban.column")}>
            <Select
              value={card.data.column ?? ""}
              onChange={(e) => move(card.id, e.target.value, null)}
              aria-label={t("diagrams.kanban.column")}
            >
              {columns.map((col) => (
                <option key={col.id} value={col.id}>
                  {col.title}
                </option>
              ))}
            </Select>
          </Section>
        }
      />
    </aside>
  ) : (
    <aside className={`hidden w-80 shrink-0 overflow-y-auto xl:block ${CARD}`} aria-label={t("diagrams.board.title")}>
      <BoardPanel
        counts={[
          { label: t("diagrams.kanban.cards"), value: cards.length },
          { label: t("diagrams.kanban.columns"), value: columns.length },
          { label: t("diagrams.status.done"), value: cards.filter((c) => c.data.status === "done").length },
        ]}
        totals={figures.totals}
        rules={rules}
        onRules={setRules}
        money={money}
      />
    </aside>
  );
}
