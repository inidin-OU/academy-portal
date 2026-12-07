"use client";

/** A video from a provider's template and its variables. */

import { templateVariables } from "../template-variables";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { type AiTemplate, type AiTemplateDetail, type AvatarJobView, type VideoProvider } from "@academy/contracts";
import { PROVIDER_NAMES } from "@/components/integration-settings";
import { Button, ErrorText, Field, Input, Select, Textarea } from "@/components/ui";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { ProxiedImage } from "@/components/signed-in-media";
import { SMALL, confirmCost } from "./common";

export function TemplateForm({
  provider,
  onCreated,
}: {
  provider: VideoProvider;
  onCreated: (job: AvatarJobView) => void;
}) {
  const { session } = useAuth();
  const { t, locale } = useI18n();
  const errorText = useErrorText();
  const [templates, setTemplates] = useState<AiTemplate[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [detail, setDetail] = useState<AiTemplateDetail | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [title, setTitle] = useState("");
  const [test, setTest] = useState(provider === "synthesia");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    (page?: string) => {
      if (!session) return;
      api.aiTemplates(session.token, provider, { token: page }).then(
        (r) => {
          setTemplates((all) => (page && all ? [...all, ...r.items] : r.items));
          setNext(r.next);
        },
        (err) => setError(errorText(err)),
      );
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- load uses only session.token, which is listed; a new session object with the same token needs no new fetch
    [session?.token, provider, errorText],
  );
  useEffect(() => load(), [load]);

  async function choose(id: string) {
    if (!session) return;
    setDetail(null);
    setValues({});
    if (!id) return;
    try {
      const r = await api.aiTemplate(session.token, provider, id);
      setDetail(r.template);
      setTitle((x) => x || r.template.name);
    } catch (err) {
      setError(errorText(err));
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!session || !detail || !(await confirmCost(t, provider, null, provider === "synthesia" && test))) return;
    setBusy(true);
    setError(null);
    try {
      const { job } = await api.createAiVideoJob(session.token, {
        kind: "template",
        provider,
        title: title.trim(),
        language: locale,
        templateId: detail.id,
        variables: templateVariables(provider, detail, values),
        test: provider === "synthesia" && test,
      });
      onCreated(job);
      setDetail(null);
      setValues({});
      setTitle("");
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  if (!templates) return <p className="text-sm text-slate-500">{error ?? t("common.loading")}</p>;
  if (templates.length === 0)
    return (
      <p className="text-sm text-slate-500">{t("studio.ai.noTemplates", { provider: PROVIDER_NAMES[provider] })}</p>
    );
  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-56 flex-1">
          <Field label={t("studio.ai.template")}>
            <Select value={detail?.id ?? ""} onChange={(e) => void choose(e.target.value)}>
              <option value="">{t("studio.ai.choose")}</option>
              {templates.map((tpl) => (
                <option key={tpl.id} value={tpl.id}>
                  {tpl.name}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        {next && (
          <Button type="button" variant="ghost" className={SMALL} onClick={() => load(next)}>
            {t("studio.ai.more")}
          </Button>
        )}
      </div>
      {detail && (
        <>
          {detail.imageUrl && <ProxiedImage src={detail.imageUrl} className="max-h-48 rounded-lg" />}
          <Field label={t("studio.ai.videoTitle")}>
            <Input required maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} />
          </Field>
          {detail.variables.length === 0 && <p className="text-sm text-slate-500">{t("studio.ai.noVariables")}</p>}
          <div className="grid gap-3 sm:grid-cols-2">
            {detail.variables.map((v) => (
              <Field key={v.name} label={`${v.name} (${v.type})`}>
                {v.type === "text" ? (
                  <Textarea
                    rows={2}
                    value={values[v.name] ?? v.defaultValue ?? ""}
                    onChange={(e) => setValues((x) => ({ ...x, [v.name]: e.target.value }))}
                  />
                ) : (
                  <Input
                    value={values[v.name] ?? v.defaultValue ?? ""}
                    spellCheck={false}
                    onChange={(e) => setValues((x) => ({ ...x, [v.name]: e.target.value }))}
                  />
                )}
              </Field>
            ))}
          </div>
          {provider === "synthesia" && (
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={test} onChange={(e) => setTest(e.target.checked)} />
              {t("studio.ai.testVideo")}
            </label>
          )}
          <Button type="submit" disabled={busy || !title.trim()}>
            {busy ? t("studio.ai.starting") : t("studio.ai.make")}
          </Button>
        </>
      )}
      <ErrorText error={error} />
    </form>
  );
}
