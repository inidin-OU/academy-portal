"use client";

import { useCallback, useEffect, useState } from "react";
import {
  certificatePlaceholders,
  type CertificateTemplateView,
  type SaveCertificateTemplateRequest,
} from "@academy/contracts";
import { Button, Card, Field, Input, Select, Textarea } from "@/components/ui";
import { useFeedback } from "@/components/admin";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";

type Fields = Required<Omit<SaveCertificateTemplateRequest, "courseId">>;
const blank: Fields = {
  title: "",
  body: "",
  signerName: "",
  signerRole: "",
  accent: "#4f46e5",
  orientation: "landscape",
};

/**
 * The certificate template (ADR 0055) of the organisation (`courseId` null) or of one course or
 * programme: heading, wording with placeholders, signature, colour and orientation, with a PDF preview.
 */
export function CertificateTemplateEditor({ token, courseId }: { token: string; courseId: string | null }) {
  const { t } = useI18n();
  const { run, view } = useFeedback();
  const [saved, setSaved] = useState<CertificateTemplateView | null>(null);
  const [draft, setDraft] = useState<Fields>(blank);
  const [loaded, setLoaded] = useState(false);

  const load = useCallback(async () => {
    const { templates } = await api.certificateTemplates.list(token);
    const mine = templates.find((x) => (x.course?.id ?? null) === courseId) ?? null;
    setSaved(mine);
    setDraft(
      mine
        ? {
            title: mine.title,
            body: mine.body,
            signerName: mine.signerName,
            signerRole: mine.signerRole,
            accent: mine.accent,
            orientation: mine.orientation,
          }
        : blank,
    );
    setLoaded(true);
  }, [token, courseId]);
  useEffect(() => {
    void run(load);
  }, [run, load]);
  const set = (patch: Partial<Fields>) => setDraft({ ...draft, ...patch });
  if (!loaded) return view;

  return (
    <Card className="space-y-4">
      <div>
        <h2 className="font-medium">{t(courseId ? "admin.certificate.courseTitle" : "admin.certificate.title")}</h2>
        <p className="text-sm text-slate-500">
          {t(courseId ? "admin.certificate.courseIntro" : "admin.certificate.intro")}
        </p>
      </div>
      {view}
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          void run(async () => {
            setSaved((await api.certificateTemplates.save(token, { courseId, ...draft })).template);
            return t("admin.certificate.saved");
          });
        }}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t("admin.certificate.heading")} hint={t("admin.certificate.emptyStandard")}>
            <Input maxLength={120} value={draft.title} onChange={(e) => set({ title: e.target.value })} />
          </Field>
          <Field label={t("admin.certificate.orientation")}>
            <Select
              value={draft.orientation}
              onChange={(e) => set({ orientation: e.target.value as Fields["orientation"] })}
            >
              <option value="landscape">{t("admin.certificate.landscape")}</option>
              <option value="portrait">{t("admin.certificate.portrait")}</option>
            </Select>
          </Field>
        </div>
        <Field
          label={t("admin.certificate.body")}
          hint={t("admin.certificate.bodyHint", {
            placeholders: certificatePlaceholders.map((p) => `{${p}}`).join(" "),
          })}
        >
          <Textarea rows={6} maxLength={4000} value={draft.body} onChange={(e) => set({ body: e.target.value })} />
        </Field>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label={t("admin.certificate.signerName")}>
            <Input maxLength={120} value={draft.signerName} onChange={(e) => set({ signerName: e.target.value })} />
          </Field>
          <Field label={t("admin.certificate.signerRole")}>
            <Input maxLength={120} value={draft.signerRole} onChange={(e) => set({ signerRole: e.target.value })} />
          </Field>
          <Field label={t("admin.certificate.accent")}>
            <Input
              type="color"
              className="h-10 w-20 p-1"
              value={draft.accent}
              onChange={(e) => set({ accent: e.target.value })}
            />
          </Field>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="submit">{t("common.save")}</Button>
          <Button
            type="button"
            variant="secondary"
            onClick={() =>
              void run(async () => {
                const blob = await api.certificateTemplates.preview(token, { courseId, ...draft });
                const url = URL.createObjectURL(blob);
                window.open(url, "_blank", "noopener");
                setTimeout(() => URL.revokeObjectURL(url), 60_000);
              })
            }
          >
            {t("admin.certificate.preview")}
          </Button>
          {saved && (
            <Button
              type="button"
              variant="ghost"
              onClick={() =>
                void run(async () => {
                  await api.certificateTemplates.remove(token, saved.id);
                  await load();
                  return t(courseId ? "admin.certificate.removedCourse" : "admin.certificate.removed");
                })
              }
            >
              {t(courseId ? "admin.certificate.useDefault" : "admin.certificate.useStandard")}
            </Button>
          )}
        </div>
      </form>
    </Card>
  );
}
