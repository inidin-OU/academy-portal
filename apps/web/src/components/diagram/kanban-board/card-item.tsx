"use client";

/** One card in a Kanban column: its tags, title, what it waits for and its markers; it only shows what it is given. */

import type { DiagramEdge, DiagramRules, NodeValue } from "@academy/contracts";
import { useI18n } from "@/lib/i18n";
import { Icon } from "../look";
import { PRIO } from "../model";
import { Chip, DONE, PRIO_STYLE } from "../panels";
import { CARD_TYPE, type Card } from "./doc";

/** A card's list entry: a button that selects it (or picks it as a dependency) and drags between columns. */
export function KanbanCardItem({
  card: c,
  done,
  result,
  waits,
  selected,
  picking,
  still,
  rules,
  money,
  nameOf,
  onClick,
}: {
  card: Card;
  /** Whether the card shows as done (the SmartRule is on and its status is done). */
  done: boolean;
  result: NodeValue | undefined;
  /** The dependencies this card waits for. */
  waits: DiagramEdge[];
  selected: boolean;
  /** Whether a dependency is being picked, so a click chooses this card. */
  picking: boolean;
  /** Read only or presenting: no dragging. */
  still: boolean;
  rules: DiagramRules;
  money: (n: number) => string;
  nameOf: (id: string) => string;
  onClick: () => void;
}) {
  const { t } = useI18n();
  return (
    <li>
      <button
        type="button"
        data-card={c.id}
        draggable={!still}
        onDragStart={(e) => {
          e.dataTransfer.setData(CARD_TYPE, c.id);
          e.dataTransfer.effectAllowed = "move";
        }}
        onClick={onClick}
        className={`w-full cursor-grab space-y-1.5 rounded-lg border p-2.5 text-left shadow-sm transition hover:border-brand-200 ${selected ? "ring-2 ring-teal-400" : ""} ${picking ? "cursor-crosshair" : ""}`}
        style={{
          background: done ? DONE.fill : "#ffffff",
          borderColor: done ? DONE.stroke : "#e2e9f2",
        }}
      >
        {c.data.tags.length > 0 && (
          <span className="flex flex-wrap gap-1">
            {c.data.tags.slice(0, 3).map((tag) => (
              <Chip key={tag} className="border-slate-300 text-slate-600">
                #{tag}
              </Chip>
            ))}
          </span>
        )}
        <span className="block text-sm leading-snug font-semibold break-words text-slate-900">
          {c.data.label || t("diagrams.panel.unnamed")}
        </span>
        {waits.map((w) => (
          <span
            key={w.id}
            className="flex items-center gap-1 rounded bg-teal-50 px-1.5 py-0.5 text-[11px] text-teal-800"
          >
            {t("diagrams.kanban.waitsFor", { name: nameOf(w.target) })}
          </span>
        ))}
        <span className="flex flex-wrap items-center gap-1">
          {rules.priority && c.data.prio > 0 && (
            <Chip className={PRIO_STYLE[c.data.prio]}>
              <Icon name="flag" className="size-2.5" />
              {t(`diagrams.priority.${PRIO[c.data.prio]!}`)}
            </Chip>
          )}
          {done && (
            <Chip className="border-green-300 text-green-800">
              <Icon name="check" className="size-2.5" />
              {t("diagrams.status.done")}
            </Chip>
          )}
          {result?.value != null && (
            <Chip className="border-brand-200 text-brand-600 tabular-nums">{money(result.value)}</Chip>
          )}
          {c.data.note.trim() !== "" && (
            <Chip className="border-slate-300 text-slate-600">
              <Icon name="file" className="size-2.5" />
            </Chip>
          )}
          {c.data.links.length > 0 && (
            <Chip className="border-brand-200 text-brand-600">
              <Icon name="link" className="size-2.5" />
              {c.data.links.length}
            </Chip>
          )}
          {c.data.files.length > 0 && (
            <Chip className="border-slate-300 text-slate-600">
              <Icon name="clip" className="size-2.5" />
              {c.data.files.length}
            </Chip>
          )}
        </span>
      </button>
    </li>
  );
}
