"use client";

/** The window that opens a round: which form version, for which course or session, and the least number of answers. */

import type { ReactNode } from "react";
import type { EvaluationOptions } from "@academy/contracts";
import { useI18n } from "@/lib/i18n";
import { Button, Field, Input, Select } from "@/components/ui";
import { FormDialog } from "@/components/form-dialog";
import type { TargetKind } from "./common";

/** The round window. The page keeps the choices and opens the round; a new target kind clears the target. */
export function RoundDialog({
  open,
  options,
  versionId,
  targetKind,
  targetId,
  minimum,
  busy,
  view,
  setVersionId,
  setTargetKind,
  setTargetId,
  setMinimum,
  onClose,
  onOpen,
}: {
  open: boolean;
  options: EvaluationOptions;
  versionId: string;
  targetKind: TargetKind;
  targetId: string;
  minimum: number;
  busy: boolean;
  view: ReactNode;
  setVersionId: (id: string) => void;
  setTargetKind: (kind: TargetKind) => void;
  setTargetId: (id: string) => void;
  setMinimum: (minimum: number) => void;
  onClose: () => void;
  onOpen: () => void;
}) {
  const { t } = useI18n();
  return (
    <FormDialog
      open={open}
      onClose={onClose}
      size="lg"
      title={t("evaluations.openRound")}
      intro={t("evaluations.roundHint")}
    >
      {view}
      <form
        onSubmit={(event) => {
          event.preventDefault();
          onOpen();
        }}
      >
        <fieldset disabled={busy} className="grid gap-4 sm:grid-cols-2">
          <Field label={t("evaluations.formTitle")}>
            <Select required value={versionId} onChange={(e) => setVersionId(e.target.value)}>
              <option value="">{t("evaluations.choose")}</option>
              {options.forms.map((f) => (
                <option key={f.versionId} value={f.versionId}>
                  {f.title} · {t("evaluations.version", { version: f.version })}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t("evaluations.target")}>
            <Select
              value={targetKind}
              onChange={(e) => {
                setTargetKind(e.target.value as TargetKind);
                setTargetId("");
              }}
            >
              <option value="course">{t("evaluations.course")}</option>
              <option value="session">{t("evaluations.session")}</option>
            </Select>
          </Field>
          <Field label={t(`evaluations.${targetKind}`)}>
            <Select required value={targetId} onChange={(e) => setTargetId(e.target.value)}>
              <option value="">{t("evaluations.choose")}</option>
              {(targetKind === "course" ? options.courses : options.sessions).map((o) => (
                <option key={o.id} value={o.id}>
                  {o.title}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t("evaluations.minimum")}>
            <Input
              type="number"
              min={5}
              max={100}
              required
              value={minimum}
              onChange={(e) => setMinimum(Number(e.target.value))}
            />
          </Field>
          <Button type="submit">{t("evaluations.openRound")}</Button>
        </fieldset>
      </form>
    </FormDialog>
  );
}
