"use client";
// The lab runner: running code in the sandbox, its output and tests, and a PHP project's web answers.
import { useCallback, useEffect, useRef, useState } from "react";
import { labLanguageNames, topics, type LabHttpResponse, type LabRun, type PublicLabContent } from "@academy/contracts";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useTopic } from "@/lib/realtime";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { CodeEditor } from "./collab/text-editor";
import { Badge, Button, Card, ErrorText, Field, Textarea } from "./ui";
import { Markdown } from "./markdown";

/** Output of one sandbox run: tests (for submissions), stdout and stderr. */
export function RunOutput({ run, by }: { run: LabRun; by?: string }) {
  const { t, number } = useI18n();
  const pending = run.status === "queued" || run.status === "running";
  return (
    <div
      className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 text-sm dark:border-slate-800 dark:bg-slate-900"
      data-testid="run-output"
      aria-live="polite"
    >
      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
        {by && <span>{t("learn.lab.runBy", { name: by })}</span>}
        {statusBadge(t, run, pending)}
        {run.durationMs !== null && <span>{t("learn.lab.ms", { ms: number(run.durationMs) })}</span>}
      </div>
      {run.tests.length > 0 && (
        <ul className="space-y-1" data-testid="test-results">
          {run.tests.map((test) => (
            <li key={test.name} className="flex gap-2">
              <span aria-hidden className={test.passed ? "text-emerald-600" : "text-red-600"}>
                {test.passed ? "✓" : "✗"}
              </span>
              <span className="min-w-0">
                <span className="font-mono text-xs break-words">{test.name}</span>
                <span className="sr-only"> {test.passed ? t("learn.lab.passed") : t("learn.lab.failed")}</span>
                {!test.passed && test.message && (
                  <span className="block whitespace-pre-wrap break-words text-xs text-slate-500">{test.message}</span>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
      {run.http.map((answer, i) => (
        <HttpAnswer key={i} answer={answer} />
      ))}
      {run.stdout && (
        <pre className="max-h-64 overflow-auto rounded-md bg-slate-950 p-3 font-mono text-xs whitespace-pre-wrap text-slate-100">
          {run.stdout}
        </pre>
      )}
      {run.stderr && (
        <pre className="max-h-64 overflow-auto rounded-md bg-red-50 p-3 font-mono text-xs whitespace-pre-wrap text-red-800 dark:bg-red-950 dark:text-red-200">
          {run.stderr}
        </pre>
      )}
      {!pending && !run.stdout && !run.stderr && run.tests.length === 0 && run.http.length === 0 && (
        <p className="text-xs text-slate-500">{t("learn.lab.noOutput")}</p>
      )}
    </div>
  );
}

/** The run's status: waiting or running, an error, the tests passed (or how many), or how the program ended. */
function statusBadge(t: ReturnType<typeof useI18n>["t"], run: LabRun, pending: boolean) {
  return pending ? (
    <Badge>{run.status === "queued" ? t("learn.lab.queued") : t("learn.lab.running")}</Badge>
  ) : run.status === "error" ? (
    <Badge tone="amber">{t("learn.lab.error")}</Badge>
  ) : run.mode === "submit" ? (
    <Badge tone={run.passed ? "green" : "amber"}>
      {run.passed
        ? t("learn.lab.allPassed")
        : t("learn.lab.somePassed", {
            passed: run.tests.filter((x) => x.passed).length,
            total: run.tests.length,
          })}
    </Badge>
  ) : (
    <Badge tone={run.exitCode === 0 ? "green" : "amber"}>
      {run.timedOut
        ? t("learn.lab.timedOut")
        : run.exitCode === 0
          ? t("learn.lab.ranOk")
          : t("learn.lab.ranWithError", { code: run.exitCode ?? "?" })}
    </Badge>
  );
}

/**
 * One answer of a PHP project's web server: status and type, the page as a browser shows it (in a
 * frame without scripts or access to this site), and its source.
 */
function HttpAnswer({ answer }: { answer: LabHttpResponse }) {
  const { t } = useI18n();
  const html = /html/i.test(answer.contentType);
  return (
    <div className="space-y-2" data-testid="http-answer">
      <p className="flex flex-wrap items-center gap-2 font-mono text-xs">
        <span>
          {answer.method} {answer.path}
        </span>
        <Badge tone={answer.status >= 200 && answer.status < 400 ? "green" : "amber"}>
          {answer.status || t("lab.http.noAnswer")}
        </Badge>
        {answer.contentType && <span className="text-slate-500">{answer.contentType}</span>}
        {answer.location && (
          <span className="text-slate-500">{t("lab.http.redirect", { location: answer.location })}</span>
        )}
      </p>
      {html && answer.body && (
        <iframe
          title={t("lab.http.pageTitle", { path: answer.path })}
          sandbox=""
          srcDoc={answer.body}
          className="h-80 w-full rounded-md border border-slate-200 bg-white dark:border-slate-700"
        />
      )}
      {answer.body && (
        <details open={!html}>
          <summary className="cursor-pointer text-xs text-slate-600 dark:text-slate-400">
            {t("lab.http.source")}
          </summary>
          <pre className="mt-1 max-h-64 overflow-auto rounded-md bg-slate-950 p-3 font-mono text-xs whitespace-pre-wrap text-slate-100">
            {answer.body}
          </pre>
        </details>
      )}
    </div>
  );
}

/** A coding lab: instructions, an editor with the learner's draft, run freely, submit for grading. */
export function LabRunner({
  learningObjectId,
  lab,
  onPassed,
}: {
  learningObjectId: string;
  lab: PublicLabContent;
  onPassed?: () => void;
}) {
  const { session } = useAuth();
  const { t } = useI18n();
  const errorText = useErrorText();
  const draftKey = `academy.lab.${learningObjectId}`;
  const [initial] = useState(() => {
    try {
      return localStorage.getItem(draftKey) ?? lab.starterCode;
    } catch {
      return lab.starterCode;
    }
  });
  const code = useRef(initial);
  const [stdin, setStdin] = useState("");
  const [run, setRun] = useState<LabRun | null>(null);
  const [error, setError] = useState<string | null>(null);

  const settle = useCallback(
    (r: LabRun) => {
      setRun((cur) => (cur && cur.id !== r.id ? cur : r));
      if (r.mode === "submit" && r.passed) onPassed?.();
    },
    [onPassed],
  );

  // Results are pushed to the learner's inbox; poll as a fallback in case the push is missed.
  useTopic(session ? topics.user(session.user.tenantId, session.user.id) : null, (d) => {
    const m = d as { kind?: string; run?: LabRun };
    if (m.kind === "lab.run" && m.run?.learningObjectId === learningObjectId) settle(m.run);
  });
  useEffect(() => {
    if (!session || !run || (run.status !== "queued" && run.status !== "running")) return;
    const t = setInterval(() => {
      api
        .labRun(session.token, run.id)
        .then((r) => r.run.status !== run.status && settle(r.run))
        .catch(() => {});
    }, 2000);
    return () => clearInterval(t);
  }, [session, run, settle]);

  async function start(mode: "run" | "submit") {
    if (!session) return;
    setError(null);
    try {
      setRun(
        (
          await api.runLab(
            session.token,
            learningObjectId,
            code.current,
            mode,
            mode === "run" && stdin ? stdin : undefined,
          )
        ).run,
      );
    } catch (e) {
      setError(errorText(e));
    }
  }

  const busy = run?.status === "queued" || run?.status === "running";
  return (
    <div className="space-y-4">
      {lab.instructions && (
        <Card>
          <Markdown mascot className="min-w-0 break-words text-slate-700 dark:text-slate-300">
            {lab.instructions}
          </Markdown>
          <p className="mt-3 text-xs text-slate-500">
            {labLanguageNames[lab.language]} · {t("learn.lab.hiddenChecks", { count: lab.testCount })} ·{" "}
            {t("learn.lab.timeLimit", { seconds: lab.timeoutMs / 1000 })}
          </p>
        </Card>
      )}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <CodeEditor
          language={lab.language}
          initial={initial}
          label={t("learn.lab.editor")}
          className="min-h-[18rem]"
          onChange={(text) => {
            code.current = text;
            try {
              localStorage.setItem(draftKey, text);
            } catch {
              /* storage blocked (private mode): not kept */
            }
          }}
        />
      </div>
      <details className="text-sm">
        <summary className="cursor-pointer text-slate-600 dark:text-slate-400">{t("learn.lab.stdin")}</summary>
        <div className="mt-2">
          <Field label={t("learn.lab.stdinLabel")} hint={t("learn.lab.stdinHint")}>
            <Textarea
              rows={3}
              value={stdin}
              onChange={(e) => setStdin(e.target.value)}
              className="font-mono"
              spellCheck={false}
            />
          </Field>
        </div>
      </details>
      <ErrorText error={error} />
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="secondary" disabled={busy} onClick={() => start("run")}>
          {t("learn.lab.run")}
        </Button>
        <Button disabled={busy} onClick={() => start("submit")}>
          {t("learn.lab.submit")}
        </Button>
      </div>
      {run && <RunOutput run={run} />}
    </div>
  );
}
