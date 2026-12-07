"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { labPlainProjectLanguages, type EnvTemplateSummary, type LabProjectLanguage } from "@academy/contracts";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { Button, Field, Input, Select } from "@/components/ui";
import { FormDialog, useDialog } from "@/components/form-dialog";
import { projectLanguageName } from "./names";

/** "New project": its title and a lab environment or a language, in a window; it opens once made. */
export function NewProjectButton({ token }: { token: string }) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const router = useRouter();
  const dialog = useDialog();
  const [title, setTitle] = useState("");
  const [language, setLanguage] = useState<LabProjectLanguage>("web");
  // A project in a lab environment runs in a session (ADR 0184); none: an exercise as before.
  const [environments, setEnvironments] = useState<EnvTemplateSummary[]>([]);
  const [environmentId, setEnvironmentId] = useState("");
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api.labEnvironments(token).then(
      (r) => setEnvironments(r.environments),
      () => setEnvironments([]),
    );
  }, [token]);

  async function create() {
    setError(null);
    try {
      const { project } = await api
        .labProjects(token)
        .create({ title: title.trim(), language, ...(environmentId ? { environmentId } : {}) });
      router.push(`/lab/${project.id}`);
    } catch (err) {
      setError(errorText(err));
      return false;
    }
  }

  return (
    <>
      <Button onClick={() => dialog.show()}>{t("lab.create")}</Button>
      {/* A new project is set up in a window. */}
      <FormDialog
        {...dialog.props}
        title={t("lab.create")}
        onSubmit={create}
        submitLabel={t("lab.create")}
        submitDisabled={!title.trim()}
        error={error}
        dirty={!!title.trim()}
      >
        <Field label={t("lab.projectTitle")}>
          <Input
            required
            maxLength={200}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={t("lab.projectTitlePlaceholder")}
          />
        </Field>
        {environments.length > 0 && (
          <Field label={t("lab.session.environmentChoice")}>
            <Select value={environmentId} onChange={(e) => setEnvironmentId(e.target.value)}>
              <option value="">{t("lab.session.noEnvironment")}</option>
              {environments.map((env) => (
                <option key={env.id} value={env.id}>
                  {env.title}
                </option>
              ))}
            </Select>
          </Field>
        )}
        {!environmentId && (
          <Field label={t("lab.language")}>
            <Select value={language} onChange={(e) => setLanguage(e.target.value as LabProjectLanguage)}>
              {labPlainProjectLanguages.map((l) => (
                <option key={l} value={l}>
                  {projectLanguageName(l, t)}
                </option>
              ))}
            </Select>
          </Field>
        )}
      </FormDialog>
    </>
  );
}
