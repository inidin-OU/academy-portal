"use client";

/** A node on the canvas: its shape in its colour, icon and text, and the chips of its info card. */

import { useContext, type ContextType, type ReactNode } from "react";
import { Handle, NodeResizer, Position, type NodeProps } from "@xyflow/react";
import { type DiagramShape } from "@academy/contracts";
import { useI18n } from "@/lib/i18n";
import { Icon, isIcon } from "../look";
import { DiagramPalette } from "../palette";
import { BACKDROP, PRIO } from "../model";
import { Chip, DONE, PRIO_STYLE } from "../panels";
import { ShapeNode, Live } from "./flow-model";

export const RADIUS: Partial<Record<DiagramShape, string>> = {
  rect: "4px",
  round: "12px",
  pill: "9999px",
  ellipse: "50%",
  sticky: "3px",
  zone: "10px",
  ring: "50%",
};
/** A colour with some transparency, for backgrounds that overlap (Venn) or lie under other nodes. */
export const soft = (hex: string, alpha: string) => (hex.startsWith("#") && hex.length === 7 ? hex + alpha : hex);

const useLive = () => useContext(Live);

/** What a node shows besides its shape: its state by the SmartRules, its figure, and its frame's colour. */
function lookOf(
  id: string,
  data: ShapeNode["data"],
  selected: boolean,
  live: ReturnType<typeof useLive>,
  palette: ContextType<typeof DiagramPalette>,
) {
  const { values, rules } = live;
  const back = BACKDROP.has(data.shape);
  const done = !back && rules.done && data.status === "done" && data.color !== "navy" && data.color !== "teal";
  const p = done ? DONE : palette[data.color];
  const result = values.get(id);
  const counted = Boolean(data.formula?.trim()) || data.cost != null;
  const value = result?.value ?? null;
  const over = rules.budget && data.budget != null && value != null && value > data.budget;
  const showPrio = rules.priority && data.prio > 0;
  const edge = over ? "#b42318" : selected ? "#1fb5b0" : p.stroke;
  return { back, done, p, result, counted, value, over, showPrio, edge };
}
type Look = ReturnType<typeof lookOf>;

/** Whether a node shows chips under its text: none on a background, else any figure, mark, tag, note, link or file. */
const hasChips = (data: ShapeNode["data"], look: Look) =>
  !look.back &&
  (look.showPrio ||
    look.done ||
    look.counted ||
    data.tags.length > 0 ||
    data.note.trim() !== "" ||
    data.links.length > 0 ||
    data.files.length > 0);

/** Where a node's text sits: top left in a zone, near the top of a ring, below a milestone's mark, else centred. */
const placeOf = (shape: ShapeNode["data"]["shape"]) =>
  shape === "zone"
    ? "items-start justify-start p-2.5 text-left"
    : shape === "ring"
      ? "justify-start pt-[9%]"
      : shape === "milestone"
        ? "justify-start pt-7"
        : "justify-center";

/**
 * A line as a shape: a bar across the middle, its label above it. Called as a function, not rendered as
 * a component, so a node changed to or from a line keeps its root element and resizer as before.
 */
function lineShape({
  data,
  p,
  selected,
  resizer,
}: {
  data: ShapeNode["data"];
  p: Look["p"];
  selected: boolean;
  resizer: ReactNode;
}) {
  return (
    <div className="relative size-full">
      {resizer}
      <div
        className="absolute inset-x-0 top-1/2 -mt-[1.5px] h-[3px] rounded-full"
        style={{ background: selected ? "#1fb5b0" : p.stroke === "#cdd7e4" ? "#5a6a84" : p.stroke }}
      />
      {data.label && (
        <span
          className="absolute bottom-1/2 left-1 mb-1.5 text-xs font-bold whitespace-nowrap"
          style={{ color: p.stroke === "#cdd7e4" ? "#34425a" : p.stroke }}
        >
          {data.label}
        </span>
      )}
    </div>
  );
}

/** The outline of a diamond, a band or a milestone, drawn under the node's text. */
function ShapeOutline({ data, look }: { data: ShapeNode["data"]; look: Look }) {
  const { p, edge, over } = look;
  return (
    <>
      {data.shape === "diamond" && (
        <svg
          className="absolute inset-0 size-full overflow-visible"
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          aria-hidden
        >
          <polygon
            points="50,1 99,50 50,99 1,50"
            fill={p.fill}
            stroke={edge}
            strokeWidth={over ? 2 : 1.5}
            vectorEffect="non-scaling-stroke"
          />
        </svg>
      )}
      {data.shape === "band" && (
        <svg
          className="absolute inset-0 size-full overflow-visible"
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          aria-hidden
        >
          <polygon
            points="0,0 100,0 88,100 12,100"
            fill={p.fill}
            stroke={edge}
            strokeWidth={1.5}
            vectorEffect="non-scaling-stroke"
          />
        </svg>
      )}
      {data.shape === "milestone" && (
        <svg
          className="absolute top-0 left-1/2 size-6 -translate-x-1/2 overflow-visible"
          viewBox="0 0 24 24"
          aria-hidden
        >
          <polygon
            points="12,1 23,12 12,23 1,12"
            fill={p.fill === "#ffffff" ? "#1a3865" : p.fill}
            stroke={edge}
            strokeWidth={1.5}
          />
        </svg>
      )}
    </>
  );
}

/** The chips under a node's text: its figure, budget, priority, state, tags, note, links and files. */
function NodeChips({ data, look }: { data: ShapeNode["data"]; look: Look }) {
  const { t } = useI18n();
  const { rules, money } = useLive();
  const { result, counted, value, over, showPrio, done } = look;
  return (
    <span className="flex max-w-full flex-wrap justify-center gap-1">
      {counted &&
        (result?.error ? (
          <Chip className="border-red-300 text-red-700">ƒ {t("diagrams.chips.error")}</Chip>
        ) : (
          value != null && (
            <Chip className="border-brand-200 text-brand-600 tabular-nums">
              {data.formula?.trim() && rules.formulas ? "ƒ " : ""}
              {money(value)}
            </Chip>
          )
        ))}
      {rules.budget && data.budget != null && value != null && (
        <Chip className={over ? "border-red-300 bg-red-50! text-red-700" : "border-green-300 text-green-800"}>
          {over ? t("diagrams.chips.over", { amount: money(value - data.budget) }) : t("diagrams.chips.within")}
        </Chip>
      )}
      {showPrio && (
        <Chip className={PRIO_STYLE[data.prio]}>
          <Icon name="flag" className="size-2.5" />
          {t(`diagrams.priority.${PRIO[data.prio]!}`)}
        </Chip>
      )}
      {done && (
        <Chip className="border-green-300 text-green-800">
          <Icon name="check" className="size-2.5" />
          {t("diagrams.status.done")}
        </Chip>
      )}
      {data.tags.slice(0, 2).map((tag) => (
        <Chip key={tag} className="border-slate-300 text-slate-600">
          #{tag}
        </Chip>
      ))}
      {data.note.trim() !== "" && (
        <Chip className="border-slate-300 text-slate-600">
          <Icon name="file" className="size-2.5" />
        </Chip>
      )}
      {data.links.length > 0 && (
        <Chip className="border-brand-200 text-brand-600">
          <Icon name="link" className="size-2.5" />
          {data.links.length}
        </Chip>
      )}
      {data.files.length > 0 && (
        <Chip className="border-slate-300 text-slate-600">
          <Icon name="clip" className="size-2.5" />
          {data.files.length}
        </Chip>
      )}
    </span>
  );
}

/** The node's box: its text, in its colour and frame, and its chips. */
function NodeBox({
  data,
  selected,
  look,
  chips,
}: {
  data: ShapeNode["data"];
  selected: boolean;
  look: Look;
  chips: boolean;
}) {
  const { back, p, over, edge } = look;
  const framed = !["diamond", "text", "band", "milestone"].includes(data.shape);
  const place = placeOf(data.shape);
  return (
    <div
      className={`relative flex size-full flex-col items-center gap-1 overflow-hidden text-center leading-snug ${place} ${back ? "text-[12px] font-semibold" : "text-[13px] font-medium"} ${data.shape === "diamond" ? "px-[18%]" : data.shape === "band" ? "px-[14%]" : back ? "" : "px-3"} ${data.shape === "sticky" ? "shadow-md" : ""}`}
      style={{
        color: data.shape === "text" || data.shape === "milestone" ? "#1b2a44" : p.text,
        background: framed ? (back ? soft(p.fill, data.shape === "ring" ? "99" : "cc") : p.fill) : "transparent",
        border: framed
          ? `${over ? 2 : 1.5}px solid ${edge}`
          : selected && !["diamond", "band"].includes(data.shape)
            ? "1.5px dashed #1fb5b0"
            : "1.5px solid transparent",
        borderRadius: RADIUS[data.shape] ?? "6px",
      }}
    >
      <span
        className={`flex max-w-full items-center gap-1.5 ${data.shape === "zone" ? "text-[11px] tracking-wide uppercase" : "justify-center"}`}
      >
        {isIcon(data.icon) && <Icon name={data.icon} />}
        <span className="line-clamp-3 break-words whitespace-pre-wrap">{data.label}</span>
      </span>
      {chips && <NodeChips data={data} look={look} />}
    </div>
  );
}

/** A node: its shape in its colour, icon and text, and below that what the info card says about it. */
export function ShapeNodeView({ id, data, selected }: NodeProps<ShapeNode>) {
  const live = useLive();
  const { readOnly } = live;
  // In a course, the course design's colours (ADR 0598).
  const look = lookOf(id, data, selected, live, useContext(DiagramPalette));
  const { back, p } = look;
  const chips = hasChips(data, look);
  const resizer = (
    <NodeResizer
      isVisible={selected && !readOnly}
      minWidth={40}
      minHeight={data.shape === "line" ? 12 : 28}
      keepAspectRatio={data.shape === "ring"}
      color="#1fb5b0"
    />
  );

  if (data.shape === "line") return lineShape({ data, p, selected, resizer });

  return (
    <div className="group relative size-full">
      {resizer}
      <ShapeOutline data={data} look={look} />
      <NodeBox data={data} selected={selected} look={look} chips={chips} />
      {!back &&
        !readOnly &&
        [Position.Top, Position.Right, Position.Bottom, Position.Left].map((pos) => (
          <Handle
            key={pos}
            id={pos}
            type="source"
            position={pos}
            className="size-2.5! border-teal-600! bg-white! opacity-0 transition group-hover:opacity-100"
          />
        ))}
    </div>
  );
}
