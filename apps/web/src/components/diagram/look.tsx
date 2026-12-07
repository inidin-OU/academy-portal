/** Defines diagram drawing styles, tools and the set of available starter documents. */
import type { ReactNode } from "react";
import type { DiagramColor, DiagramDocInput, DiagramEdgeKind, DiagramType } from "@academy/contracts";
import {
  kanbanStarter,
  fishboneStarter,
  timelineStarter,
  funnelStarter,
  matrixStarter,
  vennStarter,
  onionStarter,
} from "./starters/starters-a";
import {
  tagsStarter,
  costsStarter,
  mindmapStarter,
  flowStarter,
  orgStarter,
  conceptStarter,
} from "./starters/starters-b";
import type { T } from "./starters/common";
export { SIZE } from "./shape-size";

/** Fill, border and text of each node colour: the Academy's navy and teal, plus soft tints. */
export const PALETTE: Record<DiagramColor, { fill: string; stroke: string; text: string }> = {
  white: { fill: "#ffffff", stroke: "#cdd7e4", text: "#1b2a44" },
  navy: { fill: "#1a3865", stroke: "#1a3865", text: "#ffffff" },
  teal: { fill: "#0e8c88", stroke: "#0e8c88", text: "#ffffff" },
  navySoft: { fill: "#eef3fa", stroke: "#9db5d9", text: "#1b2a44" },
  tealSoft: { fill: "#e6f7f6", stroke: "#86d1cc", text: "#0b4f4d" },
  amber: { fill: "#fdf3e1", stroke: "#e7c387", text: "#5c3d0a" },
  rose: { fill: "#fcebea", stroke: "#ebb1ac", text: "#6b1f1a" },
  violet: { fill: "#f1edfb", stroke: "#c6b6ee", text: "#3b2a73" },
  slate: { fill: "#eef2f7", stroke: "#b8c4d4", text: "#34425a" },
  sticky: { fill: "#fff4b8", stroke: "#e5cf5f", text: "#4a3f06" },
};

/** How lines run in each kind of diagram. */
export const PATH: Record<DiagramType, "bezier" | "step" | "straight"> = {
  mindmap: "bezier",
  flow: "step",
  org: "step",
  concept: "straight",
  kanban: "bezier",
  fishbone: "straight",
  timeline: "bezier",
  funnel: "straight",
  matrix: "straight",
  venn: "straight",
  onion: "straight",
  tags: "straight",
};
/** What a line drawn by hand becomes. */
export const NEW_EDGE: Record<DiagramType, DiagramEdgeKind> = {
  mindmap: "branch",
  flow: "arrow",
  org: "branch",
  concept: "arrow",
  kanban: "dependency",
  fishbone: "branch",
  timeline: "dependency",
  funnel: "arrow",
  matrix: "arrow",
  venn: "arrow",
  onion: "arrow",
  tags: "arrow",
};

const ICON_PATHS = {
  bulb: <path d="M9 18h6M10 22h4M12 2a7 7 0 0 0-4 12.7V16h8v-1.3A7 7 0 0 0 12 2z" />,
  target: (
    <>
      <circle cx="12" cy="12" r="9" />
      <circle cx="12" cy="12" r="5" />
      <circle cx="12" cy="12" r="1" />
    </>
  ),
  layers: (
    <>
      <path d="M12 3l9 5-9 5-9-5z" />
      <path d="M3 13l9 5 9-5" />
    </>
  ),
  calendar: (
    <>
      <rect x="3" y="5" width="18" height="16" rx="2" />
      <path d="M16 3v4M8 3v4M3 11h18" />
    </>
  ),
  users: (
    <>
      <circle cx="9" cy="8" r="4" />
      <path d="M2 21a7 7 0 0 1 14 0M16 4a4 4 0 0 1 0 8M22 21a7 7 0 0 0-4-6.3" />
    </>
  ),
  user: (
    <>
      <circle cx="12" cy="8" r="4" />
      <path d="M4 21a8 8 0 0 1 16 0" />
    </>
  ),
  book: (
    <>
      <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V3H6.5A2.5 2.5 0 0 0 4 5.5z" />
      <path d="M4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5" />
    </>
  ),
  video: (
    <>
      <rect x="2" y="6" width="14" height="12" rx="2" />
      <path d="M16 10l6-3v10l-6-3" />
    </>
  ),
  quiz: (
    <>
      <rect x="3" y="3" width="18" height="18" rx="2" />
      <path d="M8 12l3 3 5-6" />
    </>
  ),
  flag: <path d="M5 21V4M5 4h11l-2 4 2 4H5" />,
  clock: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </>
  ),
  star: <path d="M12 3l2.8 5.7 6.2.9-4.5 4.4 1 6.2L12 17.3 6.5 20.2l1-6.2L3 9.6l6.2-.9z" />,
  alert: (
    <>
      <path d="M12 3l10 18H2z" />
      <path d="M12 10v4M12 17.5h.01" />
    </>
  ),
  check: <path d="M5 12l5 5 9-10" />,
  chat: <path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z" />,
  chart: <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />,
  file: (
    <>
      <path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z" />
      <path d="M14 3v6h6" />
    </>
  ),
  lock: (
    <>
      <rect x="4" y="11" width="16" height="10" rx="2" />
      <path d="M8 11V7a4 4 0 0 1 8 0v4" />
    </>
  ),
  mail: (
    <>
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <path d="M3 7l9 6 9-6" />
    </>
  ),
  building: (
    <>
      <path d="M3 21h18M5 21V7l7-4 7 4v14" />
      <path d="M9 21v-6h6v6M9 10h.01M15 10h.01" />
    </>
  ),
  board: (
    <>
      <rect x="3" y="3" width="18" height="13" rx="2" />
      <path d="M12 16v5M8 21h8M7 12c1.5-3 3-4 4-2s2.5 1 4-3" />
    </>
  ),
  slides: (
    <>
      <rect x="3" y="4" width="18" height="12" rx="1.5" />
      <path d="M12 16v4M8 20h8" />
    </>
  ),
} satisfies Record<string, ReactNode>;
export type IconName = keyof typeof ICON_PATHS;
export const ICONS = Object.keys(ICON_PATHS) as IconName[];
export const isIcon = (name: string | null): name is IconName => name !== null && name in ICON_PATHS;

/** Icons of the editor itself, not offered for nodes. */
const UI_PATHS = {
  x: <path d="M6 6l12 12M18 6L6 18" />,
  link: (
    <>
      <path d="M10 13a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1" />
      <path d="M14 11a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1" />
    </>
  ),
  clip: <path d="M21 11l-8.5 8.5a5 5 0 0 1-7-7L14 4a3.5 3.5 0 0 1 5 5l-8.5 8.5a2 2 0 0 1-3-3L15 7" />,
  upload: <path d="M12 20V8M7 13l5-5 5 5M4 4h16" />,
  play: <path d="M7 4l13 8-13 8z" />,
  back: <path d="M15 6l-6 6 6 6" />,
  next: <path d="M9 6l6 6-6 6" />,
};

export function Icon({ name, className = "size-4" }: { name: IconName | keyof typeof UI_PATHS; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={`shrink-0 ${className}`}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.9}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      {name in UI_PATHS ? UI_PATHS[name as keyof typeof UI_PATHS] : ICON_PATHS[name as IconName]}
    </svg>
  );
}

/** What the start page offers: each kind, and project costs (an org chart whose nodes add up their costs). */
export const TEMPLATES = [
  "mindmap",
  "flow",
  "org",
  "concept",
  "costs",
  "kanban",
  "fishbone",
  "timeline",
  "funnel",
  "matrix",
  "venn",
  "onion",
  "tags",
] as const;
export type Template = (typeof TEMPLATES)[number];
export const TEMPLATE_TYPE: Record<Template, DiagramType> = {
  mindmap: "mindmap",
  flow: "flow",
  org: "org",
  concept: "concept",
  costs: "org",
  kanban: "kanban",
  fishbone: "fishbone",
  timeline: "timeline",
  funnel: "funnel",
  matrix: "matrix",
  venn: "venn",
  onion: "onion",
  tags: "tags",
};

/** The small example each template opens with. */
export function starterDoc(template: Template, t: T, locale: string): DiagramDocInput {
  switch (template) {
    case "kanban":
      return kanbanStarter(t);
    case "fishbone":
      return fishboneStarter(t);
    case "timeline":
      return timelineStarter(t, locale);
    case "funnel":
      return funnelStarter(t);
    case "matrix":
      return matrixStarter(t);
    case "venn":
      return vennStarter(t);
    case "onion":
      return onionStarter(t);
    case "tags":
      return tagsStarter(t);
    case "costs":
      return costsStarter(t);
    case "mindmap":
      return mindmapStarter(t);
    case "flow":
      return flowStarter(t);
    case "org":
      return orgStarter(t);
    case "concept":
      return conceptStarter(t);
  }
}

export { DiagramThumb } from "./thumb";
