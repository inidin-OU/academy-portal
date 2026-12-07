/** A small picture of each template, for the picker. */
import type { ReactNode } from "react";
import type { Template } from "./look";

/** A small picture of each template, for the start page and the list. */
export function DiagramThumb({ type, className }: { type: Template; className?: string }) {
  const N = "#1a3865",
    T = "#0e8c88",
    L = "#9db5d9",
    S = "#e6f7f6",
    B = "#eef3fa",
    A = "#fdf3e1",
    AS = "#e7c387",
    W = "#ffffff",
    G = "#cdd7e4";
  /** A rectangle of the picture: where it sits and how big it is, its colours, its rounding. */
  const box = (
    { x, y, w, h }: { x: number; y: number; w: number; h: number },
    fill: string,
    stroke: string,
    rx = 5,
  ) => (
    <rect key={`${x}-${y}`} x={x} y={y} width={w} height={h} rx={rx} fill={fill} stroke={stroke} strokeWidth={1.2} />
  );
  const art: Record<Template, ReactNode> = {
    costs: (
      <>
        <g stroke={L} strokeWidth={1.5} fill="none">
          <path d="M100 32V44H40V54M100 44H160V54M100 44V54" />
        </g>
        {box({ x: 66, y: 10, w: 68, h: 22 }, N, N)}
        <text
          x="100"
          y="25"
          textAnchor="middle"
          fontSize="9"
          fontWeight="700"
          fill="#fff"
          fontFamily="Inter, sans-serif"
        >
          ∑ €
        </text>
        {[40, 100, 160].map((x) => (
          <g key={x}>
            {box({ x: x - 25, y: 54, w: 50, h: 28 }, B, L)}
            <rect x={x - 16} y={70} width="32" height="7" rx="3.5" fill={W} stroke={L} strokeWidth={0.8} />
          </g>
        ))}
        <rect x="64" y="90" width="72" height="12" rx="6" fill="#e7f5ee" stroke="#86c9a5" />
      </>
    ),
    kanban: (
      <>
        {[12, 76, 140].map((x, i) => (
          <g key={x}>
            <rect x={x} y="10" width="50" height="90" rx="6" fill="#eef2f7" />
            {Array.from({ length: 3 - (i % 2) }, (_, j) => box({ x: x + 5, y: 22 + j * 22, w: 40, h: 17 }, W, G, 3))}
          </g>
        ))}
        <rect x="17" y="27" width="4" height="7" fill="#b42318" />
      </>
    ),
    fishbone: (
      <>
        <line x1="14" y1="55" x2="150" y2="55" stroke={N} strokeWidth={2.5} />
        <g stroke={L} strokeWidth={1.6}>
          <line x1="36" y1="16" x2="60" y2="55" />
          <line x1="84" y1="16" x2="108" y2="55" />
          <line x1="36" y1="94" x2="60" y2="55" />
          <line x1="84" y1="94" x2="108" y2="55" />
        </g>
        <g fill={G}>
          <rect x="22" y="30" width="22" height="4" rx="2" />
          <rect x="70" y="30" width="22" height="4" rx="2" />
          <rect x="22" y="76" width="22" height="4" rx="2" />
          <rect x="70" y="76" width="22" height="4" rx="2" />
        </g>
        {box({ x: 150, y: 38, w: 40, h: 34 }, "#fcebea", "#ebb1ac", 6)}
      </>
    ),
    timeline: (
      <>
        <line x1="14" y1="70" x2="186" y2="70" stroke={N} strokeWidth={2.5} />
        {box({ x: 14, y: 34, w: 58, h: 11 }, S, T)}
        {box({ x: 74, y: 34, w: 46, h: 11 }, B, L)}
        {box({ x: 122, y: 34, w: 64, h: 11 }, A, AS)}
        {box({ x: 60, y: 49, w: 50, h: 10 }, "#f1edfb", "#c6b6ee")}
        {[24, 72, 120, 170].map((x) => (
          <rect key={x} x={x - 5} y="65" width="10" height="10" transform={`rotate(45 ${x} 70)`} fill={N} />
        ))}
        <g fill={G}>
          <rect x="12" y="84" width="26" height="5" rx="2" />
          <rect x="60" y="84" width="26" height="5" rx="2" />
          <rect x="108" y="84" width="26" height="5" rx="2" />
          <rect x="157" y="84" width="26" height="5" rx="2" />
        </g>
      </>
    ),
    funnel: (
      <>
        {["#1a3865", "#2f5f9e", "#0e8c88", "#1fb5b0"].map((c, i) => {
          const y = 10 + i * 23,
            a = 160 - i * 34,
            b = 160 - (i + 1) * 34;
          return (
            <polygon
              key={c}
              points={`${100 - a / 2},${y} ${100 + a / 2},${y} ${100 + b / 2},${y + 20} ${100 - b / 2},${y + 20}`}
              fill={c}
            />
          );
        })}
      </>
    ),
    matrix: (
      <>
        <rect x="40" y="8" width="72" height="46" fill={S} />
        <rect x="112" y="8" width="72" height="46" fill={B} />
        <rect x="40" y="54" width="72" height="46" fill="#f6f9fc" />
        <rect x="112" y="54" width="72" height="46" fill="#fcebea" />
        <rect x="40" y="8" width="144" height="92" fill="none" stroke={G} />
        {box({ x: 54, y: 20, w: 30, h: 18 }, "#fff4b8", "#e5cf5f", 2)}
        {box({ x: 132, y: 22, w: 30, h: 18 }, "#fff4b8", "#e5cf5f", 2)}
        {box({ x: 60, y: 70, w: 30, h: 18 }, "#fff4b8", "#e5cf5f", 2)}
        <path d="M28 100V12M24 16l4-4 4 4" stroke="#5a6a84" strokeWidth={1.3} fill="none" />
      </>
    ),
    venn: (
      <>
        <circle cx="84" cy="46" r="30" fill="#dbe5f3" fillOpacity={0.85} stroke={L} />
        <circle cx="116" cy="46" r="30" fill="#c9efec" fillOpacity={0.75} stroke="#86d1cc" />
        <circle cx="100" cy="72" r="30" fill={A} fillOpacity={0.8} stroke={AS} />
      </>
    ),
    onion: (
      <>
        <circle cx="100" cy="55" r="48" fill={B} stroke="#b9cbe6" />
        <circle cx="100" cy="55" r="36" fill="#dbe5f3" stroke={L} />
        <circle cx="100" cy="55" r="24" fill="#b9cbe6" stroke="#7d9cc8" />
        <circle cx="100" cy="55" r="12" fill={N} />
      </>
    ),
    tags: (
      <>
        {(
          [
            [14, 18, 46, N, 1],
            [66, 18, 64, T, 1],
            [136, 18, 50, "#86d1cc", 0.55],
            [14, 46, 70, L, 0.55],
            [90, 46, 44, AS, 0.55],
            [140, 46, 46, "#c6b6ee", 0.55],
            [14, 74, 52, "#ebb1ac", 0.55],
            [72, 74, 76, L, 0.55],
          ] as const
        ).map(([x, y, w, c, o]) => (
          <rect key={`${x}-${y}`} x={x} y={y} width={w} height="18" rx="9" fill={c} fillOpacity={o} />
        ))}
      </>
    ),
    mindmap: (
      <>
        <g stroke={L} strokeWidth={2} fill="none">
          <path d="M100 55C130 55 128 26 146 26" />
          <path d="M100 55C130 55 128 84 146 84" />
          <path d="M100 55C70 55 72 26 54 26" />
          <path d="M100 55C70 55 72 84 54 84" />
        </g>
        {box({ x: 72, y: 44, w: 56, h: 22 }, N, N, 11)}
        {box({ x: 146, y: 17, w: 44, h: 18 }, S, T)}
        {box({ x: 146, y: 75, w: 44, h: 18 }, B, L)}
        {box({ x: 10, y: 17, w: 44, h: 18 }, A, AS)}
        {box({ x: 10, y: 75, w: 44, h: 18 }, "#f1edfb", "#c6b6ee")}
      </>
    ),
    flow: (
      <>
        <g stroke="#5a6a84" strokeWidth={1.4} fill="none">
          <path d="M70 22v12M70 62v14M92 48h26" />
        </g>
        {box({ x: 46, y: 8, w: 48, h: 14 }, N, N, 7)}
        <polygon points="70,34 92,48 70,62 48,48" fill={A} stroke={AS} strokeWidth={1.2} />
        {box({ x: 48, y: 76, w: 44, h: 16 }, W, G, 3)}
        {box({ x: 118, y: 40, w: 48, h: 16 }, S, T, 3)}
        <path d="M166 48h10v38H92" stroke="#5a6a84" strokeWidth={1.4} fill="none" strokeDasharray="3 3" />
      </>
    ),
    org: (
      <>
        <g stroke={L} strokeWidth={1.6} fill="none">
          <path d="M100 30V44H40V58M100 44H160V58M100 44V58" />
        </g>
        {box({ x: 76, y: 12, w: 48, h: 18 }, N, N)}
        {box({ x: 18, y: 58, w: 44, h: 18 }, B, L)}
        {box({ x: 78, y: 58, w: 44, h: 18 }, B, L)}
        {box({ x: 138, y: 58, w: 44, h: 18 }, B, L)}
        <g stroke={L} strokeWidth={1.4}>
          <path d="M40 76v8M160 76v8" />
        </g>
        {box({ x: 24, y: 84, w: 32, h: 14 }, W, G)}
        {box({ x: 144, y: 84, w: 32, h: 14 }, W, G)}
      </>
    ),
    concept: (
      <>
        <g stroke={L} strokeWidth={1.5}>
          <line x1="100" y1="55" x2="40" y2="24" />
          <line x1="100" y1="55" x2="160" y2="24" />
          <line x1="100" y1="55" x2="40" y2="88" />
          <line x1="100" y1="55" x2="160" y2="88" />
          <line x1="40" y1="24" x2="160" y2="24" />
        </g>
        <ellipse cx="100" cy="55" rx="30" ry="14" fill={N} />
        {(
          [
            [40, 24, S, T],
            [160, 24, B, L],
            [40, 88, A, AS],
            [160, 88, "#f1edfb", "#c6b6ee"],
          ] as const
        ).map(([x, y, f, s]) => (
          <ellipse key={`${x}-${y}`} cx={x} cy={y} rx="24" ry="11" fill={f} stroke={s} strokeWidth={1.2} />
        ))}
      </>
    ),
  };
  return (
    <svg viewBox="0 0 200 110" className={className} aria-hidden>
      {art[type]}
    </svg>
  );
}
