"use client";

import { Fold } from "@/components/fold";
import { MoreText } from "@/components/more-text";
import Link from "next/link";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { type AiProviderStatus, type AvatarJobView, type LibraryItem, type VideoProvider } from "@academy/contracts";
import { PROVIDER_NAMES } from "@/components/integration-settings";
import { Badge, Button, buttonClass, Card, ErrorText, Field, Input, Select } from "@/components/ui";
import { api } from "@/lib/api";
import { can, useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { Mode, SMALL, ACTIVE, confirmCost } from "./ai-avatars/common";
import { VideoForm } from "./ai-avatars/video-form";
import { TemplateForm } from "./ai-avatars/template-form";
import { AgentForm } from "./ai-avatars/agent-form";

export { confirmCost } from "./ai-avatars/common";
export { AvatarPicker, VoiceSelect } from "./ai-avatars/pickers";

function JobList({ jobs, onShowLibrary }: { jobs: AvatarJobView[]; onShowLibrary: () => void }) {
  const { t, dateTime } = useI18n();
  if (jobs.length === 0) return <p className="text-sm text-slate-500">{t("studio.ai.noJobs")}</p>;
  return (
    <ul className="divide-y divide-slate-200 dark:divide-slate-800">
      {jobs.map((j) => (
        <li key={j.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm">
          <span className="min-w-0 flex-1 font-medium break-words">{j.title}</span>
          <Badge>{PROVIDER_NAMES[j.provider]}</Badge>
          <Badge>{t(`studio.ai.kinds.${j.kind}`)}</Badge>
          <Badge tone={j.status === "done" ? "green" : j.status === "failed" ? "amber" : "brand"}>
            {t(`studio.ai.statuses.${j.status}`)}
          </Badge>
          <span className="text-xs text-slate-500">{dateTime(j.createdAt)}</span>
          {j.status === "done" && (
            <Button variant="ghost" className={SMALL} onClick={onShowLibrary}>
              {t("studio.ai.showInLibrary", { count: j.videoAssetIds.length })}
            </Button>
          )}
          {j.error && (
            <p className={`basis-full text-xs ${j.status === "failed" ? "text-red-600" : "text-slate-500"}`}>
              {j.error}
            </p>
          )}
        </li>
      ))}
    </ul>
  );
}

/** Connected providers for trainers; null while loading. */
function useProviders(): AiProviderStatus[] | null {
  const { session } = useAuth();
  const [providers, setProviders] = useState<AiProviderStatus[] | null>(null);
  useEffect(() => {
    if (session)
      api.aiProviders(session.token).then(
        (r) => setProviders(r.providers),
        () => setProviders([]),
      );
  }, [session]);
  return providers;
}

/** Studio → AI avatars: make videos with the organisation's HeyGen or Synthesia account. */
export function AiAvatars({ onShowLibrary, onImported }: { onShowLibrary: () => void; onImported: () => void }) {
  const { session } = useAuth();
  const { t, number } = useI18n();
  const providers = useProviders();
  const connected = useMemo(() => (providers ?? []).filter((p) => p.connected).map((p) => p.provider), [providers]);
  const [provider, setProvider] = useState<VideoProvider | null>(null);
  const [mode, setMode] = useState<Mode>("video");
  const [credits, setCredits] = useState<number | null>(null);
  const [jobs, setJobs] = useState<AvatarJobView[]>([]);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!provider && connected.length) setProvider(connected[0]!);
  }, [connected, provider]);
  useEffect(() => {
    setCredits(null);
    if (session && provider)
      api.aiCredits(session.token, provider).then(
        (r) => setCredits(r.remaining),
        () => {},
      );
    if (provider === "synthesia" && mode === "agent") setMode("video");
  }, [session, provider, mode]);

  // The job list refreshes itself while something is in progress.
  const active = jobs.some((j) => ACTIVE.has(j.status));
  const [doneCount, setDoneCount] = useState(0);
  useEffect(() => {
    if (!session) return;
    let stop = false;
    const load = () =>
      api.aiVideoJobs(session.token).then(
        (r) => {
          if (stop) return;
          setJobs(r.jobs);
          setDoneCount(r.jobs.filter((j) => j.status === "done").length);
        },
        () => {},
      );
    void load();
    if (!active) return () => void (stop = true);
    const id = setInterval(load, 10_000);
    return () => {
      stop = true;
      clearInterval(id);
    };
  }, [session, active]);
  useEffect(() => {
    if (doneCount) onImported();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- tells the parent only when the number of finished jobs changes; a new onImported from its render must not report again
  }, [doneCount]);

  if (!session || !providers) return null;
  if (!connected.length) {
    return (
      <Card className="space-y-2">
        <h2 className="font-semibold">{t("studio.ai.notConnectedTitle")}</h2>
        <p className="text-sm text-slate-500">{t("studio.ai.notConnected")}</p>
        {can(session.user, "manageOrg") ? (
          <Link href="/admin/integrations" className={buttonClass("secondary")}>
            {t("studio.ai.connectNow")}
          </Link>
        ) : (
          <p className="text-sm text-slate-500">{t("studio.ai.askAdmin")}</p>
        )}
      </Card>
    );
  }

  const created = (job: AvatarJobView) => {
    setJobs((all) => [job, ...all]);
    setNotice(t("studio.ai.started", { title: job.title }));
  };
  const modes: Mode[] = provider === "heygen" ? ["video", "template", "agent"] : ["video", "template"];
  return (
    <div className="space-y-6">
      <Card className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          {connected.map((p) => (
            <Button
              key={p}
              variant={p === provider ? "primary" : "secondary"}
              className={SMALL}
              onClick={() => setProvider(p)}
            >
              {PROVIDER_NAMES[p]}
            </Button>
          ))}
          <span className="mx-1 h-5 w-px bg-slate-200 dark:bg-slate-700" aria-hidden />
          {modes.map((m) => (
            <Button key={m} variant={m === mode ? "primary" : "ghost"} className={SMALL} onClick={() => setMode(m)}>
              {t(`studio.ai.modes.${m}`)}
            </Button>
          ))}
          {credits !== null && (
            <span className="ml-auto text-xs text-slate-500">
              {t("studio.ai.credits", { credits: number(credits) })}
            </span>
          )}
        </div>
        <MoreText className="text-xs text-slate-500" text={t("studio.ai.disclosure")} />
        {provider && mode === "video" && <VideoForm key={provider} provider={provider} onCreated={created} />}
        {provider && mode === "template" && <TemplateForm key={provider} provider={provider} onCreated={created} />}
        {provider === "heygen" && mode === "agent" && <AgentForm onCreated={created} />}
        {notice && (
          <p className="text-sm text-green-700 dark:text-green-400" role="status">
            {notice}
          </p>
        )}
      </Card>
      {/* The jobs fold below the form, open while one is under way. */}
      <Fold
        title={t("studio.ai.jobs")}
        count={jobs.length}
        defaultOpen={jobs.some((j) => j.status !== "done" && j.status !== "failed")}
      >
        <JobList jobs={jobs} onShowLibrary={onShowLibrary} />
      </Fold>
    </div>
  );
}

/** Library → Translate: a video re-voiced into other languages by HeyGen (translation) or Synthesia (dubbing). */
export function TranslateDialog({
  item,
  onDone,
  onCancel,
}: {
  item: LibraryItem;
  onDone: (job: AvatarJobView) => void;
  onCancel: () => void;
}) {
  const { session } = useAuth();
  const { t } = useI18n();
  const errorText = useErrorText();
  const providers = useProviders();
  const connected = (providers ?? []).filter((p) => p.connected).map((p) => p.provider);
  const [provider, setProvider] = useState<VideoProvider | null>(null);
  const [available, setAvailable] = useState<string[]>([]);
  const [filter, setFilter] = useState("");
  const [languages, setLanguages] = useState<string[]>([]);
  const [typed, setTyped] = useState("");
  const [precision, setPrecision] = useState(false);
  const [lipsync, setLipsync] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!provider && connected.length) setProvider(connected[0]!);
  }, [connected, provider]);
  useEffect(() => {
    if (session && provider === "heygen")
      api.aiTranslationLanguages(session.token).then(
        (r) => setAvailable(r.languages),
        () => setAvailable([]),
      );
  }, [session, provider]);

  const chosen =
    provider === "heygen" && available.length
      ? languages
      : typed
          .split(",")
          .map((l) => l.trim())
          .filter(Boolean);
  const minutes = item.durationMs ? (item.durationMs / 60_000) * Math.max(1, chosen.length) : null;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!session || !provider || !chosen.length || !(await confirmCost(t, provider, minutes))) return;
    setBusy(true);
    setError(null);
    try {
      const title = (item.title ?? item.originalFilename.replace(/\.[^.]+$/, "")).slice(0, 200);
      const { job } = await api.createAiVideoJob(
        session.token,
        provider === "heygen"
          ? {
              kind: "translation",
              provider,
              title,
              videoAssetId: item.id,
              languages: chosen.slice(0, 20),
              mode: precision ? "precision" : "speed",
            }
          : { kind: "dubbing", provider, title, videoAssetId: item.id, languages: chosen.slice(0, 20), lipsync },
      );
      onDone(job);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  if (!providers) return null;
  if (!connected.length) {
    return (
      <div className="space-y-2 rounded-xl border border-slate-200 p-3 text-sm dark:border-slate-700">
        <p>{t("studio.ai.notConnected")}</p>
        <Button variant="ghost" className={SMALL} onClick={onCancel}>
          {t("common.cancel")}
        </Button>
      </div>
    );
  }
  const shown = available.filter((l) => l.toLowerCase().includes(filter.trim().toLowerCase()));
  return (
    <form onSubmit={submit} className="space-y-3">
      <p className="text-sm font-medium">{t("studio.ai.translateTitle")}</p>
      {connected.length > 1 && (
        <Field label={t("studio.ai.provider")}>
          <Select value={provider ?? ""} onChange={(e) => setProvider(e.target.value as VideoProvider)}>
            {connected.map((p) => (
              <option key={p} value={p}>
                {PROVIDER_NAMES[p]}
              </option>
            ))}
          </Select>
        </Field>
      )}
      {provider === "heygen" && available.length ? (
        <div className="space-y-2">
          <Field label={t("studio.ai.targetLanguages")}>
            <Input
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder={t("studio.ai.searchLanguages")}
            />
          </Field>
          <ul className="grid max-h-48 grid-cols-2 gap-1 overflow-auto text-sm">
            {shown.map((l) => (
              <li key={l}>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={languages.includes(l)}
                    disabled={!languages.includes(l) && languages.length >= 20}
                    onChange={(e) =>
                      setLanguages((all) => (e.target.checked ? [...all, l] : all.filter((x) => x !== l)))
                    }
                  />
                  {l}
                </label>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <Field label={t("studio.ai.targetLanguages")} hint={t("studio.ai.targetLanguagesHint")}>
          <Input required value={typed} onChange={(e) => setTyped(e.target.value)} />
        </Field>
      )}
      {provider === "heygen" ? (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={precision} onChange={(e) => setPrecision(e.target.checked)} />
          {t("studio.ai.precision")}
        </label>
      ) : (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={lipsync} onChange={(e) => setLipsync(e.target.checked)} />
          {t("studio.ai.lipsync")}
        </label>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="secondary" className={SMALL} disabled={busy || !chosen.length}>
          {busy ? t("studio.ai.starting") : t("studio.ai.translateGo", { count: chosen.length })}
        </Button>
        <Button type="button" variant="ghost" className={SMALL} onClick={onCancel}>
          {t("common.cancel")}
        </Button>
      </div>
      <ErrorText error={error} />
    </form>
  );
}
