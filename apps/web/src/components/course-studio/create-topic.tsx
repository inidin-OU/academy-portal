"use client";

import { useState } from "react";
import { labLanguages } from "@academy/contracts";
import { FormDialog, useDialog } from "@/components/form-dialog";
import { Button, Field, Input, Select, Textarea } from "@/components/ui";
import { api } from "@/lib/api";
import { CONTENT_LANGUAGES, languageLabel, useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";

const EMPTY = {
  key: "",
  title: "",
  language: "de",
  labLanguage: "",
  runtimeVersion: "",
  description: "",
  targetLanguage: "",
  cefr: "",
  workPath: "org_internal",
};

/**
 * "New topic kit" in the course studio, in a window above the topics: an
 * organisation's topic, internal or public by the platform's method (ADR 0245). Once made, the
 * topic opens.
 */
export function CreateTopicDialog({
  token,
  onClose,
  onCreated,
}: {
  token: string;
  onClose: () => void;
  onCreated: (id: string) => void;
}) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const [form, setForm] = useState(EMPTY);
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  async function submit() {
    setError(null);
    try {
      const { topic } = await api.topicKits.create(token, {
        key: form.key.trim(),
        title: form.title.trim(),
        description: form.description.trim(),
        language: form.language,
        labLanguage: form.labLanguage || null,
        runtimeVersion: form.runtimeVersion.trim() || null,
        // A language topic (ADR 0204): the language taught and its level.
        targetLanguage: form.targetLanguage.trim() || null,
        cefr: form.targetLanguage.trim() ? ((form.cefr || "A1") as "A1") : null,
        // An organisation's topic: internal, or public by the platform's method (ADR 0245).
        workPath: form.workPath as "org_internal" | "org_public",
      });
      onCreated(topic.id);
    } catch (err) {
      setError(errorText(err));
      return false;
    }
  }

  return (
    <FormDialog
      open
      onClose={onClose}
      size="lg"
      testId="kit-create-topic"
      title={t("kits.newTopic")}
      submitLabel={t("kits.create")}
      onSubmit={submit}
      error={error}
      dirty={form.title.trim() !== "" || form.key.trim() !== "" || form.description.trim() !== ""}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t("kits.fields.title")}>
          <Input value={form.title} onChange={set("title")} required minLength={2} maxLength={120} />
        </Field>
        <Field label={t("kits.fields.key")} hint={t("kits.fields.keyHint")}>
          <Input value={form.key} onChange={set("key")} required pattern="[a-z0-9][a-z0-9-]{0,59}" />
        </Field>
        <Field
          label={t("kits.org.workPath")}
          hint={t(`kits.org.workPathHint.${form.workPath as "org_internal" | "org_public"}`)}
        >
          <Select value={form.workPath} onChange={set("workPath")}>
            <option value="org_internal">{t("kits.org.paths.org_internal")}</option>
            <option value="org_public">{t("kits.org.paths.org_public")}</option>
          </Select>
        </Field>
        <Field label={t("kits.fields.language")}>
          <Select value={form.language} onChange={set("language")}>
            {CONTENT_LANGUAGES.map((l) => (
              <option key={l} value={l}>
                {languageLabel(l)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t("kits.fields.labLanguage")} hint={t("kits.fields.labLanguageHint")}>
          <Select value={form.labLanguage} onChange={set("labLanguage")}>
            <option value="">{t("kits.fields.noLab")}</option>
            {labLanguages.map((l) => (
              <option key={l} value={l}>
                {l}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t("kits.fields.runtime")} hint={t("kits.fields.runtimeHint")}>
          <Input value={form.runtimeVersion} onChange={set("runtimeVersion")} pattern="\d{1,3}(\.\d{1,3}){0,2}" />
        </Field>
        <Field label={t("kits.fields.targetLanguage")} hint={t("kits.fields.targetLanguageHint")}>
          <Input
            value={form.targetLanguage}
            onChange={set("targetLanguage")}
            pattern="[a-z]{2}(-[A-Z]{2})?"
            placeholder="es"
          />
        </Field>
        {form.targetLanguage.trim() && (
          <Field label={t("kits.fields.cefr")}>
            <Select value={form.cefr || "A1"} onChange={set("cefr")}>
              {["A1", "A2", "B1", "B2", "C1", "C2"].map((l) => (
                <option key={l} value={l}>
                  {l}
                </option>
              ))}
            </Select>
          </Field>
        )}
      </div>
      <Field label={t("kits.fields.description")}>
        <Textarea value={form.description} onChange={set("description")} rows={2} maxLength={2000} />
      </Field>
    </FormDialog>
  );
}

/** The course studio's "New topic kit" button and its window. */
export function NewTopicButton({ token, onCreated }: { token: string; onCreated: (id: string) => void }) {
  const { t } = useI18n();
  const dialog = useDialog();
  return (
    <>
      <Button type="button" onClick={() => dialog.show()} data-testid="kit-new-topic">
        {t("kits.newTopic")}
      </Button>
      {dialog.open && <CreateTopicDialog token={token} onClose={dialog.hide} onCreated={onCreated} />}
    </>
  );
}
