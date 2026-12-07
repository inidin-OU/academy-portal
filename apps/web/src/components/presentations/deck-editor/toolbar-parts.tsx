// The small parts of the deck editor's toolbar and side panel: icons, tool buttons, menus, colour fields,
// steppers and the sketches of slide layouts.
import { useEffect, useRef, type ReactNode } from "react";
import type { DeckFrame, SlideDesign } from "@academy/contracts";
import { Button } from "@/components/ui";
import { PASTELS, layoutItems, layoutRole, type Layout, type LayoutLabels } from "@/lib/deck";

export const SMALL = "px-2.5 py-1.5 text-xs";

export const ICONS = {
  slide: "M3 5h18v12H3zM8 21h8M12 17v4",
  text: "M5 6V4h14v2M12 4v16M9 20h6",
  table: "M3 5h18v14H3zM3 10h18M3 15h18M9 5v14M15 5v14",
  image: "M4 5h16v14H4zM4 16l4.5-4.5 3.5 3.5 2.5-2.5L20 18M15.5 9.5h.01",
  media: "M4 6h11v12H4zM15 10l5-3v10l-5-3",
  shapes: "M4 4h7v7H4zM17.5 13a3.5 3.5 0 1 1 0 7 3.5 3.5 0 0 1 0-7zM14 4l7 7",
  diagram: "M10 3h4v4h-4zM3 17h4v4H3zM17 17h4v4h-4zM12 7v5M5 17v-3h14v3",
  whiteboard: "M3 4h18v12H3zM8 20l4-4 4 4M7 12c2-3 3 1 5-2s3 1 5-1",
  frame: "M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4",
  undo: "M9 14L4 9l5-5M4 9h11a5 5 0 0 1 0 10h-3",
  redo: "M15 14l5-5-5-5M20 9H9a5 5 0 0 0 0 10h3",
  copy: "M8 8h12v12H8zM4 16V4h12",
  trash: "M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3",
  up: "M12 19V5M5 12l7-7 7 7",
  down: "M12 5v14M19 12l-7 7-7-7",
  plus: "M12 5v14M5 12h14",
  minus: "M5 12h14",
  fit: "M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5",
  expand: "M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5",
  shrink: "M9 4v5H4M20 9h-5V4M15 20v-5h5M4 15h5v5",
  panel: "M3 4h18v16H3zM15 4v16",
  play: "M7 4l13 8-13 8z",
  avatar: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.5 21a7.5 7.5 0 0 1 15 0",
} as const;

/** A count with − and + beside it (rows and columns of a table). */
export function Stepper({
  label,
  value,
  max,
  onChange,
}: {
  label: string;
  value: number;
  max: number;
  onChange: (n: number) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-2 text-sm">
      <span>{label}</span>
      <span className="flex items-center gap-1">
        <Button
          variant="secondary"
          className="px-2 py-0.5"
          aria-label={`${label} −`}
          disabled={value <= 1}
          onClick={() => onChange(value - 1)}
        >
          −
        </Button>
        <span className="w-6 text-center tabular-nums">{value}</span>
        <Button
          variant="secondary"
          className="px-2 py-0.5"
          aria-label={`${label} +`}
          disabled={value >= max}
          onClick={() => onChange(value + 1)}
        >
          +
        </Button>
      </span>
    </div>
  );
}

export const Icon = ({ name, className = "size-4" }: { name: keyof typeof ICONS; className?: string }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={1.8}
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    aria-hidden
  >
    <path d={ICONS[name]} />
  </svg>
);

const TOOL =
  "inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-white hover:shadow-sm disabled:pointer-events-none disabled:opacity-40 dark:text-slate-200 dark:hover:bg-slate-700";
export const GROUP = "flex flex-wrap items-center gap-0.5 rounded-xl bg-slate-100/90 p-1 dark:bg-slate-800/80";

export function Tool({
  icon,
  label,
  onClick,
  disabled,
  pressed,
  danger,
  short,
}: {
  icon: keyof typeof ICONS;
  label: string;
  onClick: () => void;
  disabled?: boolean;
  pressed?: boolean;
  danger?: boolean;
  short?: boolean;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={short ? label : undefined}
      aria-pressed={pressed}
      disabled={disabled}
      onClick={onClick}
      className={`${TOOL} ${pressed ? "bg-white shadow-sm ring-1 ring-sky-300 dark:bg-slate-700" : ""} ${danger ? "text-rose-600 dark:text-rose-400" : ""}`}
    >
      <Icon name={icon} />
      {!short && <span>{label}</span>}
    </button>
  );
}

/** A small menu under a toolbar button; closes on a click outside it and its button (the button toggles it), or Escape. */
export function Menu({
  open,
  onClose,
  children,
  className = "",
}: {
  open: boolean;
  onClose: () => void;
  children: ReactNode;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: globalThis.PointerEvent) => !ref.current?.parentElement?.contains(e.target as Node) && onClose();
    const esc = (e: globalThis.KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", esc);
    };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div
      ref={ref}
      role="menu"
      className={`absolute top-full left-0 z-30 mt-2 rounded-2xl border border-slate-200 bg-white p-3 shadow-xl dark:border-slate-700 dark:bg-slate-900 ${className}`}
    >
      {children}
    </div>
  );
}

/** A colour input with a "none" switch, for fills that may be transparent. */
export function ColourField({
  label,
  value,
  onChange,
  noneLabel,
}: {
  label: string;
  value: string | null;
  onChange: (v: string | null) => void;
  noneLabel?: string;
}) {
  return (
    <div className="space-y-1">
      <span className="block text-sm font-medium">{label}</span>
      <div className="flex items-center gap-3">
        <input
          type="color"
          aria-label={label}
          value={value ?? "#ffffff"}
          disabled={value === null}
          onChange={(e) => onChange(e.target.value)}
          className="h-8 w-12 cursor-pointer rounded border border-slate-300 disabled:opacity-40"
        />
        {noneLabel && (
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              className="size-4 accent-brand-600"
              checked={value === null}
              onChange={(e) => onChange(e.target.checked ? null : "#e0f2fe")}
            />
            {noneLabel}
          </label>
        )}
      </div>
    </div>
  );
}

/** The portal's soft colours as swatches, and a field for any other colour. */
export function Swatches({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <div className="space-y-1.5">
      <span className="block text-sm font-medium">{label}</span>
      <div className="flex flex-wrap items-center gap-1.5">
        {PASTELS.map((c) => (
          <button
            key={c}
            type="button"
            aria-label={c}
            aria-pressed={value.toLowerCase() === c}
            onClick={() => onChange(c)}
            className={`size-7 rounded-full border border-slate-300 shadow-sm transition hover:scale-110 dark:border-slate-600 ${value.toLowerCase() === c ? "ring-2 ring-sky-500 ring-offset-2 dark:ring-offset-slate-900" : ""}`}
            style={{ background: c }}
          />
        ))}
        <input
          type="color"
          aria-label={label}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="h-7 w-9 cursor-pointer rounded-lg border border-slate-300"
        />
      </div>
    </div>
  );
}

const THUMB: DeckFrame = {
  id: "thumb",
  type: "frame",
  x: 0,
  y: 0,
  w: 160,
  h: 90,
  rotation: 0,
  title: "",
  notes: "",
  fill: null,
  shape: "rect",
};

/** A sketch of a layout: bars for headings, lines for text, picture boxes for placeholders. */
export function LayoutThumb({ layout, fill: own, design }: { layout: Layout; fill: string; design?: SlideDesign }) {
  const labels: LayoutLabels = { title: "T", subtitle: "S", text: "x", caption: "c", quote: "q" };
  const fill = design ? design[layoutRole(layout)].fill : own;
  const items = layoutItems({ ...THUMB, fill }, layout, labels, design);
  return (
    <svg
      viewBox="0 0 160 90"
      className="w-full rounded-lg border border-slate-200 shadow-sm dark:border-slate-700"
      aria-hidden
    >
      <rect width="160" height="90" rx="6" fill={fill} />
      {items.map((i) => {
        if (i.type === "slot")
          return (
            <g key={i.id}>
              <rect
                x={i.x + 1}
                y={i.y + 1}
                width={i.w - 2}
                height={i.h - 2}
                rx="4"
                fill="#e0f2fe"
                stroke="#38bdf8"
                strokeDasharray="3 2"
              />
              <path d={`M${i.x + i.w / 2 - 8} ${i.y + i.h / 2 + 5}l5-6 4 4 3-3 4 5z`} fill="#38bdf8" />
            </g>
          );
        if (i.type !== "text") return null;
        const heading = i.doc?.content?.[0]?.type === "heading";
        if (heading) {
          const w = Math.min(i.w * 0.8, 90);
          const x = i.doc?.content?.[0]?.attrs?.textAlign === "center" ? i.x + (i.w - w) / 2 : i.x;
          return (
            <rect key={i.id} x={x} y={i.y + i.h / 2 - 4} width={w} height="7" rx="3.5" fill="#0f3b5f" opacity="0.75" />
          );
        }
        const lines = Math.max(1, Math.min(4, Math.floor(i.h / 9)));
        return (
          <g key={i.id}>
            {Array.from({ length: lines }, (_, n) => (
              <rect
                key={n}
                x={i.x}
                y={i.y + 3 + n * 8}
                width={i.w * (n === lines - 1 ? 0.6 : 0.9)}
                height="3"
                rx="1.5"
                fill="#64748b"
                opacity="0.45"
              />
            ))}
          </g>
        );
      })}
    </svg>
  );
}
