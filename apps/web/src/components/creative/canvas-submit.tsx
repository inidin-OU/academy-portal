"use client";
import { useEffect, useRef, useState } from "react";
import type { CreativeProject, CreativeProjectDetail } from "@academy/contracts";
import { Button, ErrorText, Field, Input, Select, Textarea } from "@/components/ui";
import { api, ApiRequestError } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { RichText } from "@/lib/i18n/rich-text";

/**
 * Saves a fixed version of the canvas: all of it, or only `elementIds` (with what lies on a chosen
 * sheet). `ready` waits until the canvas has saved what was drawn and answers its revision; when
 * someone else changed the canvas meanwhile, the newer revision is taken (ADR 0111).
 */
export async function saveCanvasVersion(
  token: string,
  spaceId: string,
  artifactId: string,
  ready: () => Promise<number>,
  part?: { elementIds?: string[]; title?: string; label?: string },
) {
  const client = api.creative(token);
  let revision = await ready();
  for (let attempt = 0; ; attempt++) {
    try {
      return (await client.saveVersion(spaceId, artifactId, revision, part)).version;
    } catch (e) {
      if (attempt >= 2 || !(e instanceof ApiRequestError && e.code === "creative_conflict")) throw e;
      revision = (await client.artifact(spaceId, artifactId)).artifact.revision;
    }
  }
}

/**
 * "Assemble as a submission" (ADR 0111): the chosen parts of one's own canvas become a fixed
 * version, handed in for a task with a reflection. Only the named trainer gets to see it.
 */
export function SubmitFromCanvas({
  token,
  spaceId,
  artifactId,
  elementIds,
  title: proposed,
  ready,
  close,
  done,
}: {
  token: string;
  spaceId: string;
  artifactId: string;
  elementIds: string[];
  title: string;
  ready: () => Promise<number>;
  close: () => void;
  done: (message: string) => void;
}) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const client = api.creative(token);
  const [projects, setProjects] = useState<CreativeProject[] | null>(null),
    [project, setProject] = useState(""),
    [detail, setDetail] = useState<CreativeProjectDetail | null>(null);
  const [taskId, setTaskId] = useState(""),
    [title, setTitle] = useState(proposed),
    [reflection, setReflection] = useState(""),
    [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState<string | null>(null);
  const requestId = useRef(crypto.randomUUID());
  useEffect(() => {
    let live = true;
    void api
      .creative(token)
      .projects(spaceId)
      .then(
        (r) => {
          if (live) {
            const open = r.projects.filter((p) => !p.archived);
            setProjects(open);
            if (open.length === 1) setProject(open[0]!.id);
          }
        },
        (e) => {
          if (live) setError(errorText(e));
        },
      );
    return () => {
      live = false;
    };
  }, [token, spaceId, errorText]);
  useEffect(() => {
    let live = true;
    setDetail(null);
    setTaskId("");
    if (project)
      void api
        .creative(token)
        .project(spaceId, project)
        .then(
          (d) => {
            if (!live) return;
            setDetail(d);
            const open = d.tasks.filter((x) => !x.closed && x.reviewerAvailable && x.reviewerId);
            if (open.length === 1) setTaskId(open[0]!.id);
          },
          (e) => {
            if (live) setError(errorText(e));
          },
        );
    return () => {
      live = false;
    };
  }, [token, spaceId, project, errorText]);
  const tasks = detail?.tasks.filter((x) => !x.closed && x.reviewerAvailable && x.reviewerId) ?? [];
  const task = tasks.find((x) => x.id === taskId);
  const submit = async () => {
    if (!task?.reviewerId || !consent) return;
    setBusy(true);
    setError(null);
    try {
      const version = await saveCanvasVersion(token, spaceId, artifactId, ready, { elementIds, title });
      await client.submitCreativeTask(spaceId, project, task.id, {
        requestId: requestId.current,
        versionId: version.id,
        reviewerId: task.reviewerId,
        reflection,
        shareWithReviewer: true,
      });
      done(t("creative.canvasPreview.submitted", { task: task.title, name: task.reviewerName ?? "" }));
    } catch (e) {
      setError(errorText(e));
      requestId.current = crypto.randomUUID();
    } finally {
      setBusy(false);
    }
  };
  return (
    <div
      role="dialog"
      aria-label={t("creative.canvasPreview.submit")}
      className="absolute right-2 bottom-24 z-50 w-[min(26rem,calc(100%-1rem))] space-y-3 rounded-xl border border-slate-200 bg-white p-4 text-sm shadow-xl dark:border-slate-700 dark:bg-slate-950"
      onKeyDown={(e) => e.stopPropagation()}
      onPaste={(e) => e.stopPropagation()}
    >
      <div>
        <h3 className="font-semibold">{t("creative.canvasPreview.submit")}</h3>
        <p className="text-xs text-slate-500">{t("creative.canvasPreview.submitHint", { n: elementIds.length })}</p>
      </div>
      <ErrorText error={error} />
      {projects && !projects.length && <p className="text-slate-500">{t("creative.projects.empty")}</p>}
      {!!projects?.length && (
        <Field label={t("creative.artifacts.project")}>
          <Select value={project} disabled={busy} onChange={(e) => setProject(e.target.value)}>
            <option value="">{t("creative.projects.select")}</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title}
              </option>
            ))}
          </Select>
        </Field>
      )}
      {detail &&
        (tasks.length ? (
          <Field label={t("creative.canvasPreview.task")}>
            <Select value={taskId} disabled={busy} onChange={(e) => setTaskId(e.target.value)}>
              <option value="">{t("creative.canvasPreview.chooseTask")}</option>
              {tasks.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.title}
                </option>
              ))}
            </Select>
          </Field>
        ) : (
          <p className="text-slate-500">{t("creative.canvasPreview.noOpenTask")}</p>
        ))}
      <Field label={t("creative.canvasPreview.submissionTitle")}>
        <Input required maxLength={200} value={title} disabled={busy} onChange={(e) => setTitle(e.target.value)} />
      </Field>
      <Field label={t("creative.projects.reflection")}>
        <Textarea
          maxLength={10000}
          value={reflection}
          disabled={busy}
          onChange={(e) => setReflection(e.target.value)}
        />
      </Field>
      {task && (
        <label className="flex items-start gap-2">
          <input
            type="checkbox"
            className="mt-1"
            checked={consent}
            disabled={busy}
            onChange={(e) => setConsent(e.target.checked)}
          />
          <span>
            <RichText
              text={t("creative.projects.consent", { name: task.reviewerName ?? "" })}
              tags={{ reviewer: (s) => <strong>{s}</strong> }}
            />
          </span>
        </label>
      )}
      <div className="flex flex-wrap gap-2">
        <Button disabled={busy || !task || !consent || !title.trim()} onClick={() => void submit()}>
          {t("creative.projects.submit")}
        </Button>
        <Button variant="ghost" disabled={busy} onClick={close}>
          {t("creative.canvasPreview.cancel")}
        </Button>
      </div>
    </div>
  );
}
