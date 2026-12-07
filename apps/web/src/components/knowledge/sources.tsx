"use client";

import { FormDialog } from "@/components/form-dialog";
import { useEffect, useState, type FormEvent } from "react";
import type { ClassSummary, ContentPolicy, KnowledgeConnectorView, KnowledgeSourceView } from "@academy/contracts";
import { Badge, Button, Card, ErrorText, Field, Input, Select } from "@/components/ui";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { ManifestForm } from "./manifest-form";
import { KitTopicPicker } from "./kit-topics";
import { askConfirm } from "@/components/dialogs";

interface Draft {
  connectorId: string;
  name: string;
  settings: Record<string, unknown>;
  contentPolicy: ContentPolicy;
  all: boolean;
  classIds: string[];
  kitTopicIds: string[];
  syncEveryHours: number;
}

function SourceForm({
  token,
  connectors,
  classes,
  source,
  onSaved,
  onCancel,
}: {
  token: string;
  connectors: KnowledgeConnectorView[];
  classes: ClassSummary[];
  source: KnowledgeSourceView | null;
  onSaved: (s: KnowledgeSourceView) => void;
  onCancel: () => void;
}) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const usable = connectors.filter((c) => !c.revoked && c.manifest);
  const [draft, setDraft] = useState<Draft>(() =>
    source
      ? {
          connectorId: source.connectorId,
          name: source.name,
          settings: source.settings,
          contentPolicy: source.contentPolicy,
          all: source.audience.all,
          classIds: source.audience.classIds,
          kitTopicIds: source.kitTopicIds,
          syncEveryHours: source.syncEveryHours,
        }
      : {
          connectorId: usable[0]?.id ?? "",
          name: "",
          settings: {},
          contentPolicy: "files_allowed",
          all: true,
          classIds: [],
          kitTopicIds: [],
          syncEveryHours: 6,
        },
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const connector = connectors.find((c) => c.id === draft.connectorId);
  const set = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }));

  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const body = {
        name: draft.name.trim(),
        settings: draft.settings,
        contentPolicy: draft.contentPolicy,
        audience: { all: draft.all, classIds: draft.all ? [] : draft.classIds },
        kitTopicIds: draft.kitTopicIds,
        syncEveryHours: draft.syncEveryHours,
      };
      const { source: saved } = source
        ? await api.knowledge.updateSource(token, source.id, body)
        : await api.knowledge.createSource(token, { ...body, connectorId: draft.connectorId });
      onSaved(saved);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  if (!usable.length && !source)
    return <p className="text-sm text-slate-500">{t("knowledge.sources.needsConnector")}</p>;
  return (
    <Card data-testid="knowledge-source-form">
      <form onSubmit={save} className="space-y-4">
        <h3 className="font-semibold">{source ? source.name : t("knowledge.sources.add")}</h3>
        {!source && (
          <Field label={t("knowledge.sources.connector")}>
            <Select value={draft.connectorId} onChange={(e) => set({ connectorId: e.target.value, settings: {} })}>
              {usable.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </Field>
        )}
        <Field label={t("knowledge.sources.name")}>
          <Input required maxLength={120} value={draft.name} onChange={(e) => set({ name: e.target.value })} />
        </Field>
        {connector?.manifest && (
          <ManifestForm
            fields={connector.manifest.sourceSettings}
            values={draft.settings}
            onChange={(settings) => set({ settings })}
            mode="source"
            browse={
              connector.manifest.capabilities.browse && connector.online
                ? { token, connectorId: connector.id }
                : undefined
            }
          />
        )}
        {connector?.manifest?.capabilities.browse && !connector.online && (
          <p className="text-xs text-slate-500">{t("knowledge.sources.browseOffline")}</p>
        )}
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium text-slate-700 dark:text-slate-300">
            {t("knowledge.sources.contentPolicy")}
          </legend>
          {(["files_allowed", "markdown_only"] as const).map((p) => (
            <label key={p} className="flex items-start gap-2 text-sm">
              <input
                type="radio"
                name="policy"
                className="mt-1"
                checked={draft.contentPolicy === p}
                onChange={() => set({ contentPolicy: p })}
              />
              <span>
                <span className="font-medium">{t(`knowledge.sources.policy.${p}`)}</span>
                <span className="block text-xs text-slate-500">{t(`knowledge.sources.policyHint.${p}`)}</span>
              </span>
            </label>
          ))}
        </fieldset>
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium text-slate-700 dark:text-slate-300">
            {t("knowledge.sources.audience")}
          </legend>
          <label className="flex items-center gap-2 text-sm">
            <input type="radio" name="audience" checked={draft.all} onChange={() => set({ all: true })} />
            {t("knowledge.sources.audienceAll")}
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="radio" name="audience" checked={!draft.all} onChange={() => set({ all: false })} />
            {t("knowledge.sources.audienceClasses")}
          </label>
          {!draft.all && (
            <div className="ml-6 grid gap-1 sm:grid-cols-2">
              {classes.length === 0 && <p className="text-xs text-slate-500">{t("knowledge.sources.noClasses")}</p>}
              {classes.map((c) => (
                <label key={c.id} className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={draft.classIds.includes(c.id)}
                    onChange={(e) =>
                      set({
                        classIds: e.target.checked
                          ? [...draft.classIds, c.id]
                          : draft.classIds.filter((x) => x !== c.id),
                      })
                    }
                  />
                  {c.name}
                </label>
              ))}
            </div>
          )}
        </fieldset>
        <KitTopicPicker token={token} value={draft.kitTopicIds} onChange={(kitTopicIds) => set({ kitTopicIds })} />
        <Field label={t("knowledge.sources.interval")}>
          <Select
            value={String(draft.syncEveryHours)}
            onChange={(e) => set({ syncEveryHours: Number(e.target.value) })}
          >
            {[1, 3, 6, 12, 24, 72, 168].map((h) => (
              <option key={h} value={h}>
                {t("knowledge.sources.everyHours", { hours: h })}
              </option>
            ))}
          </Select>
        </Field>
        <div className="flex flex-wrap gap-3">
          <Button type="submit" disabled={busy || !draft.name.trim()}>
            {busy ? t("knowledge.common.saving") : t("knowledge.common.save")}
          </Button>
          <Button type="button" variant="ghost" onClick={onCancel}>
            {t("knowledge.common.cancel")}
          </Button>
        </div>
        <ErrorText error={error} />
      </form>
    </Card>
  );
}

function SourceCard({
  token,
  source,
  connector,
  onChange,
  onEdit,
  onRemoved,
}: {
  token: string;
  source: KnowledgeSourceView;
  connector: KnowledgeConnectorView | undefined;
  onChange: (s: KnowledgeSourceView) => void;
  onEdit: () => void;
  onRemoved: () => void;
}) {
  const { t, dateTime } = useI18n();
  const errorText = useErrorText();
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const run = async (work: () => Promise<void>) => {
    setError(null);
    setNotice(null);
    try {
      await work();
    } catch (err) {
      setError(errorText(err));
    }
  };
  const counts = source.counts;
  const total = Object.values(counts).reduce((n, v) => n + (v ?? 0), 0);
  const report = source.lastRun;

  return (
    <Card className="space-y-3" data-testid={`knowledge-source-${source.id}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="font-semibold">{source.name}</h3>
          <p className="text-xs text-slate-500">
            {connector?.name ?? "—"} · {t(`knowledge.sources.policy.${source.contentPolicy}`)} ·{" "}
            {t("knowledge.sources.everyHours", { hours: source.syncEveryHours })}
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {source.paused && <Badge tone="amber">{t("knowledge.sources.paused")}</Badge>}
          {report && (
            <Badge tone={report.status === "ok" ? "green" : "amber"}>
              {t(`knowledge.sources.run.${report.status}`)}
            </Badge>
          )}
        </div>
      </div>
      <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-slate-500">
        <span>
          {source.lastSyncAt
            ? t("knowledge.sources.lastSync", { time: dateTime(source.lastSyncAt) })
            : t("knowledge.sources.neverSynced")}
        </span>
        <span>{t("knowledge.sources.documents", { count: total })}</span>
        {(["ready", "review", "excluded", "pending", "skipped", "failed"] as const).map((s) =>
          counts[s] ? (
            <span key={s}>
              {t(`knowledge.documents.status.${s}`)}: {counts[s]}
            </span>
          ) : null,
        )}
      </div>
      {report && report.errors.length > 0 && (
        <details className="text-xs text-slate-600 dark:text-slate-400">
          <summary className="cursor-pointer">{t("knowledge.sources.runErrors", { count: report.failed })}</summary>
          <ul className="mt-1 list-disc space-y-0.5 pl-5">
            {report.errors.map((e, i) => (
              <li key={i}>
                {e.externalId && <span className="font-mono">{e.externalId}: </span>}
                {e.message}
              </li>
            ))}
          </ul>
        </details>
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="secondary"
          onClick={() =>
            void run(
              async () => (
                await api.knowledge.syncSource(token, source.id),
                setNotice(t("knowledge.sources.syncAsked"))
              ),
            )
          }
        >
          {t("knowledge.sources.sync")}
        </Button>
        <Button
          type="button"
          variant="ghost"
          title={t("knowledge.sources.fullSyncHint")}
          onClick={() =>
            void run(
              async () => (
                await api.knowledge.syncSource(token, source.id, true),
                setNotice(t("knowledge.sources.fullSyncAsked"))
              ),
            )
          }
        >
          {t("knowledge.sources.fullSync")}
        </Button>
        <Button type="button" variant="ghost" onClick={onEdit}>
          {t("knowledge.common.edit")}
        </Button>
        <Button
          type="button"
          variant="ghost"
          onClick={() =>
            void run(async () =>
              onChange((await api.knowledge.updateSource(token, source.id, { paused: !source.paused })).source),
            )
          }
        >
          {source.paused ? t("knowledge.sources.resume") : t("knowledge.sources.pause")}
        </Button>
        <Button
          type="button"
          variant="ghost"
          onClick={async () => {
            if (!(await askConfirm(t("knowledge.sources.removeConfirm", { name: source.name })))) return;
            void run(async () => {
              await api.knowledge.deleteSource(token, source.id);
              onRemoved();
            });
          }}
        >
          {t("knowledge.common.delete")}
        </Button>
      </div>
      {notice && (
        <p className="text-sm text-green-700 dark:text-green-400" role="status">
          {notice}
        </p>
      )}
      <ErrorText error={error} />
    </Card>
  );
}

export function SourcesPanel({
  token,
  connectors,
  sources,
  onChange,
}: {
  token: string;
  connectors: KnowledgeConnectorView[];
  sources: KnowledgeSourceView[];
  onChange: (sources: KnowledgeSourceView[]) => void;
}) {
  const { t } = useI18n();
  const [editing, setEditing] = useState<string | "new" | null>(null);
  const [classes, setClasses] = useState<ClassSummary[]>([]);
  useEffect(() => {
    api.classes(token).then(
      (r) => setClasses(r.classes),
      () => setClasses([]),
    );
  }, [token]);

  return (
    <div className="space-y-4">
      <p className="max-w-3xl text-sm text-slate-500">{t("knowledge.sources.intro")}</p>
      <Button type="button" onClick={() => setEditing("new")}>
        {t("knowledge.sources.add")}
      </Button>
      {/* A source is added or changed in a window; the list stays where it was. */}
      <FormDialog
        open={editing !== null}
        onClose={() => setEditing(null)}
        size="lg"
        title={editing === "new" ? t("knowledge.sources.add") : (sources.find((s) => s.id === editing)?.name ?? "")}
      >
        {editing === "new" && (
          <SourceForm
            token={token}
            connectors={connectors}
            classes={classes}
            source={null}
            onCancel={() => setEditing(null)}
            onSaved={(s) => (onChange([...sources, s]), setEditing(null))}
          />
        )}
        {editing && editing !== "new" && sources.some((s) => s.id === editing) && (
          <SourceForm
            token={token}
            connectors={connectors}
            classes={classes}
            source={sources.find((s) => s.id === editing)!}
            onCancel={() => setEditing(null)}
            onSaved={(next) => (onChange(sources.map((x) => (x.id === next.id ? next : x))), setEditing(null))}
          />
        )}
      </FormDialog>
      {sources.length === 0 && <p className="text-sm text-slate-500">{t("knowledge.sources.empty")}</p>}
      {sources.map((s) => (
        <SourceCard
          key={s.id}
          token={token}
          source={s}
          connector={connectors.find((c) => c.id === s.connectorId)}
          onEdit={() => setEditing(s.id)}
          onChange={(next) => onChange(sources.map((x) => (x.id === next.id ? next : x)))}
          onRemoved={() => onChange(sources.filter((x) => x.id !== s.id))}
        />
      ))}
    </div>
  );
}
