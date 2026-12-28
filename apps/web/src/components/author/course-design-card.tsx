"use client";
/**
 * The course's design in its settings (ADR 0590): the design all its lessons show, chosen from the Academy's designs
 * and the organisation's own, each drawn as a lesson page; following the organisation's default; taking the newest
 * state of a design that changed since; and the note when the organisation set one design for all its courses.
 */
import { useEffect, useState } from "react";
import type { CourseDesignView, SlideDesign } from "@academy/contracts";
import { DesignPagePreview } from "@/components/course-look";
import { CourseDecks } from "./course-decks";
import { useDesignName } from "@/components/presentations/design-preview";
import { Badge, Button, Card, ErrorText } from "@/components/ui";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useI18n, type I18n, type MessageKey } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";

/** The line under the settings' design part: the design's name and where it comes from. */
export function courseDesignMeta(view: CourseDesignView | undefined, t: I18n["t"], name: string) {
  if (!view) return t("courseDesign.meta.none");
  return t(`courseDesign.meta.${view.locked ? "locked" : view.from}` as MessageKey, { name });
}

/** One design to choose, drawn as a lesson page, marked when it is the one shown. */
function Choice({
  design,
  label,
  chosen,
  disabled,
  onChoose,
}: {
  design: SlideDesign;
  label: string;
  chosen: boolean;
  disabled: boolean;
  onChoose: () => void;
}) {
  const { t } = useI18n();
  return (
    <li>
      <button
        type="button"
        aria-pressed={chosen}
        disabled={disabled}
        onClick={onChoose}
        className={`w-full space-y-2 rounded-xl border p-2 text-left disabled:cursor-not-allowed disabled:opacity-60 ${chosen ? "border-teal-500 bg-teal-50/60" : "border-slate-200 hover:border-slate-300"}`}
      >
        <DesignPagePreview design={design} title={label} />
        <span className="flex items-center gap-1.5 px-1 text-sm font-medium">
          <span className="mr-auto">{label}</span>
          {chosen && <Badge tone="brand">{t("courseDesign.card.shown")}</Badge>}
        </span>
      </button>
    </li>
  );
}

/** The course's design: what it shows now and the designs to choose from. */
export function CourseDesignCard({
  courseId,
  view,
  onChanged,
}: {
  courseId: string;
  view: CourseDesignView | undefined;
  onChanged: (v: CourseDesignView) => void;
}) {
  const { session } = useAuth();
  const { t } = useI18n();
  const errorText = useErrorText();
  const name = useDesignName();
  const [designs, setDesigns] = useState<SlideDesign[] | null>(null);
  const [orgDefault, setOrgDefault] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const token = session?.token ?? null;

  useEffect(() => {
    if (!token) return;
    void Promise.all([api.slideDesigns(token), api.organisationCourseDesign(token)]).then(
      ([c, o]) => (setDesigns(c.designs), setOrgDefault(o.design)),
      (e) => setError(errorText(e)),
    );
  }, [token, errorText]);

  async function choose(design: string | null) {
    if (!token) return;
    setBusy(true);
    setError(null);
    try {
      onChanged((await api.setCourseDesign(token, courseId, design)).design);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  const following = !view || view.choice === null;
  const orgDesign = designs?.find((d) => d.id === orgDefault) ?? designs?.[0];
  return (
    <Card className="space-y-4">
      <div>
        <h2 className="font-semibold">{t("courseDesign.card.title")}</h2>
        <p className="mt-1 text-sm text-slate-500">{t("courseDesign.card.intro")}</p>
      </div>
      {view?.locked && (
        <p role="status" className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">
          {t("courseDesign.card.locked", { name: name(view.design) })}
        </p>
      )}
      {view?.stale && !view.locked && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg bg-slate-100 px-3 py-2 text-sm">
          <span className="mr-auto">{t("courseDesign.card.stale")}</span>
          <Button
            variant="secondary"
            className="px-2 py-1 text-xs"
            disabled={busy}
            onClick={() => void choose(view.choice)}
          >
            {t("courseDesign.card.takeNewest")}
          </Button>
        </div>
      )}
      {designs && orgDesign && (
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          <Choice
            design={orgDesign}
            label={t("courseDesign.card.followOrganisation", { name: name(orgDesign) })}
            chosen={following && !view?.locked}
            disabled={busy || !!view?.locked}
            onChoose={() => void choose(null)}
          />
          {designs.map((d) => (
            <Choice
              key={d.id}
              design={view?.choice === d.id ? view.design : d}
              label={name(d)}
              chosen={!view?.locked && view?.choice === d.id}
              disabled={busy || !!view?.locked}
              onChoose={() => void choose(d.id)}
            />
          ))}
        </ul>
      )}
      <p className="text-xs text-slate-500">{t("courseDesign.card.where")}</p>
      <CourseDecks courseId={courseId} designKey={view ? `${view.design.id}:${view.choice}:${view.stale}` : ""} />
      <ErrorText error={error} />
    </Card>
  );
}
