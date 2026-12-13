"use client";
/**
 * The organisation's design for courses (ADR 0590), for its administrators beside the designs: the design courses
 * show when they choose none, and whether every course must show it (then a course's own choice is not used).
 */
import { useEffect, useState } from "react";
import type { OrganisationCourseDesign, SlideDesign } from "@academy/contracts";
import { useDesignName } from "@/components/presentations/design-preview";
import { Button, ErrorText, Field, Select } from "@/components/ui";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";

/** The organisation's default design for courses and its lock, saved together. */
export function CourseDesignDefault({ designs }: { designs: SlideDesign[] }) {
  const { session } = useAuth();
  const { t } = useI18n();
  const errorText = useErrorText();
  const name = useDesignName();
  const [saved, setSaved] = useState<OrganisationCourseDesign | null>(null);
  const [draft, setDraft] = useState<OrganisationCourseDesign>({ design: null, locked: false });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const token = session?.token ?? null;

  useEffect(() => {
    if (!token) return;
    api.organisationCourseDesign(token).then(
      (s) => (setSaved(s), setDraft(s)),
      (e) => setError(errorText(e)),
    );
  }, [token, errorText]);

  async function save() {
    if (!token) return;
    setBusy(true);
    setError(null);
    setDone(false);
    try {
      const s = await api.setOrganisationCourseDesign(token, draft);
      setSaved(s);
      setDraft(s);
      setDone(true);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  if (!saved) return <ErrorText error={error} />;
  const changed = draft.design !== saved.design || draft.locked !== saved.locked;
  return (
    <section className="space-y-3 rounded-xl border border-slate-200 p-3" aria-labelledby="course-design-default">
      <div>
        <h3 id="course-design-default" className="text-sm font-semibold">
          {t("courseDesign.organisation.title")}
        </h3>
        <p className="mt-1 text-xs text-slate-500">{t("courseDesign.organisation.intro")}</p>
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-56 flex-1">
          <Field label={t("courseDesign.organisation.design")}>
            <Select
              value={draft.design ?? ""}
              onChange={(e) => setDraft((d) => ({ ...d, design: e.target.value || null }))}
            >
              <option value="">{t("courseDesign.organisation.academyDefault")}</option>
              {designs.map((d) => (
                <option key={d.id} value={d.id}>
                  {name(d)}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <label className="flex items-center gap-2 pb-2 text-sm">
          <input
            type="checkbox"
            className="accent-brand-600"
            checked={draft.locked}
            disabled={!draft.design}
            onChange={(e) => setDraft((d) => ({ ...d, locked: e.target.checked }))}
          />
          {t("courseDesign.organisation.lock")}
        </label>
        <Button className="px-3 py-1.5 text-sm" disabled={busy || !changed} onClick={() => void save()}>
          {t("courseDesign.organisation.save")}
        </Button>
      </div>
      <p className="text-xs text-slate-500">{t("courseDesign.organisation.lockHint")}</p>
      {done && !changed && (
        <p role="status" className="text-xs text-teal-700">
          {t("courseDesign.organisation.saved")}
        </p>
      )}
      <ErrorText error={error} />
    </section>
  );
}
