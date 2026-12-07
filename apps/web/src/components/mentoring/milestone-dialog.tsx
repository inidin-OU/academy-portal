"use client";

import { useState } from "react";
import type { MentoringMilestone } from "@academy/contracts";
import { FormDialog } from "@/components/form-dialog";
import { Field, Input, Textarea } from "@/components/ui";
import { useI18n } from "@/lib/i18n";

/** New milestone or edit milestone, in a window; it closes once saved and keeps an error inside. */
export function MilestoneDialog({
  initial,
  error,
  onSave,
  onClose,
}: {
  initial?: MentoringMilestone;
  error: string | null;
  /** True when saved. */
  onSave: (v: { title: string; description: string; dueOn: string | null }) => Promise<boolean>;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const [title, setTitle] = useState(initial?.title ?? "");
  const [description, setDescription] = useState(initial?.description ?? "");
  const [due, setDue] = useState(initial?.dueOn ?? "");
  const dirty =
    title !== (initial?.title ?? "") || description !== (initial?.description ?? "") || due !== (initial?.dueOn ?? "");
  return (
    <FormDialog
      open
      onClose={onClose}
      title={initial ? t("mentoring.milestones.edit") : t("mentoring.milestones.new")}
      error={error}
      dirty={dirty}
      submitLabel={initial ? t("common.save") : t("mentoring.milestones.add")}
      submitDisabled={!title.trim()}
      onSubmit={() => onSave({ title: title.trim(), description: description.trim(), dueOn: due || null })}
    >
      <div className="flex flex-wrap gap-2">
        <div className="min-w-48 flex-1">
          <Field label={t("mentoring.milestones.titleLabel")}>
            <Input
              value={title}
              required
              maxLength={200}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={t("mentoring.milestones.titlePlaceholder")}
            />
          </Field>
        </div>
        <Field label={t("mentoring.tasks.dueLabel")}>
          <Input type="date" value={due} onChange={(e) => setDue(e.target.value)} className="w-40" />
        </Field>
      </div>
      <Field label={t("mentoring.milestones.descriptionLabel")}>
        <Textarea rows={2} maxLength={2000} value={description} onChange={(e) => setDescription(e.target.value)} />
      </Field>
    </FormDialog>
  );
}
