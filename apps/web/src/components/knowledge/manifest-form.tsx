"use client";
// The form for a connector's settings from its manifest: local, hosted and source fields, secrets and browsing.
import { useEffect, useState } from "react";
import { localText, type BrowseEntry, type SettingField } from "@academy/contracts";
import { Badge, Button, ErrorText, Field, Input, Select, Textarea } from "@/components/ui";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";

/** `clientSecret` → CONNECTOR_CLIENT_SECRET (as the connector reads its local settings). */
export const envName = (key: string) => `CONNECTOR_${key.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toUpperCase()}`;

const asText = (v: unknown) => (Array.isArray(v) ? v.join("\n") : v === undefined || v === null ? "" : String(v));

/**
 * A form drawn from a connector's manifest: the portal knows no source, only fields. Local fields of
 * a connector at the organisation are set there; the form shows whether they are.
 */
export function ManifestForm({
  fields,
  values,
  onChange,
  mode,
  secretsSet = [],
  localStatus = {},
  browse,
}: {
  fields: SettingField[];
  values: Record<string, unknown>;
  onChange: (values: Record<string, unknown>) => void;
  /** customer: local fields are shown, not edited; hosted: every field is set here; source: source settings. */
  mode: "customer" | "hosted" | "source";
  secretsSet?: string[];
  localStatus?: Record<string, boolean>;
  /** Live browsing for path fields with `browse` (source settings of a connector that can). */
  browse?: { token: string; connectorId: string };
}) {
  const { t, locale } = useI18n();
  const [picking, setPicking] = useState<string | null>(null);
  const set = (key: string, v: unknown) => onChange({ ...values, [key]: v });

  return (
    <div className="space-y-3">
      {fields.map((f) => {
        const label = `${localText(f.label, locale)}${f.required ? " *" : ""}`;
        const help = f.help ? localText(f.help, locale) : undefined;
        if (mode === "customer" && f.scope === "local") return localFieldElement(t, { f, locale, help, localStatus });
        const value = values[f.key] ?? f.default;
        if (f.type === "boolean") {
          return (
            <label key={f.key} className="flex items-start gap-2 text-sm">
              <input
                type="checkbox"
                className="mt-1"
                checked={value === true}
                onChange={(e) => set(f.key, e.target.checked)}
              />
              <span>
                <span className="font-medium text-slate-700 dark:text-slate-300">{localText(f.label, locale)}</span>
                {help && <span className="block text-xs text-slate-500">{help}</span>}
              </span>
            </label>
          );
        }
        if (f.type === "select") {
          return (
            <Field key={f.key} label={label} hint={help}>
              <Select value={asText(value)} onChange={(e) => set(f.key, e.target.value)}>
                <option value="">{t("knowledge.common.choose")}</option>
                {f.options?.map((o) => (
                  <option key={o.value} value={o.value}>
                    {localText(o.label, locale)}
                  </option>
                ))}
              </Select>
            </Field>
          );
        }
        if (f.type === "list") {
          return (
            <Field key={f.key} label={label} hint={help ?? t("knowledge.common.onePerLine")}>
              <Textarea
                rows={3}
                spellCheck={false}
                value={asText(value)}
                onChange={(e) => set(f.key, e.target.value.split("\n"))}
              />
            </Field>
          );
        }
        if (f.type === "secret")
          return secretFieldElement(t, {
            f,
            label,
            help,
            isSet: secretsSet.includes(f.key),
            value: values[f.key],
            set,
          });
        const canBrowse = f.browse && browse;
        return (
          <div key={f.key} className="space-y-2">
            <Field label={label} hint={help}>
              <div className="flex gap-2">
                <Input
                  className="flex-1"
                  type={f.type === "url" ? "url" : f.type === "number" ? "number" : "text"}
                  spellCheck={false}
                  placeholder={f.placeholder}
                  value={asText(value)}
                  onChange={(e) => set(f.key, f.type === "number" ? e.target.valueAsNumber : e.target.value)}
                />
                {canBrowse && (
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => setPicking(picking === f.key ? null : f.key)}
                  >
                    {t("knowledge.browse.open")}
                  </Button>
                )}
              </div>
            </Field>
            {canBrowse && picking === f.key && (
              <BrowsePicker
                token={browse.token}
                connectorId={browse.connectorId}
                field={f.key}
                sourceSettings={values}
                onPick={(path) => {
                  set(f.key, path);
                  setPicking(null);
                }}
                onClose={() => setPicking(null)}
              />
            )}
          </div>
        );
      })}
    </div>
  );
}

/** Browses the source live, through its connector, to pick a folder. */
function BrowsePicker({
  token,
  connectorId,
  field,
  sourceSettings,
  onPick,
  onClose,
}: {
  token: string;
  connectorId: string;
  field: string;
  sourceSettings: Record<string, unknown>;
  onPick: (path: string) => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const [trail, setTrail] = useState<{ name: string; path: string | null }[]>([
    { name: t("knowledge.browse.top"), path: null },
  ]);
  const [entries, setEntries] = useState<BrowseEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const here = trail.at(-1)!;

  useEffect(() => {
    let live = true;
    setEntries(null);
    setError(null);
    api.knowledge
      .browse(token, connectorId, { sourceSettings, field, path: here.path })
      .then((r) => live && setEntries(r.entries))
      .catch((err) => live && setError(errorText(err)));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- browsing follows the trail; the settings typed so far are read when a level opens, not refetched on every keystroke in them
  }, [token, connectorId, field, here.path, errorText]);

  return (
    <div
      className="space-y-2 rounded-xl border border-slate-200 p-3 dark:border-slate-700"
      data-testid="knowledge-browse"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <nav aria-label={t("knowledge.browse.title")} className="flex flex-wrap items-center gap-1 text-sm">
          {trail.map((step, i) => (
            <span key={`${step.path}-${i}`} className="flex items-center gap-1">
              {i > 0 && <span className="text-slate-400">/</span>}
              <button
                type="button"
                className="text-brand-600 hover:underline disabled:text-slate-700 disabled:no-underline"
                disabled={i === trail.length - 1}
                onClick={() => setTrail(trail.slice(0, i + 1))}
              >
                {step.name}
              </button>
            </span>
          ))}
        </nav>
        <div className="flex gap-2">
          {here.path !== null && (
            <Button type="button" onClick={() => onPick(here.path!)}>
              {t("knowledge.browse.chooseHere")}
            </Button>
          )}
          <Button type="button" variant="ghost" onClick={onClose}>
            {t("knowledge.common.close")}
          </Button>
        </div>
      </div>
      {!entries && !error && <p className="text-sm text-slate-500">{t("knowledge.common.loading")}</p>}
      <ErrorText error={error} />
      {entries && entries.length === 0 && <p className="text-sm text-slate-500">{t("knowledge.browse.empty")}</p>}
      {entries && entries.length > 0 && (
        <ul className="max-h-64 divide-y divide-slate-100 overflow-y-auto text-sm dark:divide-slate-800">
          {entries.map((e) => (
            <li key={e.path} className="flex items-center justify-between gap-2 py-1.5">
              <span className="truncate">{e.name}</span>
              <span className="flex shrink-0 gap-2">
                {e.hasChildren && (
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => setTrail([...trail, { name: e.name, path: e.path }])}
                  >
                    {t("knowledge.browse.enter")}
                  </Button>
                )}
                {e.kind !== "file" && (
                  <Button type="button" variant="secondary" onClick={() => onPick(e.path)}>
                    {t("knowledge.browse.choose")}
                  </Button>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** The texts of the person's language. */
type T = ReturnType<typeof useI18n>["t"];

/** What a field set on the connector's machine needs. */
interface LocalFieldOf {
  f: SettingField;
  locale: string;
  help: string | undefined;
  localStatus: Record<string, boolean>;
}

/** A field set where the connector runs: shown with whether it is set there, and its variable's name. */
function localFieldElement(t: T, { f, locale, help, localStatus }: LocalFieldOf) {
  return (
    <div key={f.key} className="space-y-1">
      <div className="flex flex-wrap items-center gap-2 text-sm font-medium text-slate-700 dark:text-slate-300">
        {localText(f.label, locale)}
        <Badge tone={localStatus[f.key] ? "green" : f.required ? "amber" : "slate"}>
          {localStatus[f.key] ? t("knowledge.connectors.localSet") : t("knowledge.connectors.localMissing")}
        </Badge>
      </div>
      <p className="text-xs text-slate-500">
        {t("knowledge.connectors.localField", { env: envName(f.key) })} {help}
      </p>
    </div>
  );
}

/** What a secret field needs. */
interface SecretFieldOf {
  f: SettingField;
  label: string;
  help: string | undefined;
  /** A secret is stored already: it is never shown, an empty field keeps it. */
  isSet: boolean;
  value: unknown;
  set: (key: string, v: unknown) => void;
}

/** A secret field: a password input that never shows the stored secret. */
function secretFieldElement(t: T, { f, label, help, isSet, value, set }: SecretFieldOf) {
  return (
    <Field key={f.key} label={label} hint={isSet ? t("knowledge.connectors.secretSet") : help}>
      <Input
        type="password"
        autoComplete="off"
        spellCheck={false}
        placeholder={isSet ? "••••••••" : f.placeholder}
        value={asText(value)}
        onChange={(e) => set(f.key, e.target.value)}
      />
    </Field>
  );
}
