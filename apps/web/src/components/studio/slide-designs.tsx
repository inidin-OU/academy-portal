"use client";
// The slide designs fold in Presentations: the Academy's and the organisation's designs, defaults and the course default.

import { useRef, useState } from "react";
import { isAcademyDesign, SlideDesign, type SlideDesignChoices } from "@academy/contracts";
import { askConfirm } from "@/components/dialogs";
import { DesignPreview, useDesignName } from "@/components/presentations/design-preview";
import { Badge, Button, ErrorText } from "@/components/ui";
import { Fold } from "@/components/fold";
import { FormDialog } from "@/components/form-dialog";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { pptxToDesign } from "@/lib/pptx-design";
import { useErrorText } from "@/lib/use-error-text";
import { DesignBuilder } from "./design-builder";
import { CourseDesignDefault } from "./course-design-default";
import { DesignPagePreview } from "@/components/course-look";

const SMALL = "px-2 py-1 text-xs";

/**
 * The slide designs to choose from: each with a sample title slide, which one is the person's and
 * which the organisation's default; the person picks theirs, administrators the organisation's.
 * Administrators also make the organisation's own designs: from one of the Academy's, from a
 * PowerPoint's slide master, or by changing one they made.
 */
export function SlideDesigns({
  choices,
  onChange,
}: {
  choices: SlideDesignChoices;
  onChange: (c: SlideDesignChoices) => void;
}) {
  const { session } = useAuth();
  const { t } = useI18n();
  const errorText = useErrorText();
  const name = useDesignName();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** The design being built: where it starts, and the id of the one changed (none: a new one). */
  const [building, setBuilding] = useState<{ start: SlideDesign; id?: string } | null>(null);
  const pptxInput = useRef<HTMLInputElement>(null);

  async function set(call: () => Promise<SlideDesignChoices>) {
    setBusy("saving");
    setError(null);
    try {
      onChange(await call());
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(null);
    }
  }
  if (!session) return null;
  const token = session.token;

  async function fromPowerPoint(file: File | undefined) {
    if (!file) return;
    setError(null);
    if (!/\.pptx$/i.test(file.name)) return setError(t("studio.presentations.designs.notPptx"));
    setBusy(t("studio.presentations.designs.converting"));
    try {
      const { design, logo } = await pptxToDesign(file, file.name.replace(/\.pptx$/i, ""));
      const stored = logo ? (await api.uploadSlideDesignLogo(token, logo)).logo : null;
      setBuilding({ start: SlideDesign.parse({ ...design, logo: stored }) });
    } catch (e) {
      setError(
        e instanceof Error && e.message.includes("not a .pptx")
          ? t("studio.presentations.designs.notPptx")
          : errorText(e),
      );
    } finally {
      setBusy(null);
    }
  }

  async function remove(d: SlideDesign) {
    if (!(await askConfirm(t("studio.presentations.designs.deleteConfirm", { name: d.name })))) return;
    await set(() => api.deleteSlideDesign(token, d.id));
  }

  return (
    // Folded below the presentations (no stacked page); a design is built in a window.
    <Fold
      title={t("studio.presentations.designs.title")}
      meta={t("studio.presentations.designs.hint")}
      count={choices.designs.length}
      id="designs"
    >
      <div className="space-y-3">
        <div className="flex flex-wrap items-start justify-end gap-2">
          {choices.canManage && !building && (
            <>
              <Button
                variant="secondary"
                className={SMALL}
                disabled={busy !== null}
                onClick={() => setBuilding({ start: { ...choices.designs[0]!, name: "" } })}
              >
                {t("studio.presentations.designs.newDesign")}
              </Button>
              <Button
                variant="secondary"
                className={SMALL}
                disabled={busy !== null}
                title={t("studio.presentations.designs.fromPowerPointHint")}
                onClick={() => pptxInput.current?.click()}
              >
                {busy && busy !== "saving" ? busy : t("studio.presentations.designs.fromPowerPoint")}
              </Button>
              <input
                ref={pptxInput}
                type="file"
                accept=".pptx,application/vnd.openxmlformats-officedocument.presentationml.presentation"
                className="hidden"
                onChange={(e) => {
                  void fromPowerPoint(e.target.files?.[0]);
                  e.target.value = "";
                }}
              />
            </>
          )}
        </div>
        {choices.canManage && <CourseDesignDefault designs={choices.designs} />}
        <FormDialog
          open={!!building}
          onClose={() => setBuilding(null)}
          size="xl"
          title={t("studio.presentations.designs.newDesign")}
        >
          {building && (
            <DesignBuilder
              key={building.id ?? "new"}
              start={building.start}
              id={building.id}
              onSaved={(c) => (onChange(c), setBuilding(null))}
              onCancel={() => setBuilding(null)}
            />
          )}
        </FormDialog>
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {choices.designs.map((d) => {
            const own = !isAcademyDesign(d.id);
            return (
              <li
                key={d.id}
                className={`space-y-2 rounded-xl border p-2 ${choices.current === d.id ? "border-teal-500 bg-teal-50/60 dark:bg-teal-950/20" : "border-slate-200 dark:border-slate-700"}`}
              >
                <DesignPreview design={d} title={name(d)} />
                {/* The lesson pages a course in this design shows (ADR 0590). */}
                <DesignPagePreview design={d} title={name(d)} />
                <div className="flex flex-wrap items-center gap-1.5 px-1">
                  <span className="mr-auto text-sm font-medium">{name(d)}</span>
                  {own && <Badge>{t("studio.presentations.designs.ownBadge")}</Badge>}
                  {choices.current === d.id && <Badge tone="brand">{t("studio.presentations.designs.current")}</Badge>}
                  {choices.mine === d.id && <Badge>{t("studio.presentations.designs.mine")}</Badge>}
                  {choices.organisation === d.id && <Badge>{t("studio.presentations.designs.organisation")}</Badge>}
                </div>
                <div className="flex flex-wrap gap-1 px-1 pb-1">
                  {choices.mine !== d.id && (
                    <Button
                      variant="ghost"
                      className={SMALL}
                      disabled={busy !== null}
                      onClick={() => void set(() => api.setMySlideDesign(token, d.id))}
                    >
                      {t("studio.presentations.designs.makeMine")}
                    </Button>
                  )}
                  {choices.canManage && choices.organisation !== d.id && (
                    <Button
                      variant="ghost"
                      className={SMALL}
                      disabled={busy !== null}
                      onClick={() => void set(() => api.setOrganisationSlideDesign(token, d.id))}
                    >
                      {t("studio.presentations.designs.makeOrganisation")}
                    </Button>
                  )}
                  {choices.canManage &&
                    (own ? (
                      <>
                        <Button
                          variant="ghost"
                          className={SMALL}
                          disabled={busy !== null}
                          onClick={() => setBuilding({ start: d, id: d.id })}
                        >
                          {t("studio.presentations.designs.edit")}
                        </Button>
                        <Button
                          variant="ghost"
                          className={`${SMALL} text-red-600`}
                          disabled={busy !== null}
                          onClick={() => void remove(d)}
                        >
                          {t("studio.presentations.designs.delete")}
                        </Button>
                      </>
                    ) : (
                      <Button
                        variant="ghost"
                        className={SMALL}
                        disabled={busy !== null}
                        onClick={() => setBuilding({ start: { ...d, name: "" } })}
                      >
                        {t("studio.presentations.designs.customise")}
                      </Button>
                    ))}
                </div>
              </li>
            );
          })}
        </ul>
        {choices.mine && (
          <Button
            variant="ghost"
            className={SMALL}
            disabled={busy !== null}
            onClick={() => void set(() => api.setMySlideDesign(token, null))}
          >
            {t("studio.presentations.designs.followOrganisation")}
          </Button>
        )}
        <ErrorText error={error} />
      </div>
    </Fold>
  );
}
