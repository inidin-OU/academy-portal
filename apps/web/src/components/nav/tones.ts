/** Each main point's colour, for its icon in the rail and the icons of its pages. */
import type { SectionKey } from "@/lib/nav/routes";

/** Each main point has its colour: its icon in the column and the icons of its pages, so the menu isn't all grey. */
export const SECTION_TONES: Record<SectionKey, { chip: string; on: string; icon: string; active: string }> = {
  start: {
    chip: "bg-sky-50 text-sky-600",
    on: "bg-sky-100 text-sky-700",
    icon: "[&>svg]:text-sky-500",
    active: "bg-sky-50 text-brand-600 [&>svg]:text-sky-600",
  },
  learn: {
    chip: "bg-emerald-50 text-emerald-600",
    on: "bg-emerald-100 text-emerald-700",
    icon: "[&>svg]:text-emerald-500",
    active: "bg-emerald-50 text-brand-600 [&>svg]:text-emerald-600",
  },
  teach: {
    chip: "bg-violet-50 text-violet-600",
    on: "bg-violet-100 text-violet-700",
    icon: "[&>svg]:text-violet-500",
    active: "bg-violet-50 text-brand-600 [&>svg]:text-violet-600",
  },
  exchange: {
    chip: "bg-amber-50 text-amber-600",
    on: "bg-amber-100 text-amber-700",
    icon: "[&>svg]:text-amber-500",
    active: "bg-amber-50 text-brand-600 [&>svg]:text-amber-600",
  },
  people: {
    chip: "bg-teal-50 text-teal-600",
    on: "bg-teal-100 text-teal-700",
    icon: "[&>svg]:text-teal-500",
    active: "bg-teal-50 text-brand-600 [&>svg]:text-teal-600",
  },
  finance: {
    chip: "bg-lime-50 text-lime-700",
    on: "bg-lime-100 text-lime-800",
    icon: "[&>svg]:text-lime-600",
    active: "bg-lime-50 text-brand-600 [&>svg]:text-lime-700",
  },
  manage: {
    chip: "bg-orange-50 text-orange-600",
    on: "bg-orange-100 text-orange-700",
    icon: "[&>svg]:text-orange-500",
    active: "bg-orange-50 text-brand-600 [&>svg]:text-orange-600",
  },
};
