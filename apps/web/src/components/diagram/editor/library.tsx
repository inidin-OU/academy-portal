"use client";

/** The library: shapes, icons and content to drag or click onto the canvas. */

import { useContext, useState, type DragEvent, type ReactNode } from "react";
import { diagramShapes, type DiagramContent, type DiagramShape } from "@academy/contracts";
import { Input } from "@/components/ui";
import { useI18n } from "@/lib/i18n";
import { ICONS, Icon, PALETTE, type IconName } from "../look";
import { Attach, ContentList } from "../panels";
import { DRAG_TYPE, Dragged } from "./flow-model";
import { soft } from "./node-view";

export function ShapePreview({ shape }: { shape: DiagramShape }) {
  const p = shape === "sticky" ? PALETTE.sticky : PALETTE.navySoft;
  const svg = (children: ReactNode) => (
    <svg viewBox="0 0 24 24" className="size-5 shrink-0" aria-hidden>
      {children}
    </svg>
  );
  switch (shape) {
    case "diamond":
      return svg(<polygon points="12,3 21,12 12,21 3,12" fill={p.fill} stroke={p.stroke} strokeWidth={1.5} />);
    case "milestone":
      return svg(<polygon points="12,5 18,11 12,17 6,11" fill="#1a3865" />);
    case "band":
      return svg(<polygon points="2,6 22,6 19,18 5,18" fill={p.fill} stroke={p.stroke} strokeWidth={1.5} />);
    case "ring":
      return svg(<circle cx="12" cy="12" r="9" fill={soft(p.fill, "99")} stroke={p.stroke} strokeWidth={1.5} />);
    case "line":
      return svg(<path d="M2 12h20" stroke="#1a3865" strokeWidth={2.5} strokeLinecap="round" />);
    case "zone":
      return svg(
        <rect
          x="2.5"
          y="4"
          width="19"
          height="16"
          rx="2.5"
          fill={soft(p.fill, "cc")}
          stroke={p.stroke}
          strokeWidth={1.2}
          strokeDasharray="3 2"
        />,
      );
    case "text":
      return svg(
        <path d="M5 6V4h14v2M12 4v16M9 20h6" fill="none" stroke="#34425a" strokeWidth={1.9} strokeLinecap="round" />,
      );
    default: {
      const rx = { rect: 1, round: 3, pill: 7, ellipse: 9.5, sticky: 0.5 }[shape];
      return svg(
        <rect
          x="2.5"
          y={shape === "sticky" ? 3 : 6}
          width="19"
          height={shape === "sticky" ? 18 : 12}
          rx={rx}
          fill={p.fill}
          stroke={p.stroke}
          strokeWidth={1.5}
        />,
      );
    }
  }
}

export const startDrag = (e: DragEvent, what: Dragged) => {
  e.dataTransfer.setData(DRAG_TYPE, JSON.stringify(what));
  e.dataTransfer.effectAllowed = "copy";
};

/** Shapes and icons: dragged onto the canvas or clicked. */
export function Library({
  onShape,
  onIcon,
  onContent,
  hasNode,
}: {
  onShape: (s: DiagramShape) => void;
  onIcon: (i: IconName) => void;
  onContent: (c: DiagramContent) => void;
  hasNode: boolean;
}) {
  const { t } = useI18n();
  const attach = useContext(Attach);
  const [tab, setTab] = useState<"shapes" | "icons" | "academy">("shapes");
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const icons = ICONS.filter((i) => !q || t(`diagrams.icons.${i}`).toLowerCase().includes(q) || i.includes(q));
  const tabClass = (on: boolean) =>
    `-mb-px border-b-2 px-2.5 pt-2 pb-2.5 text-xs font-semibold ${on ? "border-brand-600 text-brand-600" : "border-transparent text-slate-500 hover:text-slate-800"}`;
  return (
    <div className="flex h-full flex-col">
      <div
        className="flex gap-1 border-b border-slate-200 px-2 dark:border-slate-700"
        role="tablist"
        aria-label={t("diagrams.library.title")}
      >
        <button
          type="button"
          role="tab"
          aria-selected={tab === "shapes"}
          className={tabClass(tab === "shapes")}
          onClick={() => setTab("shapes")}
        >
          {t("diagrams.library.shapes")}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "icons"}
          className={tabClass(tab === "icons")}
          onClick={() => setTab("icons")}
        >
          {t("diagrams.library.icons")}
        </button>
        {attach && (
          <button
            type="button"
            role="tab"
            aria-selected={tab === "academy"}
            className={tabClass(tab === "academy")}
            onClick={() => {
              attach.loadContent();
              setTab("academy");
            }}
          >
            {t("diagrams.library.academy")}
          </button>
        )}
      </div>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
        {tab === "academy" ? (
          <>
            <ContentList onPick={onContent} onDragStart={(e, content) => startDrag(e, { content })} />
            <p className="text-xs text-slate-500">
              {hasNode ? t("diagrams.library.academyHint") : t("diagrams.library.academyHintNone")}
            </p>
            <p className="text-xs text-slate-500">{t("diagrams.library.filesHint")}</p>
          </>
        ) : tab === "shapes" ? (
          <>
            <ul className="grid grid-cols-2 gap-1.5">
              {diagramShapes.map((shape) => (
                <li key={shape}>
                  <button
                    type="button"
                    draggable
                    onDragStart={(e) => startDrag(e, { shape })}
                    onClick={() => onShape(shape)}
                    title={t("diagrams.editor.addShape", { shape: t(`diagrams.shapes.${shape}`) })}
                    className="flex w-full cursor-grab flex-col items-center gap-1 rounded-lg border border-slate-200 bg-white px-1 py-2 text-[11px] text-slate-700 hover:border-teal-500 hover:bg-teal-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                  >
                    <ShapePreview shape={shape} />
                    {t(`diagrams.shapes.${shape}`)}
                  </button>
                </li>
              ))}
            </ul>
            <p className="text-xs text-slate-500">{t("diagrams.library.shapesHint")}</p>
          </>
        ) : (
          <>
            <Input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t("diagrams.library.search")}
              aria-label={t("diagrams.library.search")}
              className="py-1.5 text-sm"
            />
            {icons.length ? (
              <ul className="grid grid-cols-5 gap-1">
                {icons.map((i) => (
                  <li key={i}>
                    <button
                      type="button"
                      draggable
                      onDragStart={(e) => startDrag(e, { icon: i })}
                      onClick={() => onIcon(i)}
                      title={t(`diagrams.icons.${i}`)}
                      aria-label={t(`diagrams.icons.${i}`)}
                      className="grid aspect-square w-full cursor-grab place-items-center rounded-lg text-slate-700 hover:bg-slate-100 hover:text-brand-600 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      <Icon name={i} className="size-5" />
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-slate-500">{t("diagrams.library.empty")}</p>
            )}
            <p className="text-xs text-slate-500">
              {hasNode ? t("diagrams.library.iconsHint") : t("diagrams.library.iconsHintNone")}
            </p>
          </>
        )}
      </div>
    </div>
  );
}
