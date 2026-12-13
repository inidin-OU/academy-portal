"use client";
// The live room's frame, shared with the lesson room: the full-window shell, control buttons, side tabs and
// overlays. It draws with the course look's tokens (course-*), so a course's design restyles the lesson room.

import { useEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from "react";

/** Stroke icons of the live room (24×24, drawn with currentColor). */
const PATHS = {
  mic: "M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3ZM19 10v2a7 7 0 0 1-14 0v-2M12 19v3",
  micOff:
    "M2 2l20 20M18.9 13.2A7 7 0 0 0 19 12v-2M5 10v2a7 7 0 0 0 12 5M15 9.3V5a3 3 0 0 0-5.7-1.3M9 9v3a3 3 0 0 0 5.1 2.1M12 19v3",
  video:
    "M4 6h10a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2Zm12 7 5.2 3.1a.5.5 0 0 0 .8-.4V8.3a.5.5 0 0 0-.8-.4L16 11",
  videoOff: "M2 2l20 20M10.7 6H14a2 2 0 0 1 2 2v3.3l1 1L22 9v8M16 16a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h2",
  screen: "M4 3h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2ZM8 21h8M12 17v4M12 13V7M9 10l3-3 3 3",
  presentation: "M2 3h20M21 3v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V3m4 18 5-5 5 5",
  pen: "M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z",
  poll: "M3 3v18h18M18 17V9M13 17V5M8 17v-3",
  rooms:
    "M4 3h5a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1ZM15 3h5a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1h-5a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1ZM15 14h5a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1h-5a1 1 0 0 1-1-1v-5a1 1 0 0 1 1-1ZM4 14h5a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-5a1 1 0 0 1 1-1Z",
  smile: "M12 2a10 10 0 1 1 0 20a10 10 0 1 1 0-20M8 14s1.5 2 4 2 4-2 4-2M9 9h.01M15 9h.01",
  hand: "M18 11V6a2 2 0 0 0-4 0v5M14 10V4a2 2 0 0 0-4 0v6M10 10.5V6a2 2 0 0 0-4 0v8M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.9-6-2.3l-3.6-3.6a2 2 0 0 1 2.8-2.8L7 15",
  users:
    "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 3a4 4 0 1 1 0 8a4 4 0 1 1 0-8M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75",
  chat: "M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z",
  question: "M12 2a10 10 0 1 1 0 20a10 10 0 1 1 0-20M9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3M12 17h.01",
  layers: "m12 2 10 5-10 5L2 7Zm-10 15 10 5 10-5M2 12l10 5 10-5",
  clip: "m21.4 11-9.2 9.2a6 6 0 0 1-8.5-8.5l8.6-8.6A4 4 0 1 1 18 8.8l-8.6 8.6a2 2 0 0 1-2.8-2.8l8.5-8.5",
  notes: "M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5ZM14 2v6h6M16 13H8M16 17H8",
  info: "M12 2a10 10 0 1 1 0 20a10 10 0 1 1 0-20M12 16v-4M12 8h.01",
  speaker: "M5 3h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2ZM6 20h3M10.5 20h3M15 20h3",
  gallery:
    "M4 3h6a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1ZM14 3h6a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1h-6a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1ZM14 13h6a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1h-6a1 1 0 0 1-1-1v-6a1 1 0 0 1 1-1ZM4 13h6a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-6a1 1 0 0 1 1-1Z",
  fullscreen: "M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5",
  fullscreenExit: "M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5",
  sidebar: "M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2ZM15 3v18",
  sliders: "M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6",
  record: "M12 2a10 10 0 1 1 0 20a10 10 0 1 1 0-20M12 8a4 4 0 1 1 0 8a4 4 0 1 1 0-8",
  calendar: "M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2ZM16 2v4M8 2v4M3 10h18",
  leave: "M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9",
  lock: "M6 11h12v10H6ZM8 11V7a4 4 0 0 1 8 0v4",
  close: "M18 6 6 18M6 6l12 12",
  link: "M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7",
  // The course player's own.
  check: "M20 6 9 17l-5-5",
  back: "M19 12H5M12 19l-7-7 7-7",
  forward: "M5 12h14M12 5l7 7-7 7",
  list: "M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01",
  transcript: "M4 6h16M4 10h16M4 14h11M4 18h7",
  captions:
    "M3 5h18a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1ZM10.5 10.2a2.5 2.5 0 1 0 0 3.6M17.5 10.2a2.5 2.5 0 1 0 0 3.6",
  sparkle:
    "M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9ZM19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8Z",
} as const;
export type IconName = keyof typeof PATHS;

/** Up to two initials, for avatars without a picture. */
export const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");

export function Icon({ name, className = "size-5" }: { name: IconName; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.9}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden
    >
      <path d={PATHS[name]} />
    </svg>
  );
}

/** The browser's full screen for the whole room, where the browser offers it. */
export function useMonitorFullscreen(el: RefObject<HTMLElement | null>): [boolean, (() => void) | null] {
  const [full, setFull] = useState(false);
  const [supported, setSupported] = useState(false);
  useEffect(() => {
    setSupported(typeof document !== "undefined" && Boolean(document.fullscreenEnabled));
    const update = () => setFull(document.fullscreenElement === el.current);
    document.addEventListener("fullscreenchange", update);
    return () => document.removeEventListener("fullscreenchange", update);
  }, [el]);
  const toggle = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void el.current?.requestFullscreen().catch(() => {});
  };
  return [full, supported ? toggle : null];
}

/**
 * The live room as an app of its own: it fills the browser window (over the Academy's menu
 * and header, page scrolling locked), light, with its own bars. `fullscreen` can take it to
 * the whole monitor on top.
 */
export function RoomShell({
  children,
  shellRef,
  look,
}: {
  children: ReactNode;
  shellRef: RefObject<HTMLDivElement | null>;
  /** The course's design (its course-* variables), for a lesson room; without it the platform's own look. */
  look?: CSSProperties;
}) {
  useEffect(() => {
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = overflow;
    };
  }, []);
  return (
    <div
      ref={shellRef}
      style={look}
      className="course-look fixed inset-0 z-50 flex flex-col overflow-hidden bg-course-ground text-course-text"
    >
      {children}
    </div>
  );
}

type Tone = "default" | "on" | "active" | "danger" | "locked";

const TONES: Record<Tone, string> = {
  default: "bg-course-soft text-course-text hover:bg-course-soft-hover",
  on: "bg-brand-600 text-white hover:bg-brand-700",
  active: "bg-teal-500 text-course-on-accent hover:bg-teal-600 hover:text-white",
  danger: "bg-course-danger text-course-on-danger hover:bg-course-danger-hover",
  locked: "bg-course-soft text-course-faint cursor-not-allowed",
};

/** A round icon button of the control bar; the label shows as a tooltip and to screen readers. */
export function RoundButton({
  icon,
  label,
  onClick,
  tone = "default",
  pressed,
  disabled,
  badge,
  controls,
  expanded,
  face,
}: {
  icon: IconName;
  label: string;
  onClick?: () => void;
  tone?: Tone;
  pressed?: boolean;
  disabled?: boolean;
  /** A small mark in the corner, e.g. a lock. */
  badge?: IconName;
  controls?: string;
  expanded?: boolean;
  /** A picture in place of the icon (ADR 0368). */
  face?: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      aria-controls={controls}
      aria-expanded={expanded}
      className={`relative grid size-12 shrink-0 place-items-center rounded-full transition ${TONES[disabled ? "locked" : tone]}`}
    >
      {face ?? <Icon name={icon} />}
      {badge && (
        <span className="absolute right-0.5 bottom-0.5 grid size-4 place-items-center rounded-full bg-course-surface text-course-text-soft shadow">
          <Icon name={badge} className="size-2.5" />
        </span>
      )}
    </button>
  );
}

/** A group of round buttons on a white pill. */
export function ButtonGroup({ children, label }: { children: ReactNode; label?: string }) {
  return (
    <div
      role="group"
      aria-label={label}
      className="flex items-center gap-2 rounded-full bg-course-surface p-1.5 shadow-course-bar"
    >
      {children}
    </div>
  );
}

/** A small square icon button for the top bar. */
export function BarButton({
  icon,
  label,
  onClick,
  active,
  controls,
  expanded,
}: {
  icon: IconName;
  label: string;
  onClick: () => void;
  active?: boolean;
  controls?: string;
  expanded?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      aria-pressed={active}
      aria-controls={controls}
      aria-expanded={expanded}
      className={`grid size-10 shrink-0 place-items-center rounded-xl transition ${active ? "bg-course-soft text-course-text" : "text-course-text-soft hover:bg-course-soft"}`}
    >
      <Icon name={icon} />
    </button>
  );
}

/** A pill in the top bar: LIVE, recording, the number of people. */
export function Pill({
  children,
  tone = "plain",
}: {
  children: ReactNode;
  tone?: "live" | "rec" | "plain" | "teal" | "warn";
}) {
  const tones = {
    live: "bg-course-danger font-bold tracking-wide text-course-on-danger",
    rec: "bg-course-danger-soft text-course-danger-text",
    plain: "bg-course-soft text-course-text-soft",
    teal: "bg-teal-50 text-teal-700",
    warn: "bg-amber-100 text-amber-900",
  };
  return (
    <span className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-xs ${tones[tone]}`}>
      {children}
    </span>
  );
}

export interface SideTab {
  id: string;
  label: string;
  short: string;
  icon: IconName;
  /** A picture in place of the icon (the lesson's AI tab shows the mascot's portrait, ADR 0368). */
  face?: ReactNode;
  badge?: number | string | null;
}

/** The side panel's tabs: an icon with a short name each, the active one underlined in teal. */
export function SideTabs({
  tabs,
  value,
  onChange,
  label,
}: {
  tabs: SideTab[];
  value: string;
  onChange: (id: string) => void;
  label: string;
}) {
  const list = useRef<HTMLDivElement>(null);
  return (
    <div
      ref={list}
      role="tablist"
      aria-label={label}
      className="flex shrink-0 gap-0.5 overflow-x-auto border-b border-course-line px-2 pt-2"
    >
      {tabs.map((tab) => (
        <button
          key={tab.id}
          type="button"
          role="tab"
          id={`live-tab-${tab.id}`}
          aria-selected={value === tab.id}
          aria-controls="live-side-panel"
          title={tab.label}
          onClick={() => onChange(tab.id)}
          className={`flex min-w-[3.1rem] flex-1 flex-col items-center justify-center gap-1 border-b-2 px-1 pt-1 pb-2 text-[11px] transition ${
            value === tab.id
              ? "border-teal-500 font-medium text-course-text"
              : "border-transparent text-course-muted hover:text-course-text"
          }`}
        >
          <span className="relative inline-flex">
            {tab.face ?? <Icon name={tab.icon} />}
            {tab.badge ? (
              <span className="absolute -top-1.5 -right-2.5 grid h-4 min-w-4 place-items-center rounded-full bg-teal-500 px-1 text-[10px] font-bold text-course-on-accent">
                {tab.badge}
              </span>
            ) : null}
          </span>
          {tab.short}
        </button>
      ))}
    </div>
  );
}

/** A floating panel over the room (settings, planning): a white card with a title and a close button. */
export function Overlay({
  id,
  title,
  onClose,
  children,
  side = "right",
}: {
  id: string;
  title: string;
  onClose: () => void;
  children: ReactNode;
  side?: "right" | "center";
}) {
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [onClose]);
  return (
    <div
      className={`absolute inset-0 z-30 flex bg-course-text/20 p-3 sm:p-6 ${side === "center" ? "items-center justify-center" : "items-stretch justify-end"}`}
      onClick={onClose}
    >
      <div
        id={id}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
        className={`flex max-h-full w-full flex-col overflow-hidden rounded-course border border-course-line bg-course-surface shadow-course-pop ${side === "center" ? "max-w-3xl" : "max-w-xl"}`}
      >
        <div className="flex items-center justify-between gap-3 border-b border-course-line px-5 py-3">
          <h2 className="font-semibold">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={title}
            className="grid size-9 place-items-center rounded-lg text-course-muted hover:bg-course-soft"
          >
            <Icon name="close" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-5">{children}</div>
      </div>
    </div>
  );
}
