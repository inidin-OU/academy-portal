"use client";

import { useRef, useState, type ReactNode } from "react";
import { useI18n } from "@/lib/i18n";

/** Whole-number percentage in the reader's language (0.42 → "42 %" in German). */
export function usePct() {
  const { number } = useI18n();
  return (x: number) => number(x, { style: "percent", maximumFractionDigits: 0 });
}

/** Stat tile: sentence-case label, one compact figure, optional context line. */
export function StatTile({ label, value, note }: { label: string; value: string | number; note?: string }) {
  const { number } = useI18n();
  return (
    <div className="relative overflow-hidden rounded-xl border border-slate-200 bg-linear-to-br from-white to-sky-50/60 p-4 shadow-sm dark:border-slate-800 dark:from-slate-900 dark:to-slate-900">
      <span
        className="absolute inset-x-0 top-0 h-0.5 bg-linear-to-r from-teal-500 via-sky-400 to-amber-400 opacity-70"
        aria-hidden
      />
      <div className="text-sm text-slate-500">{label}</div>
      <div className="mt-1 text-2xl font-semibold tabular-nums">
        {typeof value === "number" ? number(value, { notation: "compact", maximumFractionDigits: 1 }) : value}
      </div>
      {note && <div className="mt-1 text-xs text-slate-500">{note}</div>}
    </div>
  );
}

/** Chart frame: title, a chart/table switch (every chart has a table view), and the body. */
export function ChartCard({
  title,
  subtitle,
  table,
  children,
}: {
  title: string;
  subtitle?: string;
  table: ReactNode;
  children: ReactNode;
}) {
  const { t } = useI18n();
  const [asTable, setAsTable] = useState(false);
  return (
    <section className="min-w-0 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5 dark:border-slate-800 dark:bg-slate-900">
      <div className="mb-4 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-medium">{title}</h2>
          {subtitle && <p className="text-sm text-slate-500">{subtitle}</p>}
        </div>
        <button
          type="button"
          onClick={() => setAsTable((t) => !t)}
          className="shrink-0 rounded-md px-2 py-1 text-xs text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          aria-pressed={asTable}
        >
          {asTable ? t("analytics.charts.showChart") : t("analytics.charts.showTable")}
        </button>
      </div>
      {asTable ? <div className="overflow-x-auto">{table}</div> : children}
    </section>
  );
}

export function DataTable({ head, rows }: { head: string[]; rows: (string | number)[][] }) {
  return (
    <div className="max-w-full overflow-x-auto">
      <table className="w-full min-w-[20rem] text-left text-sm">
        <thead className="text-xs text-slate-500">
          <tr>
            {head.map((h, i) => (
              <th key={h} className={`py-1.5 font-medium ${i > 0 ? "pl-3 text-right" : ""}`}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
          {rows.map((r, i) => (
            <tr key={i}>
              {r.map((c, j) => (
                <td key={j} className={`py-1.5 ${j > 0 ? "pl-3 text-right tabular-nums" : ""}`}>
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * Horizontal bars from one baseline (single series): thin bars with a rounded
 * data end, the value at the tip, and a hover tooltip per row.
 */
export function BarList({
  rows,
  max,
  format = String,
}: {
  rows: { label: string; value: number; detail?: string }[];
  max?: number;
  format?: (v: number) => string;
}) {
  const { t } = useI18n();
  const top = max ?? Math.max(1, ...rows.map((r) => r.value));
  const [hover, setHover] = useState<number | null>(null);
  if (!rows.length) return <p className="text-sm text-slate-500">{t("analytics.charts.noData")}</p>;
  return (
    <ul className="space-y-1">
      {rows.map((r, i) => (
        <li
          key={`${r.label}-${i}`}
          className="relative grid grid-cols-[minmax(0,7rem)_1fr] sm:grid-cols-[minmax(0,10rem)_1fr] items-center gap-3 rounded-md px-1 py-1 hover:bg-slate-50 dark:hover:bg-slate-800/50"
          onMouseEnter={() => setHover(i)}
          onMouseLeave={() => setHover(null)}
        >
          <span className="truncate text-sm text-slate-600 dark:text-slate-400" title={r.label}>
            {r.label}
          </span>
          <span className="flex items-center gap-2">
            <span
              className="h-3 max-w-[calc(100%-4rem)] rounded-r-[4px]"
              style={{
                width: `${(r.value / top) * 100}%`,
                minWidth: r.value > 0 ? 2 : 0,
                background: "var(--series-1)",
              }}
            />
            <span className="text-xs tabular-nums text-slate-700 dark:text-slate-300">{format(r.value)}</span>
          </span>
          {hover === i && r.detail && (
            <span
              role="tooltip"
              className="pointer-events-none absolute right-2 top-full z-10 mt-1 rounded-md bg-slate-900 px-2 py-1 text-xs text-white shadow dark:bg-slate-100 dark:text-slate-900"
            >
              {r.detail}
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}

/** Single-series area over time with a crosshair tooltip (e.g. viewers across a video). */
export function AreaChart({
  points,
  xFormat,
  yLabel,
  yFormat,
  yMax,
  limit,
  empty,
}: {
  points: { x: number; y: number }[];
  xFormat: (x: number) => string;
  yLabel: string;
  /** How values read (default: plain numbers). */
  yFormat?: (y: number) => string;
  /** The top of the scale (default: the largest value). */
  yMax?: number;
  /** A dashed line where the value becomes a problem. */
  limit?: number;
  /** Shown with fewer than two points. */
  empty?: string;
}) {
  const W = 600;
  const H = 160;
  const pad = { l: 28, r: 8, t: 8, b: 20 };
  const { t, number } = useI18n();
  const svgRef = useRef<SVGSVGElement>(null);
  const [hover, setHover] = useState<number | null>(null);
  if (points.length < 2)
    return <p className="text-sm text-slate-500">{empty ?? t("analytics.charts.notEnoughViews")}</p>;
  const fmt = yFormat ?? ((y: number) => number(y));
  const maxX = points[points.length - 1]!.x;
  const maxY = Math.max(yMax ?? 1, ...points.map((p) => p.y), limit ?? 0);
  const sx = (x: number) => pad.l + (x / (maxX || 1)) * (W - pad.l - pad.r);
  const sy = (y: number) => pad.t + (1 - y / maxY) * (H - pad.t - pad.b);
  const line = points.map((p, i) => `${i ? "L" : "M"}${sx(p.x).toFixed(1)},${sy(p.y).toFixed(1)}`).join("");
  const area = `${line}L${sx(maxX)},${sy(0)}L${sx(0)},${sy(0)}Z`;
  const ticks = (yFormat ? [0, maxY / 2, maxY] : [0, Math.ceil(maxY / 2), maxY]).filter(
    (v, i, a) => a.indexOf(v) === i,
  );
  const h = hover !== null ? points[hover]! : null;

  function onMove(e: React.PointerEvent<SVGSVGElement>) {
    const rect = svgRef.current!.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * W;
    const xv = ((x - pad.l) / (W - pad.l - pad.r)) * maxX;
    let best = 0;
    for (let i = 1; i < points.length; i++) if (Math.abs(points[i]!.x - xv) < Math.abs(points[best]!.x - xv)) best = i;
    setHover(best);
  }

  return (
    <div className="relative">
      <svg
        ref={svgRef}
        viewBox={`0 0 ${W} ${H}`}
        className="w-full touch-pan-y"
        role="img"
        aria-label={yLabel}
        onPointerMove={onMove}
        onPointerLeave={() => setHover(null)}
      >
        {ticks.map((tick) => (
          <g key={tick}>
            <line x1={pad.l} x2={W - pad.r} y1={sy(tick)} y2={sy(tick)} stroke="var(--viz-grid)" strokeWidth={1} />
            <text x={pad.l - 6} y={sy(tick) + 4} textAnchor="end" className="fill-slate-500 text-[10px]">
              {fmt(tick)}
            </text>
          </g>
        ))}
        <text x={pad.l} y={H - 4} className="fill-slate-500 text-[10px]">
          {xFormat(0)}
        </text>
        <text x={W - pad.r} y={H - 4} textAnchor="end" className="fill-slate-500 text-[10px]">
          {xFormat(maxX)}
        </text>
        <path d={area} fill="var(--series-1-wash)" />
        <path
          d={line}
          fill="none"
          stroke="var(--series-1)"
          strokeWidth={2}
          strokeLinejoin="round"
          strokeLinecap="round"
        />
        {limit !== undefined && (
          <line
            x1={pad.l}
            x2={W - pad.r}
            y1={sy(limit)}
            y2={sy(limit)}
            stroke="currentColor"
            className="text-slate-400"
            strokeWidth={1}
            strokeDasharray="4 4"
          />
        )}
        {h && (
          <g>
            <line
              x1={sx(h.x)}
              x2={sx(h.x)}
              y1={pad.t}
              y2={sy(0)}
              stroke="currentColor"
              className="text-slate-400"
              strokeWidth={1}
            />
            <circle
              cx={sx(h.x)}
              cy={sy(h.y)}
              r={4.5}
              fill="var(--series-1)"
              stroke="white"
              strokeWidth={2}
              className="dark:stroke-slate-900"
            />
          </g>
        )}
      </svg>
      {h && (
        <div
          role="tooltip"
          className="pointer-events-none absolute top-0 z-10 -translate-x-1/2 rounded-md bg-slate-900 px-2 py-1 text-xs whitespace-nowrap text-white shadow dark:bg-slate-100 dark:text-slate-900"
          style={{ left: `${(sx(h.x) / W) * 100}%` }}
        >
          {xFormat(h.x)} · {yLabel}: {fmt(h.y)}
        </div>
      )}
    </div>
  );
}
