"use client";
// Policies: learners confirm one in the lesson room (on the course's card, ADR 0598); trainers write them, see who did.

import { useCallback, useEffect, useState } from "react";
import type { PolicyAcknowledgementView, PolicyContent, PolicyOverview } from "@academy/contracts";
import { Badge, Button, ErrorText, Field, Input } from "@/components/ui";
import { CourseCard } from "@/components/course-look";
import { Fold } from "@/components/fold";
import { Markdown } from "@/components/markdown";
import { MarkdownEditor } from "@/components/markdown-editor";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";

/** A learner reads a policy and confirms its statement (ADR 0054). */
export function PolicyPanel({
  learningObjectId,
  content,
  onConfirmed,
}: {
  learningObjectId: string;
  content: PolicyContent;
  onConfirmed: () => void;
}) {
  const { session } = useAuth();
  const { t, dateTime } = useI18n();
  const errorText = useErrorText();
  const [history, setHistory] = useState<PolicyAcknowledgementView[] | null>(null);
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    if (!session) return;
    api.policies.mine(session.token, learningObjectId).then(
      (r) => setHistory(r.acknowledgements),
      (e) => setError(errorText(e)),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps -- load uses only session.token, which is listed; a new session object with the same token needs no new fetch
  }, [session?.token, learningObjectId, errorText]);
  useEffect(load, [load]);

  const current = history?.find((a) => a.current);
  async function confirm() {
    if (!session) return;
    setBusy(true);
    setError(null);
    try {
      await api.policies.acknowledge(session.token, learningObjectId);
      setChecked(false);
      load();
      onConfirmed();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <CourseCard className="space-y-4">
      <Markdown className="min-w-0 break-words">{content.text}</Markdown>
      {current ? (
        <p role="status" className="flex flex-wrap items-center gap-2 text-sm">
          <Badge tone="green">{t("learn.policy.confirmed")}</Badge>
          {t("learn.policy.confirmedAt", { date: dateTime(current.acknowledgedAt) })}
        </p>
      ) : (
        <div className="space-y-3 border-t border-course-line pt-4">
          {history && history.length > 0 && (
            <p className="text-sm text-amber-700 dark:text-amber-300">{t("learn.policy.changed")}</p>
          )}
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" className="mt-1" checked={checked} onChange={(e) => setChecked(e.target.checked)} />
            <span>{content.statement}</span>
          </label>
          <Button disabled={!checked || busy} onClick={() => void confirm()}>
            {t("learn.policy.confirm")}
          </Button>
        </div>
      )}
      {history && history.length > 0 && (
        <ul className="text-xs text-course-muted">
          {history.map((a) => (
            <li key={a.id}>
              {t("learn.policy.entry", { version: a.version ?? "–", date: dateTime(a.acknowledgedAt) })}
            </li>
          ))}
        </ul>
      )}
      <ErrorText error={error} />
    </CourseCard>
  );
}

/** Editor fields of a policy item: its text and the statement people confirm. */
export function PolicyEditor({ value, onChange }: { value: PolicyContent; onChange: (v: PolicyContent) => void }) {
  const { t } = useI18n();
  return (
    <div className="space-y-3">
      <Field label={t("author.policy.text")} hint={t("author.policy.textHint")}>
        <MarkdownEditor
          rows={14}
          maxLength={100_000}
          value={value.text}
          onChange={(text) => onChange({ ...value, text })}
        />
      </Field>
      <Field label={t("author.policy.statement")} hint={t("author.policy.statementHint")}>
        <Input
          maxLength={1000}
          value={value.statement}
          placeholder={t("author.policy.statementDefault")}
          onChange={(e) => onChange({ ...value, statement: e.target.value })}
        />
      </Field>
    </div>
  );
}

/** Who confirmed which version and who still has to, on the course's overview for its makers. */
export function PolicyAcknowledgements({ token, courseId }: { token: string; courseId: string }) {
  const { t, dateTime, date } = useI18n();
  const errorText = useErrorText();
  const [policies, setPolicies] = useState<PolicyOverview[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api.policies.overview(token, courseId).then(
      (r) => setPolicies(r.policies),
      (e) => setError(errorText(e)),
    );
  }, [token, courseId, errorText]);
  if (!policies?.length && !error) return null;
  const pending = policies?.reduce((n, p) => n + p.pending.length, 0) ?? 0;
  return (
    <Fold
      id="policies"
      title={t("author.editor.policiesTitle")}
      meta={t("author.policy.openSummary", { n: pending })}
      tone={pending > 0 ? "default" : "muted"}
    >
      {policies?.map((p) => {
        const current = p.acknowledgements.filter((a) => a.current);
        return (
          <div key={p.itemId} className="space-y-2 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold">{p.title}</span>
              <Badge tone="green">{t("author.policy.current", { n: current.length })}</Badge>
              {p.pending.length > 0 && (
                <Badge tone="amber">{t("author.policy.pending", { n: p.pending.length })}</Badge>
              )}
            </div>
            {p.pending.length > 0 && (
              <details>
                <summary className="cursor-pointer text-slate-600 dark:text-slate-400">
                  {t("author.policy.pendingList")}
                </summary>
                <ul className="mt-1 text-xs">
                  {p.pending.map((x) => (
                    <li key={x.id}>
                      {x.name} · {x.email} · {t("author.policy.due", { date: date(x.dueAt) })}
                    </li>
                  ))}
                </ul>
              </details>
            )}
            {p.acknowledgements.length > 0 && (
              <details>
                <summary className="cursor-pointer text-slate-600 dark:text-slate-400">
                  {t("author.policy.history")}
                </summary>
                <ul className="mt-1 text-xs">
                  {p.acknowledgements.map((a) => (
                    <li key={a.id}>
                      {a.person?.name ?? "–"} · {t("author.policy.version", { n: a.version ?? "–" })} ·{" "}
                      {dateTime(a.acknowledgedAt)}
                      {!a.current && <> · {t("author.policy.outdated")}</>}
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </div>
        );
      })}
      <ErrorText error={error} />
    </Fold>
  );
}
