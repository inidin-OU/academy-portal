"use client";

/** The AI of an organisation in one place (ADR 0109/0110): providers, tasks and their overview. */
import { UsageCard } from "@/components/ai-usage";
import { Folds } from "@/components/fold";
import { FormDialog } from "@/components/form-dialog";
import { Explain } from "@/components/steps";
import { PillTabs } from "@/components/tabs";
import { Button, Card, ErrorText } from "@/components/ui";
import { type AiSetupPrefix, api } from "@/lib/api";
import { forgetFeatures } from "@/lib/features";
import { useI18n } from "@/lib/i18n";
import {
  AI_PURPOSE_DEFAULT,
  type AiEffort,
  aiOwnOnly,
  type AiPurpose,
  aiPurposes,
  aiPurposeSource,
  type AiSetupView,
  aiTaskUse,
  MAX_ROUTE_MODELS,
} from "@academy/contracts";
import { useCallback, useEffect, useState } from "react";
import { type Apply, Done, type Efforts, MAIN, modelFor, type Routes, SPEECH, STUDIO, useAiErrorText } from "./common";
import { Overview } from "./overview";
import { ProviderCard } from "./provider-card";
import { ProviderForm } from "./provider-form";
import { SpeechLanguagesCard } from "./speech-languages";
import { TaskRow } from "./tasks";

// ── The panel ────────────────────────────────────────────────────────────

/**
 * The AI of an organisation in one place (ADR 0109/0110): the providers, each with a model per
 * role, and per task the providers in order.
 */
/** The overview: what serves each task, and the usage; or, without providers, adding the first. */
function OverviewPart({
  token,
  prefix,
  setup,
  canWrite,
  onAdd,
}: {
  token: string;
  prefix: AiSetupPrefix;
  setup: AiSetupView;
  canWrite: boolean;
  onAdd: () => void;
}) {
  const { t } = useI18n();
  return setup.connections.length > 0 ? (
    <div className="space-y-4">
      <Overview setup={setup} />
      <UsageCard token={token} prefix={prefix} connections={setup.connections} />
    </div>
  ) : (
    <div className="flex flex-wrap items-center gap-3">
      <p className="text-sm text-slate-500">{t("aiSetup.providers.noneYet")}</p>
      {canWrite && (
        <Button type="button" onClick={onAdd}>
          <span aria-hidden>+</span> {t("aiSetup.providers.add")}
        </Button>
      )}
    </div>
  );
}

/** The tasks table's header. */
function TasksHead() {
  const { t } = useI18n();
  return (
    <thead>
      <tr className="border-b border-slate-200 text-left text-xs text-slate-500 dark:border-slate-800">
        <th scope="col" className="py-2 pr-4 font-medium">
          {t("aiSetup.tasks.task")}
        </th>
        <th scope="col" className="py-2 pr-4 font-medium">
          {t("aiSetup.tasks.kind")}
        </th>
        <th scope="col" className="py-2 pr-4 font-medium">
          {t("aiSetup.tasks.providers")}
        </th>
        <th scope="col" className="py-2 font-medium">
          {t("aiSetup.effort.label")}
        </th>
      </tr>
    </thead>
  );
}

/** The providers: adding one, and a card per provider. */
function ProvidersPart({
  s,
}: {
  s: {
    token: string;
    prefix: AiSetupPrefix;
    apply: Apply;
    setup: AiSetupView;
    saved: Routes;
    adding: boolean;
    setAdding: (adding: boolean) => void;
    providerNotice: string | null;
    setProviderNotice: (notice: string | null) => void;
  };
}) {
  const { t } = useI18n();
  const { token, prefix, apply, setup, saved, adding, setAdding, providerNotice, setProviderNotice } = s;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button
          type="button"
          variant="secondary"
          onClick={() => (setAdding(true), setProviderNotice(null))}
          data-testid="ai-provider-add"
        >
          <span aria-hidden>+</span> {t("aiSetup.providers.add")}
        </Button>
      </div>
      {!setup.connections.length && <p className="text-sm text-slate-500">{t("aiSetup.providers.none")}</p>}
      <Done text={providerNotice} />
      <Folds>
        {setup.connections.map((c) => (
          <ProviderCard
            key={c.id}
            token={token}
            prefix={prefix}
            apply={apply}
            connection={c}
            routes={saved}
            showGuide
          />
        ))}
      </Folds>
      <FormDialog open={adding} onClose={() => setAdding(false)} size="lg" title={t("aiSetup.providers.addTitle")}>
        <ProviderForm
          token={token}
          prefix={prefix}
          apply={apply}
          guideOpen={!setup.connections.length}
          showGuide
          onDone={(added) => {
            setAdding(false);
            if (added) setProviderNotice(t("aiSetup.providers.added"));
          }}
        />
      </FormDialog>
    </div>
  );
}

/** The AI setup's parts, one at a time: what is used where, the providers, which tasks they serve. */
type SetupPart = "overview" | "providers" | "tasks";

export function AiConnectionsPanel({
  token,
  prefix,
  canWrite = true,
}: {
  token: string;
  prefix: AiSetupPrefix;
  /** False for viewers who only read. */
  canWrite?: boolean;
}) {
  const { t } = useI18n();
  const errorText = useAiErrorText();
  const [ai, setAi] = useState<AiSetupView | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [draft, setDraft] = useState<Routes | null>(null);
  const [effortDraft, setEffortDraft] = useState<Efforts | null>(null);
  const [adding, setAdding] = useState(false);
  const [part, setPart] = useState<SetupPart>("overview");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [providerNotice, setProviderNotice] = useState<string | null>(null);

  useEffect(() => {
    api.aiSetup.get(token, prefix).then(
      (r) => setAi(r.ai),
      (e) => setLoadError(errorText(e)),
    );
  }, [token, prefix, errorText]);

  const apply: Apply = useCallback(
    async (fn) => {
      try {
        setAi((await fn()).ai);
        // AI features appear (or go) with the organisation's providers.
        forgetFeatures();
        return null;
      } catch (e) {
        return errorText(e);
      }
    },
    [errorText],
  );

  if (loadError) return <ErrorText error={loadError} />;
  if (!ai) return <p className="text-sm text-slate-500">{t("common.loading")}</p>;
  const setup = ai;
  const byId = new Map(setup.connections.map((c) => [c.id, c]));

  // Only providers that still exist and can serve the task.
  const clean = (source: Routes): Record<AiPurpose, string[]> =>
    Object.fromEntries(
      aiPurposes.map((p) => [p, (source[p] ?? []).filter((id) => byId.has(id) && modelFor(byId.get(id)!, p))]),
    ) as Record<AiPurpose, string[]>;
  const saved = clean(setup.routes);
  const routes = draft ? clean(draft) : saved;
  const efforts = effortDraft ?? setup.efforts ?? {};
  const changed = Boolean(draft || effortDraft);
  const needsDefault =
    aiPurposes.some((p) => /^(chat|lab)\./.test(p) && routes[p].length) && !routes["chat.default"].length;
  /** The provider (and model) a task without its own takes, up its defaults, or null. */
  const inheritUses = (purpose: AiPurpose) => {
    const from =
      AI_PURPOSE_DEFAULT[purpose] && aiPurposeSource(AI_PURPOSE_DEFAULT[purpose]!, (p) => routes[p].length > 0);
    const first = from ? byId.get(routes[from][0] ?? "") : undefined;
    if (!first) return null;
    const m = modelFor(first, purpose);
    return m ? t("aiSetup.tasks.option", { name: first.name, model: m.model.model }) : first.name;
  };

  async function saveRoutes() {
    if (needsDefault) return setError(t("aiSetup.tasks.needsDefault"));
    setBusy(true);
    setNotice(null);
    const failed = await apply(() => api.aiSetup.saveRouting(token, prefix, { routes, efforts }));
    setBusy(false);
    setError(failed);
    if (!failed) {
      setDraft(null);
      setEffortDraft(null);
      setNotice(t("aiSetup.saved"));
    }
  }

  const setRoute = (purpose: AiPurpose) => (ids: string[]) => setDraft({ ...routes, [purpose]: ids });
  const setEffort = (p: AiPurpose) => (e: AiEffort | null) => {
    const next = { ...efforts };
    if (e) next[p] = e;
    else delete next[p];
    setEffortDraft(next);
  };
  const row = (p: AiPurpose) => (
    <TaskRow
      key={p}
      purpose={p}
      ids={routes[p]}
      connections={setup.connections}
      inheritUses={inheritUses(p)}
      ownOnly={aiOwnOnly(setup, p)}
      onChange={setRoute(p)}
      effort={efforts[p] ?? null}
      use={aiTaskUse({ ...setup, routes, efforts }, p)}
      onEffort={setEffort(p)}
    />
  );
  const group = (title: string) => (
    <tr>
      <th scope="colgroup" colSpan={4} className="pt-5 pb-1 text-left text-sm font-semibold">
        {title}
      </th>
    </tr>
  );

  const parts: { id: SetupPart; label: string; count?: number }[] = [
    { id: "overview", label: t("aiSetup.parts.overview") },
    { id: "providers", label: t("aiSetup.providers.title"), count: setup.connections.length },
    { id: "tasks", label: t("aiSetup.tasks.title") },
  ];

  return (
    <section className="space-y-4" data-testid="ai-connections" aria-labelledby="ai-setup-title-org">
      <div>
        <h2 id="ai-setup-title-org" className="font-semibold">
          {t("aiSetup.title")}
        </h2>
        <Explain text={t("aiSetup.intro")} className="mt-0.5 max-w-3xl" />
      </div>
      {!canWrite && (
        <p className="rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-600 dark:bg-slate-800 dark:text-slate-300">
          {t("aiSetup.readOnly")}
        </p>
      )}
      <PillTabs tabs={parts} value={part} onChange={setPart} label={t("aiSetup.title")} />

      {part === "overview" && (
        <OverviewPart
          token={token}
          prefix={prefix}
          setup={setup}
          canWrite={canWrite}
          onAdd={() => (setPart("providers"), setAdding(true))}
        />
      )}

      <fieldset disabled={!canWrite} className="min-w-0 space-y-6">
        {part === "providers" && (
          <ProvidersPart
            s={{ token, prefix, apply, setup, saved, adding, setAdding, providerNotice, setProviderNotice }}
          />
        )}

        {part === "tasks" && (
          <>
            <Card className="space-y-3">
              <div>
                <h3 className="font-semibold">{t("aiSetup.tasks.title")}</h3>
                <Explain text={t("aiSetup.tasks.hint", { max: MAX_ROUTE_MODELS })} className="mt-1 max-w-3xl" />
                <p className="mt-1 max-w-3xl text-xs text-slate-500">
                  {t("aiSetup.effort.taskHint")} {t("aiSetup.effort.hint")}
                </p>
              </div>
              {!setup.connections.length && (
                <p className="text-sm text-amber-700 dark:text-amber-300">{t("aiSetup.tasks.noProviders")}</p>
              )}
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <caption className="sr-only">{t("aiSetup.tasks.title")}</caption>
                  <TasksHead />
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {MAIN.map(row)}
                    {row("embeddings")}
                    {group(t("aiSetup.tasks.speech"))}
                    {SPEECH.map(row)}
                    {group(t("aiSetup.tasks.studio"))}
                    {STUDIO.map(row)}
                  </tbody>
                </table>
              </div>
              {needsDefault && (
                <p className="text-sm text-amber-700 dark:text-amber-300">{t("aiSetup.tasks.needsDefault")}</p>
              )}
              <div className="sticky bottom-0 -mx-5 -mb-5 flex flex-wrap items-center gap-3 rounded-b-2xl border-t border-slate-200 bg-white/95 px-5 py-3 backdrop-blur dark:border-slate-800 dark:bg-slate-900/95">
                <Button
                  type="button"
                  disabled={busy || !changed}
                  onClick={() => void saveRoutes()}
                  data-testid="ai-tasks-save"
                >
                  {busy ? t("aiSetup.saving") : t("aiSetup.save")}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  disabled={busy || !changed}
                  onClick={() => (setDraft(null), setEffortDraft(null), setError(null))}
                >
                  {t("aiSetup.tasks.discard")}
                </Button>
                {changed && <span className="text-xs text-slate-500">{t("aiSetup.tasks.unsaved")}</span>}
                <Done text={notice} />
                <ErrorText error={error} />
              </div>
            </Card>
            <SpeechLanguagesCard token={token} prefix={prefix} setup={setup} />
          </>
        )}
      </fieldset>
    </section>
  );
}
