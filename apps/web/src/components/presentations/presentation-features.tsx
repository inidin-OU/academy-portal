"use client";

import type { ReactNode } from "react";
import type { PresentationFeatures, SlideFeature } from "@academy/contracts";
import { useI18n } from "@/lib/i18n";

/**
 * What a presentation has, as a row of icons: all features in the same order, greyed when it has
 * none of them, coloured when it does; the tooltip says how much (and whether narration is muted).
 * Slides show only what they have.
 */

export type Feature =
  | "narration"
  | "presenter"
  | "script"
  | "notes"
  | "avatar"
  | "media"
  | "clicks"
  | "boards"
  | "ai"
  | "design"
  | "videos";

/** The order of the icons, and what each looks like when it is on. */
export const FEATURES: { key: Feature; path: string; tone: string }[] = [
  {
    key: "narration",
    path: "M11 5 6 9H2v6h4l5 4V5zM15.5 8.5a5 5 0 0 1 0 7M19 5a9 9 0 0 1 0 14",
    tone: "text-teal-600 dark:text-teal-400",
  },
  {
    key: "presenter",
    path: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.5 21a7.5 7.5 0 0 1 15 0M19 3l.7 1.6L21.3 5l-1.6.7L19 7.3l-.7-1.6L16.7 5l1.6-.4z",
    tone: "text-violet-600 dark:text-violet-400",
  },
  {
    key: "script",
    path: "M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2zM8 9h8M8 13h5",
    tone: "text-sky-600 dark:text-sky-400",
  },
  {
    key: "notes",
    path: "M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9zM14 3v6h6M8 13h8M8 17h5",
    tone: "text-blue-700 dark:text-blue-300",
  },
  {
    key: "avatar",
    path: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 12a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM6.8 18.4a6 6 0 0 1 10.4 0",
    tone: "text-purple-600 dark:text-purple-400",
  },
  { key: "media", path: "M4 6h11v12H4zM15 10l5-3v10l-5-3", tone: "text-rose-600 dark:text-rose-400" },
  {
    key: "clicks",
    path: "M9 9l10 4-4 2-2 4zM5 3v3M3 5h3M4.5 9.5 3 11M9.5 4.5 11 3",
    tone: "text-amber-600 dark:text-amber-400",
  },
  {
    key: "boards",
    path: "M3 4h18v12H3zM8 20l4-4 4 4M7 12c2-3 3 1 5-2s3 1 5-1",
    tone: "text-emerald-600 dark:text-emerald-400",
  },
  {
    key: "ai",
    path: "M12 3l1.8 4.7 4.7 1.8-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8zM19 15l.8 2.2 2.2.8-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z",
    tone: "text-fuchsia-600 dark:text-fuchsia-400",
  },
  {
    key: "design",
    path: "M12 3a9 9 0 1 0 0 18c1 0 1.5-.8 1.5-1.5 0-.9-.7-1.2-.7-2 0-.8.7-1.5 1.5-1.5H17a4 4 0 0 0 4-4c0-5-4-9-9-9zM7.5 11h.01M10 7.5h.01M15 7.5h.01",
    tone: "text-indigo-600 dark:text-indigo-400",
  },
  { key: "videos", path: "M3 5h18v14H3zM10 9l5 3-5 3z", tone: "text-orange-600 dark:text-orange-400" },
];
const OFF = "text-slate-300 dark:text-slate-600";
const MUTED = "text-amber-500 dark:text-amber-400";

export function FeatureIcon({ path, className = "size-4" }: { path: string; className?: string }) {
  return (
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
      <path d={path} />
    </svg>
  );
}

/** How much of a feature a presentation has: a count of slides, a yes, or nothing. */
export function featureState(f: PresentationFeatures, key: Feature): { on: boolean; count: number | null } {
  if (key === "presenter" || key === "design") return { on: f[key], count: null };
  return { on: f[key] > 0, count: f[key] };
}

/** One sentence per feature: its name and how much of it there is. */
export function useFeatureText() {
  const { t } = useI18n();
  return (f: PresentationFeatures, key: Feature, slides: number) => {
    const { on, count } = featureState(f, key);
    const name = t(`studio.presentations.features.${key}`);
    if (!on) return t("studio.presentations.features.none", { name });
    if (key === "narration" && f.narrationMuted)
      return t("studio.presentations.features.narrationMutedState", { count: count ?? 0, total: slides });
    if (key === "videos") return t("studio.presentations.features.videosState", { count: count ?? 0 });
    if (count === null) return t("studio.presentations.features.on", { name });
    return t("studio.presentations.features.slides", { name, count, total: slides });
  };
}

/** The overview: every feature as an icon, coloured where the presentation has it. */
export function FeatureIcons({
  features,
  slides,
  className = "",
}: {
  features: PresentationFeatures;
  slides: number;
  className?: string;
}) {
  const { t } = useI18n();
  const text = useFeatureText();
  return (
    <ul
      className={`flex flex-wrap items-center gap-1 ${className}`}
      aria-label={t("studio.presentations.features.label")}
    >
      {FEATURES.map(({ key, path, tone }) => {
        const { on } = featureState(features, key);
        const label = text(features, key, slides);
        return (
          <li
            key={key}
            title={label}
            aria-label={label}
            className={on ? (key === "narration" && features.narrationMuted ? MUTED : tone) : OFF}
          >
            <FeatureIcon path={path} />
          </li>
        );
      })}
    </ul>
  );
}

/** The editor: each feature on a line with how much of it there is, and what can be done about it. */
export function FeatureList({
  features,
  slides,
  actions = {},
  hide = [],
}: {
  features: PresentationFeatures;
  slides: number;
  actions?: Partial<Record<Feature, ReactNode>>;
  hide?: Feature[];
}) {
  const text = useFeatureText();
  return (
    <ul className="space-y-1.5">
      {FEATURES.filter((f) => !hide.includes(f.key)).map(({ key, path, tone }) => {
        const { on } = featureState(features, key);
        return (
          <li key={key} className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
            <span className={on ? (key === "narration" && features.narrationMuted ? MUTED : tone) : OFF}>
              <FeatureIcon path={path} />
            </span>
            <span className={`min-w-0 flex-1 ${on ? "text-slate-700 dark:text-slate-200" : "text-slate-400"}`}>
              {text(features, key, slides)}
            </span>
            {actions[key]}
          </li>
        );
      })}
    </ul>
  );
}

/** A slide in the editor's properties: what it has, with names. */
export function SlideFeatureChips({ features, muted = false }: { features: SlideFeature[]; muted?: boolean }) {
  const { t } = useI18n();
  if (!features.length) return <p className="text-xs text-slate-500">{t("studio.presentations.features.slideNone")}</p>;
  return (
    <ul className="flex flex-wrap gap-1.5">
      {FEATURES.filter((f) => features.includes(f.key as SlideFeature)).map(({ key, path, tone }) => (
        <li
          key={key}
          className={`inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] dark:bg-slate-800 ${key === "narration" && muted ? MUTED : tone}`}
        >
          <FeatureIcon path={path} className="size-3.5" />
          {t(`studio.presentations.features.${key}`)}
        </li>
      ))}
    </ul>
  );
}

/** A slide in the editor's path list: only what it has. */
export function SlideFeatureIcons({ features, muted = false }: { features: SlideFeature[]; muted?: boolean }) {
  const { t } = useI18n();
  if (!features.length) return null;
  return (
    <span
      className="flex shrink-0 items-center gap-0.5"
      aria-label={features.map((k) => t(`studio.presentations.features.${k}`)).join(", ")}
    >
      {FEATURES.filter((f) => features.includes(f.key as SlideFeature)).map(({ key, path, tone }) => (
        <span
          key={key}
          title={t(`studio.presentations.features.${key}`)}
          className={key === "narration" && muted ? MUTED : tone}
        >
          <FeatureIcon path={path} className="size-3.5" />
        </span>
      ))}
    </span>
  );
}
