// Pieces of the live materials library: its tabs, a list with its loading and empty notes, and the course tab.
// Render functions only, no hooks.
import type { ReactNode } from "react";
import type { CourseDetail, CourseSummary } from "@academy/contracts";
import type { useI18n } from "@/lib/i18n";
import { TABS, itemType, type Tab } from "./live-materials-shared";

/** The texts of the person's language. */
type T = ReturnType<typeof useI18n>["t"];
/** The classes of a list in the library. */
const LIST = "max-h-72 divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800";

/** A grey line in a list (loading, or nothing there). */
export const note = (text: string) => <li className="py-2 text-sm text-slate-500">{text}</li>;

/** A recording's length in minutes (at least one), or nothing when unknown. */
export const minutesOf = (t: T, durationMs: number | null | undefined) =>
  durationMs ? t("live.content.minutes", { count: Math.max(1, Math.round(durationMs / 60000)) }) : "";

/** The library's tabs. */
export function tabsElement(t: T, tab: Tab, setTab: (tab: Tab) => void) {
  return (
    <div className="mb-3 flex flex-wrap gap-1 text-sm" role="tablist">
      {TABS.map((k) => (
        <button
          key={k}
          type="button"
          role="tab"
          aria-selected={tab === k}
          onClick={() => setTab(k)}
          className={`rounded-md px-3 py-1.5 ${tab === k ? "bg-slate-100 font-medium dark:bg-slate-800" : "text-slate-500"}`}
        >
          {t(`live.content.tabs.${k}`)}
        </button>
      ))}
    </div>
  );
}

/** A tab's list: loading while null, the empty note when there is nothing, else a row each. */
export function listElement<X>(t: T, items: X[] | null, empty: ReactNode, toRow: (x: X) => ReactNode) {
  return (
    <ul className={LIST}>
      {items === null && note(t("common.loading"))}
      {items?.length === 0 && empty}
      {items?.map(toRow)}
    </ul>
  );
}

/** A course item that can be shown, with the module it is in. */
type Item = { lo: CourseDetail["modules"][number]["learningObjects"][number]; module: string };

/** What the course tab needs. */
export interface CourseOf {
  course: string;
  setCourse: (id: string) => void;
  courses: CourseSummary[] | null;
  detail: CourseDetail | null;
  items: Item[];
  row: (ref: { kind: "item"; id: string }, title: string, meta: string) => ReactNode;
}

/** The course tab: picking a course, then its items that can be shown. */
export function courseElement(t: T, { course, setCourse, courses, detail, items, row }: CourseOf) {
  return (
    <>
      <select
        value={course}
        onChange={(e) => setCourse(e.target.value)}
        aria-label={t("live.content.course")}
        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900"
      >
        <option value="">{t("live.content.pickCourse")}</option>
        {courses?.map((c) => (
          <option key={c.id} value={c.id}>
            {c.title}
          </option>
        ))}
      </select>
      <ul className={`mt-2 ${LIST}`}>
        {course && !detail && note(t("common.loading"))}
        {detail && items.length === 0 && note(t("live.content.noItems"))}
        {items.map(({ lo, module }) =>
          row({ kind: "item", id: lo.id }, lo.title, `${module} · ${t(`live.content.types.${itemType(lo.type)}`)}`),
        )}
      </ul>
    </>
  );
}
