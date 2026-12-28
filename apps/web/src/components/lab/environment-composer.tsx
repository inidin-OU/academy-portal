// Lab environments of an organisation: composing one, its image state with "Test the environment", the allowed parts.
"use client";

import { useEffect, useMemo, useState } from "react";
import {
  can,
  type EnvCatalogView,
  type EnvironmentView,
  type EnvResolution,
  type EnvSpec,
  type LabFiles,
  type OrgEnvironmentSettings,
} from "@academy/contracts";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { Badge, Button, ErrorText, Field, Input, Select } from "../ui";

/** A key from a title: lower case, digits and hyphens, with a short suffix so the same title twice stays apart. */
const keyOf = (title: string) =>
  `${
    title
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 48) || "env"
  }-${Math.random().toString(36).slice(2, 6)}`;

/**
 * A trainer composes a lab environment (ADR 0198): a template or base image, building blocks on
 * or off, a resource class, within what the organisation allows; saved, its image is built once.
 */
export function EnvironmentComposer({
  token,
  templates,
  onSaved,
  onCancel,
}: {
  token: string;
  templates: EnvironmentView[];
  onSaved: (env: EnvironmentView) => void;
  onCancel: () => void;
}) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const { session } = useAuth();
  const admin = !!session && can(session.user, "manageOrg");
  // One client per token, so the effects below can list it and still run only when the token changes.
  const envs = useMemo(() => api.orgLabEnvironments(token), [token]);
  const [catalog, setCatalog] = useState<{ catalog: EnvCatalogView; settings: OrgEnvironmentSettings } | null>(null);
  const [spec, setSpec] = useState<EnvSpec>({
    base: "php-8.4",
    blocks: [],
    resources: "M",
    lifecycle: "session",
    preview: { kind: "web-http" },
    tests: [],
  });
  const [title, setTitle] = useState("");
  const [template, setTemplate] = useState(false);
  const [resolution, setResolution] = useState<EnvResolution | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    envs.catalog().then(setCatalog, (e) => setError(errorText(e)));
  }, [envs, errorText]);
  // What the choice turns into (places, memory), shortly after each change.
  useEffect(() => {
    if (!catalog) return;
    const timer = setTimeout(() => {
      envs.resolve(spec).then(
        (r) => {
          setResolution(r.resolution);
          setError(null);
        },
        (e) => {
          setResolution(null);
          setError(errorText(e));
        },
      );
    }, 300);
    return () => clearTimeout(timer);
  }, [spec, catalog, envs, errorText]);

  const base = catalog?.catalog.bases.find((b) => b.key === spec.base);
  const blocks = useMemo(
    () => catalog?.catalog.blocks.filter((b) => b.bases.includes(spec.base)) ?? [],
    [catalog, spec.base],
  );
  if (!catalog)
    return error ? <ErrorText error={error} /> : <p className="text-sm text-slate-500">{t("common.loading")}</p>;
  const allowed = catalog.settings;
  const blockAllowed = (key: string) => !allowed.blocks || allowed.blocks.includes(key);
  const resourceAllowed = (key: string) => !allowed.resources || (allowed.resources as string[]).includes(key);

  function fromTemplate(id: string) {
    const tpl = templates.find((x) => x.id === id);
    if (!tpl) return;
    setSpec({ ...tpl.latest.spec });
    if (!title) setTitle(tpl.title);
  }
  function chooseBase(key: string) {
    const next = catalog!.catalog.bases.find((b) => b.key === key);
    // Blocks that don't work with the new base go.
    setSpec((s) => ({
      ...s,
      base: key,
      blocks: s.blocks.filter((b) => catalog!.catalog.blocks.find((x) => x.key === b)?.bases.includes(key)),
      preview: next ? { kind: next.preview.kind } : s.preview,
    }));
  }
  function toggle(key: string, on: boolean) {
    setSpec((s) => ({ ...s, blocks: on ? [...s.blocks, key] : s.blocks.filter((b) => b !== key) }));
  }
  async function save() {
    setBusy(true);
    setError(null);
    try {
      const { environment } = await envs.create({
        key: keyOf(title),
        title: title.trim(),
        template: admin && template,
        spec,
      });
      onSaved(environment);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="space-y-3 rounded-xl border border-brand-200 bg-brand-50/40 p-3 dark:border-brand-900 dark:bg-brand-950/20"
      data-testid="environment-composer"
    >
      <h3 className="font-semibold">{t("lab.composer.title")}</h3>
      {templates.length > 0 && (
        <Field label={t("lab.composer.template")}>
          <Select defaultValue="" onChange={(e) => fromTemplate(e.target.value)}>
            <option value="">{t("lab.composer.noTemplate")}</option>
            {templates.map((tpl) => (
              <option key={tpl.id} value={tpl.id}>
                {tpl.title}
              </option>
            ))}
          </Select>
        </Field>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t("lab.composer.base")}>
          <Select value={spec.base} onChange={(e) => chooseBase(e.target.value)}>
            {catalog.catalog.bases.map((b) => (
              <option key={b.key} value={b.key}>
                {b.language === "workplace" ? t("lab.workplace") : b.title}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t("lab.composer.resources")}>
          <Select
            value={spec.resources}
            onChange={(e) => setSpec((s) => ({ ...s, resources: e.target.value as EnvSpec["resources"] }))}
          >
            {catalog.catalog.resources.map((r) => (
              <option key={r.key} value={r.key} disabled={!resourceAllowed(r.key)}>
                {t("lab.composer.resource", {
                  key: r.key,
                  cpus: r.cpus,
                  memory: Math.round((r.memoryMb / 1024) * 10) / 10,
                })}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <fieldset className="space-y-1">
        <legend className="text-sm font-medium text-slate-700 dark:text-slate-300">{t("lab.composer.blocks")}</legend>
        <ul className="grid gap-1 sm:grid-cols-2">
          {blocks.map((b) => {
            const on = spec.blocks.includes(b.key);
            const clash = !on && b.conflicts.some((c) => spec.blocks.includes(c));
            const off = !blockAllowed(b.key);
            return (
              <li key={b.key}>
                <label
                  className={`flex min-h-10 items-center gap-2 rounded-lg px-2 text-sm ${off || clash ? "text-slate-400" : ""}`}
                >
                  <input
                    type="checkbox"
                    checked={on}
                    disabled={(off || clash) && !on}
                    onChange={(e) => toggle(b.key, e.target.checked)}
                  />
                  <span className="min-w-0 break-words">{b.title}</span>
                  {off && <Badge>{t("lab.composer.notAllowed")}</Badge>}
                </label>
              </li>
            );
          })}
        </ul>
      </fieldset>
      {base && (
        <p className="text-xs text-slate-500">
          {t("lab.composer.preview", { kind: t(`lab.composer.previewKind.${spec.preview.kind}`) })}
        </p>
      )}
      {resolution && (
        <p className="text-xs text-slate-500">
          {t("lab.composer.resolved", {
            places: resolution.places,
            memory: Math.round((resolution.memoryMb / 1024) * 10) / 10,
          })}
        </p>
      )}
      <Field label={t("lab.composer.name")}>
        <Input
          value={title}
          maxLength={200}
          onChange={(e) => setTitle(e.target.value)}
          placeholder={t("lab.composer.namePlaceholder")}
        />
      </Field>
      {admin && (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={template} onChange={(e) => setTemplate(e.target.checked)} />
          {t("lab.composer.asTemplate")}
        </label>
      )}
      <ErrorText error={error} />
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onCancel}>
          {t("common.cancel")}
        </Button>
        <Button type="button" disabled={busy || !title.trim() || !resolution} onClick={() => void save()}>
          {t("lab.composer.save")}
        </Button>
      </div>
    </div>
  );
}

/**
 * The chosen environment's state: its image (being built, built, failed) and "Test the environment".
 * With `files` (a task's starting files, e.g. its workplace scenario) the test starts from those.
 */
export function EnvironmentStatus({
  token,
  environment,
  files,
  onChanged,
}: {
  token: string;
  environment: EnvironmentView;
  files?: LabFiles;
  onChanged: (env: EnvironmentView) => void;
}) {
  const { t } = useI18n();
  const errorText = useErrorText();
  // One client per token, so the effects below can list it and still run only when the token changes.
  const envs = useMemo(() => api.orgLabEnvironments(token), [token]);
  const [error, setError] = useState<string | null>(null);
  const status = environment.latest.imageStatus;
  // While the image is built, look again now and then.
  useEffect(() => {
    if (status !== "pending" && status !== "building") return;
    const timer = setInterval(
      () =>
        void envs.get(environment.id).then(
          (r) => onChanged(r.environment),
          () => {},
        ),
      10_000,
    );
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- onChanged is a new arrow on every parent render that only applies the result through a state updater, so re-arming the 10 s timer for it would only delay the next look.
  }, [status, environment.id, envs]);
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs" data-testid="environment-status">
      <Badge tone={status === "ready" ? "green" : status === "failed" ? "amber" : "slate"}>
        {t(`lab.composer.image.${status}`)}
      </Badge>
      {status === "ready" && (
        <Button
          type="button"
          variant="secondary"
          className="text-xs"
          onClick={() => {
            // Opened at the click, so no blocker stops the tab.
            const tab = window.open("about:blank", "_blank");
            envs.probe(environment.id, files).then(
              (r) => {
                if (tab) tab.location.href = `/lab/${r.project.id}`;
              },
              (e) => {
                tab?.close();
                setError(errorText(e));
              },
            );
          }}
        >
          {t("lab.composer.test")}
        </Button>
      )}
      {status === "failed" && environment.tenantId && (
        <Button
          type="button"
          variant="ghost"
          className="text-xs"
          onClick={() =>
            void envs.build(environment.id).then(
              (r) => onChanged(r.environment),
              (e) => setError(errorText(e)),
            )
          }
        >
          {t("lab.composer.rebuild")}
        </Button>
      )}
      <ErrorText error={error} />
    </div>
  );
}

/** Administration: which building blocks and resource classes the organisation's trainers may use (null: all). */
export function OrgEnvironmentSettingsCard({ token }: { token: string }) {
  const { t } = useI18n();
  const errorText = useErrorText();
  // One client per token, so the effects below can list it and still run only when the token changes.
  const envs = useMemo(() => api.orgLabEnvironments(token), [token]);
  const [catalog, setCatalog] = useState<EnvCatalogView | null>(null);
  const [settings, setSettings] = useState<OrgEnvironmentSettings | null>(null);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    envs.catalog().then(
      (r) => setCatalog(r.catalog),
      () => setCatalog(null),
    );
    envs.settings().then(
      (r) => setSettings(r.settings),
      () => setSettings(null),
    );
  }, [envs]);
  if (!catalog || !settings) return null;
  const blocks = settings.blocks ?? catalog.blocks.map((b) => b.key);
  const resources = (settings.resources ?? catalog.resources.map((r) => r.key)) as string[];
  const flip = (list: string[], key: string, on: boolean) =>
    on ? [...new Set([...list, key])] : list.filter((k) => k !== key);
  async function save(next: OrgEnvironmentSettings) {
    setSettings(next);
    setSaved(false);
    setError(null);
    try {
      setSettings((await envs.saveSettings(next)).settings);
      setSaved(true);
    } catch (e) {
      setError(errorText(e));
    }
  }
  return (
    <div
      className="space-y-3 rounded-xl border border-slate-200 p-3 dark:border-slate-800"
      data-testid="org-environment-settings"
    >
      <div>
        <h2 className="font-semibold">{t("lab.composer.settingsTitle")}</h2>
        <p className="mt-0.5 text-sm text-slate-500">{t("lab.composer.settingsHint")}</p>
      </div>
      <fieldset>
        <legend className="text-sm font-medium">{t("lab.composer.blocks")}</legend>
        <ul className="grid gap-1 sm:grid-cols-2">
          {catalog.blocks.map((b) => (
            <li key={b.key}>
              <label className="flex min-h-10 items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={blocks.includes(b.key)}
                  onChange={(e) => void save({ ...settings, blocks: flip(blocks, b.key, e.target.checked) })}
                />
                {b.title}
              </label>
            </li>
          ))}
        </ul>
      </fieldset>
      <fieldset>
        <legend className="text-sm font-medium">{t("lab.composer.resources")}</legend>
        <div className="flex flex-wrap gap-3">
          {catalog.resources.map((r) => (
            <label key={r.key} className="flex min-h-10 items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={resources.includes(r.key)}
                onChange={(e) =>
                  void save({
                    ...settings,
                    resources: flip(resources, r.key, e.target.checked) as OrgEnvironmentSettings["resources"],
                  })
                }
              />
              {r.key}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="ghost"
          className="text-xs"
          onClick={() => void save({ blocks: null, resources: null })}
        >
          {t("lab.composer.allowAll")}
        </Button>
        {saved && <span className="text-xs text-green-700 dark:text-green-400">{t("lab.composer.saved")}</span>}
      </div>
      <ErrorText error={error} />
    </div>
  );
}
