"use client";

/** The Kanban board: columns of cards with WIP limits, saved as a diagram document. */

import { useCallback, useEffect, useId, useMemo, useRef, useState, type DragEvent, type KeyboardEvent } from "react";
import {
  diagramTotals,
  evaluateDiagram,
  type DiagramColumn,
  type DiagramDoc,
  type DiagramEdge,
  type DiagramRules,
} from "@academy/contracts";
import { toPng } from "html-to-image";
import { saveBlob } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { ALL_RULES, BLANK, dataOf, uid, type ShapeData } from "./model";
import { useFullscreen } from "./panels";
import { CARD_TYPE, toDoc, type Card } from "./kanban-board/doc";
import { columnElement, sideElement, toolbarElement, type ColumnOf } from "./kanban-board/parts";

/**
 * A Kanban board: columns of cards, dragged between and within columns. Each card has the same info
 * card as a diagram node, and a column may have a WIP limit. Saves like the diagram editor.
 */
export default function KanbanBoard({
  doc,
  title,
  onChange,
  readOnly = false,
}: {
  doc: DiagramDoc;
  title: string;
  onChange?: (doc: DiagramDoc) => void;
  readOnly?: boolean;
}) {
  const { t, number } = useI18n();
  const labelId = useId();
  const outer = useRef<HTMLDivElement>(null);
  const board = useRef<HTMLDivElement>(null);
  const [presenting, setPresenting] = useFullscreen(outer);
  const still = readOnly || presenting;
  const [initial] = useState(() => {
    const columns = doc.columns?.length
      ? doc.columns
      : [{ id: uid(), title: t("diagrams.starter.colIdeas"), limit: null }];
    const first = columns[0]!.id;
    return {
      columns,
      cards: doc.nodes.map((n) => ({
        id: n.id,
        data: { ...dataOf(n), column: columns.some((c) => c.id === n.column) ? n.column : first },
      })),
      edges: doc.edges.map((e) => ({ ...e, label: e.label ?? "" })),
      rules: { ...ALL_RULES, ...doc.rules },
    };
  });
  const [columns, setColumns] = useState(initial.columns);
  const [cards, setCards] = useState<Card[]>(initial.cards);
  const [edges, setEdges] = useState<DiagramEdge[]>(initial.edges);
  const [rules, setRules] = useState<DiagramRules>(initial.rules);
  const [selected, setSelected] = useState<string | null>(null);
  const [dependFrom, setDependFrom] = useState<string | null>(null);
  const [settings, setSettings] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [focusLabel, setFocusLabel] = useState(false);

  const last = useRef(JSON.stringify(toDoc(initial.cards, initial.columns, initial.edges, initial.rules)));
  useEffect(() => {
    const next = toDoc(cards, columns, edges, rules);
    const json = JSON.stringify(next);
    if (json === last.current) return;
    last.current = json;
    onChange?.(next);
  }, [cards, columns, edges, rules, onChange]);

  const money = useCallback(
    (n: number) => number(n, { style: "currency", currency: "EUR", maximumFractionDigits: 2 }),
    [number],
  );
  const figures = useMemo(() => {
    const parts = {
      nodes: cards.map((c) => ({ id: c.id, cost: c.data.cost, formula: c.data.formula, budget: c.data.budget })),
      edges,
    };
    return { values: evaluateDiagram(parts, rules.formulas), totals: diagramTotals(parts, rules.formulas) };
  }, [cards, edges, rules.formulas]);

  const card = cards.find((c) => c.id === selected);
  const nameOf = (id: string) => cards.find((c) => c.id === id)?.data.label.trim() || t("diagrams.panel.unnamed");

  useEffect(() => {
    if (!focusLabel || !card) return;
    document.getElementById(labelId)?.focus();
    setFocusLabel(false);
  }, [focusLabel, card, labelId]);

  const patch = (id: string, p: Partial<ShapeData>) =>
    setCards((cs) => cs.map((c) => (c.id === id ? { ...c, data: { ...c.data, ...p } } : c)));
  const addCard = (column: string) => {
    const id = uid();
    setCards((cs) => [...cs, { id, data: { ...BLANK, label: "", shape: "round", color: "white", column } }]);
    setSelected(id);
    setFocusLabel(true);
  };
  const removeCard = (id: string) => {
    setCards((cs) => cs.filter((c) => c.id !== id));
    setEdges((es) => es.filter((e) => e.source !== id && e.target !== id));
    setSelected(null);
  };
  const addColumn = () => {
    if (columns.length >= 12) return;
    const id = uid();
    setColumns((cs) => [...cs, { id, title: t("diagrams.kanban.newColumn"), limit: null }]);
    setSettings(id);
  };
  const patchColumn = (id: string, p: Partial<DiagramColumn>) =>
    setColumns((cs) => cs.map((c) => (c.id === id ? { ...c, ...p } : c)));

  /** Puts a card into a column, before another card or at the end. */
  const move = (id: string, column: string, before: string | null) =>
    setCards((cs) => {
      const moving = cs.find((c) => c.id === id);
      if (!moving || id === before) return cs;
      const rest = cs.filter((c) => c.id !== id);
      const moved = { ...moving, data: { ...moving.data, column } };
      const at = before ? rest.findIndex((c) => c.id === before) : -1;
      if (at >= 0) return [...rest.slice(0, at), moved, ...rest.slice(at)];
      const lastInColumn = rest.map((c) => c.data.column).lastIndexOf(column);
      return lastInColumn >= 0
        ? [...rest.slice(0, lastInColumn + 1), moved, ...rest.slice(lastInColumn + 1)]
        : [...rest, moved];
    });

  const onDrop = (e: DragEvent, column: string) => {
    const id = e.dataTransfer.getData(CARD_TYPE);
    setOver(null);
    if (!id) return;
    e.preventDefault();
    const list = [...(e.currentTarget as HTMLElement).querySelectorAll<HTMLElement>("[data-card]")].filter(
      (el) => el.dataset.card !== id,
    );
    const before = list.find((el) => {
      const r = el.getBoundingClientRect();
      return e.clientY < r.top + r.height / 2;
    });
    move(id, column, before?.dataset.card ?? null);
  };

  const clickCard = (id: string) => {
    if (dependFrom) {
      if (
        id !== dependFrom &&
        !edges.some((e) => e.kind === "dependency" && e.source === dependFrom && e.target === id)
      ) {
        setEdges((es) => [...es, { id: uid(), source: dependFrom, target: id, kind: "dependency", label: "" }]);
      }
      setSelected(dependFrom);
      setDependFrom(null);
      return;
    }
    setSelected(id);
  };

  /** The board as a picture, on its own background. */
  const exportPng = async () => {
    if (!board.current) return;
    setSelected(null);
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const url = await toPng(board.current, { backgroundColor: "#f6f9fc", pixelRatio: 2 });
    saveBlob(await (await fetch(url)).blob(), `${title.replace(/[\\/:*?"<>|]+/g, "-").trim() || "kanban"}.png`);
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (presenting && e.key === "Escape") setPresenting(false);
    if (still) return;
    const typing =
      e.target instanceof HTMLElement &&
      (e.target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName));
    if (e.key === "Escape") {
      if (dependFrom) setDependFrom(null);
      else setSelected(null);
    }
    if ((e.key === "Delete" || e.key === "Backspace") && selected && !typing) {
      e.preventDefault();
      removeCard(selected);
    }
  };

  const column: ColumnOf = {
    still,
    over,
    setOver,
    onDrop,
    settings,
    setSettings,
    patchColumn,
    setColumns,
    columns,
    cards,
    rules,
    figures,
    edges,
    selected,
    dependFrom,
    money,
    nameOf,
    clickCard,
    addCard,
  };

  return (
    <div ref={outer} className="relative flex size-full bg-white text-slate-900" onKeyDown={onKeyDown}>
      <div
        className="min-w-0 flex-1 overflow-auto bg-slate-50 p-4"
        onClick={(e) => e.target === e.currentTarget && setSelected(null)}
      >
        {toolbarElement(t, { still, presenting, setPresenting, dependFrom, setDependFrom, nameOf, exportPng })}
        <div ref={board} className="flex w-max items-start gap-3 p-1">
          {columns.map((col) => columnElement(t, col, column))}
          {columns.length < 12 && !still && (
            <button
              type="button"
              onClick={addColumn}
              className="w-44 shrink-0 rounded-xl border border-dashed border-slate-300 py-3 text-sm font-semibold text-slate-500 hover:border-teal-500 hover:bg-white hover:text-teal-700"
            >
              {t("diagrams.kanban.addColumn")}
            </button>
          )}
        </div>
      </div>

      {sideElement(t, {
        still,
        card,
        presenting,
        readOnly,
        labelId,
        figures,
        rules,
        setRules,
        money,
        edges,
        setEdges,
        columns,
        cards,
        dependFrom,
        setDependFrom,
        nameOf,
        setSelected,
        patch,
        move,
        removeCard,
      })}
    </div>
  );
}
