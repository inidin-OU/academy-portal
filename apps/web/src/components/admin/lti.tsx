"use client";

/** Learning platforms (LTI 1.3). */
import { askConfirm } from "@/components/dialogs";
import { FormDialog } from "@/components/form-dialog";
import { MoreHelp } from "@/components/more-help";
import { Button, Card, Field, Input } from "@/components/ui";
import { api } from "@/lib/api";
import { ApiRequestError } from "@/lib/api-base";
import { useI18n } from "@/lib/i18n";
import type { LtiPlatform, LtiToolConfig } from "@academy/contracts";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { PanelHeader, useFeedback } from "./common";

// ── Learning platforms (LTI 1.3) ──────────────────────────────────────────

const emptyPlatform = {
  name: "",
  issuer: "",
  clientId: "",
  deploymentIds: "",
  authLoginUrl: "",
  authTokenUrl: "",
  jwksUrl: "",
};

export function CopyValue({ value }: { value: string }) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);
  return (
    <span className="flex min-w-0 items-center gap-2">
      <code className="min-w-0 flex-1 break-all rounded bg-slate-100 px-2 py-1 text-xs dark:bg-slate-800">{value}</code>
      <button
        type="button"
        className="shrink-0 text-xs text-brand-600 hover:underline"
        onClick={() => {
          void navigator.clipboard?.writeText(value);
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        }}
      >
        {copied ? t("admin.platforms.copied") : t("common.copy")}
      </button>
    </span>
  );
}

export function LtiPanel({ token }: { token: string }) {
  const { t } = useI18n();
  const { run, quiet, view } = useFeedback();
  const [tool, setTool] = useState<LtiToolConfig | null>(null);
  const [platforms, setPlatforms] = useState<LtiPlatform[]>([]);
  const [form, setForm] = useState(emptyPlatform);
  const [addingPlatform, setAddingPlatform] = useState(false);
  const load = useCallback(() => {
    void quiet(async () => {
      const [a, b] = await Promise.all([api.ltiTool(token), api.ltiPlatforms(token)]);
      setTool(a.tool);
      setPlatforms(b.platforms);
    });
  }, [token, quiet]);
  useEffect(load, [load]);
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  const register = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      try {
        await api.addLtiPlatform(token, {
          ...form,
          deploymentIds: form.deploymentIds.split(/[\s,]+/).filter(Boolean),
        });
      } catch (err) {
        // The API's code is shared with live sessions' registrations: this one has its own text.
        if (err instanceof ApiRequestError && err.code === "already_registered")
          throw new ApiRequestError(err.status, "lti_already_registered", t("admin.platforms.duplicate"));
        throw err;
      }
      setForm(emptyPlatform);
      setAddingPlatform(false);
      load();
    });
  };

  return (
    <Card className="space-y-5">
      <PanelHeader title={t("admin.platforms.title")} subtitle={t("admin.platforms.subtitle")} />
      <MoreHelp to="lti" className="-mt-3" />
      {tool && (
        <div className="space-y-2" data-testid="lti-tool">
          <p className="text-sm">{t("admin.platforms.howTo")}</p>
          <dl className="grid gap-x-4 gap-y-2 text-sm sm:grid-cols-[12rem_1fr]">
            {(
              [
                ["admin.platforms.loginUrl", tool.loginUrl],
                ["admin.platforms.launchUrl", tool.launchUrl],
                ["admin.platforms.deepLinkUrl", tool.deepLinkingUrl],
                ["admin.platforms.jwksUrl", tool.jwksUrl],
              ] as const
            ).map(([k, v]) => (
              <div key={k} className="contents">
                <dt className="text-slate-500">{t(k)}</dt>
                <dd className="min-w-0">
                  <CopyValue value={v} />
                </dd>
              </div>
            ))}
          </dl>
        </div>
      )}
      {view}
      <div>
        <h3 className="mb-2 text-sm font-semibold">{t("admin.platforms.connected")}</h3>
        {platforms.length === 0 ? (
          <p className="text-sm text-slate-500">{t("admin.platforms.none")}</p>
        ) : (
          <ul className="divide-y divide-slate-100 text-sm dark:divide-slate-800">
            {platforms.map((p) => (
              <li key={p.id} className="flex items-center gap-3 py-2">
                <span className="font-medium">{p.name}</span>
                <span className="min-w-0 truncate text-xs text-slate-500">{p.issuer}</span>
                {p.loginUrl && (
                  <span className="min-w-0 flex-1 text-xs" data-testid="lti-platform-login">
                    <span className="text-slate-500">{t("admin.platforms.ownLoginUrl")} </span>
                    <CopyValue value={p.loginUrl} />
                  </span>
                )}
                <Button
                  variant="ghost"
                  className="ml-auto px-2 py-1"
                  onClick={async () =>
                    (await askConfirm(t("admin.platforms.removeConfirm", { name: p.name }))) &&
                    run(async () => (await api.removeLtiPlatform(token, p.id), load()))
                  }
                >
                  {t("admin.platforms.remove")}
                </Button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <Button variant="secondary" onClick={() => setAddingPlatform(true)}>
        {t("admin.platforms.addTitle")}
      </Button>
      <FormDialog
        open={addingPlatform}
        onClose={() => setAddingPlatform(false)}
        size="lg"
        title={t("admin.platforms.addTitle")}
        dirty={!!form.name}
      >
        {view}
        <form onSubmit={register} className="space-y-3">
          <p className="text-xs text-slate-500">{t("admin.platforms.addHint")}</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t("admin.platforms.name")}>
              <Input
                required
                value={form.name}
                onChange={set("name")}
                placeholder={t("admin.platforms.namePlaceholder")}
              />
            </Field>
            <Field label={t("admin.platforms.issuer")}>
              <Input required value={form.issuer} onChange={set("issuer")} placeholder="https://moodle.example.org" />
            </Field>
            <Field label={t("admin.platforms.clientId")}>
              <Input required value={form.clientId} onChange={set("clientId")} />
            </Field>
            <Field label={t("admin.platforms.deploymentIds")} hint={t("admin.platforms.deploymentIdsHint")}>
              <Input required value={form.deploymentIds} onChange={set("deploymentIds")} />
            </Field>
            <Field label={t("admin.platforms.authUrl")}>
              <Input required type="url" value={form.authLoginUrl} onChange={set("authLoginUrl")} />
            </Field>
            <Field label={t("admin.platforms.tokenUrl")}>
              <Input required type="url" value={form.authTokenUrl} onChange={set("authTokenUrl")} />
            </Field>
            <Field label={t("admin.platforms.keysUrl")}>
              <Input required type="url" value={form.jwksUrl} onChange={set("jwksUrl")} />
            </Field>
          </div>
          <Button type="submit">{t("admin.platforms.add")}</Button>
        </form>
      </FormDialog>
    </Card>
  );
}
