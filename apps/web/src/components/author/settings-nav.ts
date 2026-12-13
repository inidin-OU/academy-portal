// The parts of a course's settings in the side list: their order, names and the line under each.
import type { CourseDetail, SlideDesign } from "@academy/contracts";
import { courseDesignMeta } from "@/components/author/course-design-card";
import { audienceOf } from "@/components/course-access";
import type { CourseSettingsState } from "@/components/author/settings-state";
import type { useI18n } from "@/lib/i18n";

/** The course settings' parts, in the order of the side list (#settings/access …). */
export const COURSE_SETTINGS = [
  "access",
  // The design all lessons show (ADR 0590).
  "design",
  "language",
  "material",
  "certificate",
  "translate",
  "tutor",
  "export",
  // Deactivate, archive, delete (ADR 0566).
  "status",
] as const;
export type CourseSetting = (typeof COURSE_SETTINGS)[number];

type I18n = Pick<ReturnType<typeof useI18n>, "t" | "number">;

/** A design's name as the side list shows it (the Academy's translated, an organisation's as it was named). */
type DesignName = (d: SlideDesign) => string;

/**
 * The line under a part read from its own settings (`useCourseSettingsState`), absent while it
 * loads or when the person may not read it; the side list then says what the part holds.
 */
export function stateLines(
  state: CourseSettingsState,
  { t }: Pick<I18n, "t">,
): Partial<Record<"material" | "certificate" | "translate" | "tutor" | "export", string>> {
  const lines: Partial<Record<"material" | "certificate" | "translate" | "tutor" | "export", string>> = {};
  if (state.material !== undefined)
    lines.material = state.material
      ? t("author.editor.settingsState.kit", { title: state.material.title })
      : t("author.editor.settingsState.noKit");
  if (state.certificate !== undefined)
    lines.certificate = t(`author.editor.settingsState.certificate.${state.certificate}`);
  if (state.translations !== undefined) {
    const done = [...new Set(state.translations.filter((x) => x.status === "done").map((x) => x.target.toUpperCase()))];
    const busy = state.translations.some((x) => x.status === "queued" || x.status === "running");
    lines.translate = done.length
      ? t("author.editor.settingsState.translatedInto", { languages: done.join(", ") })
      : busy
        ? t("author.editor.settingsState.translating")
        : t("author.editor.settingsState.notTranslated");
  }
  if (state.tutor !== undefined)
    lines.tutor = !state.tutor.connected
      ? t("author.editor.settingsState.tutorNotConnected")
      : state.tutor.enabled
        ? t("author.editor.settingsState.tutorOn", { language: state.tutor.language.toUpperCase() })
        : t("author.editor.settingsState.tutorOff");
  if (state.exports !== undefined || state.downloads !== undefined) {
    const parts: string[] = [];
    if (state.exports !== undefined)
      parts.push(
        t("author.editor.settingsState.cmi5", {
          count: state.exports.filter((x) => x.revokedAt === null).length,
        }),
      );
    if (state.downloads !== undefined)
      parts.push(
        t(
          (state.downloads.downloads ?? state.downloads.organisation)
            ? "author.editor.settingsState.downloadsOn"
            : "author.editor.settingsState.downloadsOff",
        ),
      );
    lines.export = parts.join(" · ");
  }
  return lines;
}

/** Where the course stands on its way out (ADR 0566): archived, paused, or as published or drafted. */
export const lifecycleState = (course: Pick<CourseDetail, "status" | "deactivatedAt">) =>
  course.status === "archived" ? "archived" : course.deactivatedAt ? "deactivated" : course.status;

/**
 * The side list of the course settings: each part's name and one line under it, its state (who can
 * take it and the price, the language taught, the kit, the certificate, the translations, the live
 * tutor, the exports); while a part's state is not known, what the part holds.
 */
export function courseSettingsItems(
  course: CourseDetail,
  { t, number }: I18n,
  state: CourseSettingsState = {},
  designName: DesignName = (d) => d.name,
) {
  const price =
    course.priceCents === null
      ? t("author.access.free")
      : number(course.priceCents / 100, { style: "currency", currency: course.currency.toUpperCase() });
  const known = stateLines(state, { t });
  const meta: Record<CourseSetting, string> = {
    access: `${t(`author.access.audience.${audienceOf(course)}`)} · ${price}`,
    design: courseDesignMeta(course.design, t, course.design ? designName(course.design.design) : ""),
    language: course.language
      ? t("author.editor.settingsMeta.languageIs", {
          target: course.language.target.toUpperCase(),
          level: course.language.level === "pre_a1" ? t("trainer.levels.preA1") : course.language.level,
        })
      : t("author.editor.settingsMeta.noLanguage"),
    material: known.material ?? t("author.editor.settingsMeta.material"),
    certificate: known.certificate ?? t("author.editor.settingsMeta.certificate"),
    translate: known.translate ?? t("author.editor.settingsMeta.translate"),
    tutor: known.tutor ?? t("author.editor.settingsMeta.tutor"),
    export: known.export ?? t("author.editor.settingsMeta.export"),
    status: t(`courseLifecycle.meta.${lifecycleState(course)}`),
  };
  return COURSE_SETTINGS.map((id) => ({
    id,
    label:
      id === "status"
        ? t("courseLifecycle.part")
        : id === "design"
          ? t("courseDesign.part")
          : t(`author.editor.settings.${id}`),
    meta: meta[id],
  }));
}
