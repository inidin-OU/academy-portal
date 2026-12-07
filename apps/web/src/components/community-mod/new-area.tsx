"use client";

import { useState } from "react";
import { FormDialog, useDialog } from "@/components/form-dialog";
import { Button, Field, Input, Textarea } from "@/components/ui";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";

type Kind = "organisation";
const START = { title: "", description: "", moderatorsPost: false, questions: false };

/** "New area": title, description and the two switches, in a window (no forms in the page). */
export function NewAreaButton({
  token,
  kinds,
  disabled,
  onCreated,
}: {
  token: string;
  kinds: Kind[];
  disabled: boolean;
  onCreated: () => void;
}) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const dialog = useDialog();
  const [kind, setKind] = useState<Kind>(kinds[0] ?? "organisation");
  const [form, setForm] = useState(START);
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      <Button
        variant="secondary"
        disabled={disabled}
        onClick={() => {
          setError(null);
          dialog.show();
        }}
      >
        {t("community.newArea")}
      </Button>
      <FormDialog
        {...dialog.props}
        testId="community-new-area"
        title={t("community.newArea")}
        submitLabel={t("community.createArea")}
        submitDisabled={!form.title.trim()}
        error={error}
        dirty={Boolean(form.title.trim() || form.description.trim())}
        onSubmit={async () => {
          setError(null);
          try {
            await api.community.createArea(token, {
              ...form,
              kind: kinds.includes(kind) ? kind : (kinds[0] ?? "organisation"),
            });
            setForm(START);
            onCreated();
          } catch (e) {
            setError(errorText(e));
            return false;
          }
        }}
      >
        {kinds.length > 1 && (
          <div className="flex gap-3 text-sm">
            {kinds.map((k) => (
              <label key={k} className="flex items-center gap-1">
                <input type="radio" checked={kind === k} onChange={() => setKind(k)} />
                {t(`community.groups.${k}`)}
              </label>
            ))}
          </div>
        )}
        <Field label={t("community.areaTitle")}>
          <Input
            required
            maxLength={120}
            value={form.title}
            onChange={(e) => setForm({ ...form, title: e.target.value })}
          />
        </Field>
        <Field label={t("community.areaDescription")}>
          <Textarea
            maxLength={2000}
            value={form.description}
            onChange={(e) => setForm({ ...form, description: e.target.value })}
          />
        </Field>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={form.moderatorsPost}
            onChange={(e) => setForm({ ...form, moderatorsPost: e.target.checked })}
          />
          {t("community.areaModeratorsPost")}
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={form.questions}
            onChange={(e) => setForm({ ...form, questions: e.target.checked })}
          />
          {t("community.areaQuestions")}
        </label>
      </FormDialog>
    </>
  );
}
