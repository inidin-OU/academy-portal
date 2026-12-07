"use client";
/** Handing in work for a task and showing one hand-in: each keeps its own small form state. */
import { useState } from "react";
import type { CreativeReviewSummary, CreativeSubmission, CreativeTask, SubmitCreativeTask } from "@academy/contracts";
import { ReviewDialog } from "../project-forms";
import { Badge, Button, Field, Select, Textarea } from "@/components/ui";
import { useI18n } from "@/lib/i18n";
import { askConfirm } from "@/components/dialogs";
import { RichText } from "@/lib/i18n/rich-text";

/** Hands in one of the person's own versions with a reflection, after consent to share it with the reviewer. */
export function SubmissionForm({
  task,
  versions,
  disabled,
  submit,
  refresh,
}: {
  task: CreativeTask;
  versions: CreativeReviewSummary[];
  disabled: boolean;
  submit: (body: typeof SubmitCreativeTask._output) => Promise<void>;
  refresh: () => void;
}) {
  const { t } = useI18n(),
    [versionId, setVersion] = useState(""),
    [reflection, setReflection] = useState(""),
    [consent, setConsent] = useState(false),
    [requestId, setRequest] = useState(() => crypto.randomUUID());
  const change = () => setRequest(crypto.randomUUID());
  return (
    <form
      className="space-y-3 rounded-xl border border-slate-200 p-3 dark:border-slate-700"
      onSubmit={(e) => {
        e.preventDefault();
        if (!consent || !task.reviewerId) return;
        void submit({ requestId, versionId, reviewerId: task.reviewerId, reflection, shareWithReviewer: true });
      }}
    >
      <p className="text-sm text-slate-500">{t("creative.projects.submitHint")}</p>
      <Field label={t("creative.projects.ownVersion")}>
        <Select
          required
          disabled={disabled}
          value={versionId}
          onChange={(e) => {
            setVersion(e.target.value);
            change();
          }}
        >
          <option value="">{t("creative.reviews.select")}</option>
          {versions.map((v) => (
            <option key={v.id} value={v.id}>
              {v.title} · {t("creative.artifacts.version")} {v.number}
            </option>
          ))}
        </Select>
      </Field>
      {!versions.length && <p className="text-sm">{t("creative.projects.saveVersionFirst")}</p>}
      <Button type="button" variant="ghost" disabled={disabled} onClick={refresh}>
        {t("creative.projects.refreshVersions")}
      </Button>
      <Field label={t("creative.projects.reflection")}>
        <Textarea
          maxLength={10000}
          value={reflection}
          onChange={(e) => {
            setReflection(e.target.value);
            change();
          }}
          disabled={disabled}
        />
      </Field>
      <label className="flex items-start gap-2 text-sm">
        <input
          type="checkbox"
          required
          checked={consent}
          disabled={disabled}
          onChange={(e) => {
            setConsent(e.target.checked);
            change();
          }}
          className="mt-1"
        />
        <span>
          <RichText
            text={t("creative.projects.consent", { name: task.reviewerName ?? "" })}
            tags={{ reviewer: (s) => <strong>{s}</strong> }}
          />
        </span>
      </label>
      <Button disabled={disabled || !consent || !versionId}>{t("creative.projects.submit")}</Button>
    </form>
  );
}

/** One hand-in: its version, feedback, and the reviewer's and author's buttons. */
export function SubmissionCard({
  submission: s,
  disabled,
  author,
  onReview,
  withdraw,
  evaluate,
}: {
  submission: CreativeSubmission;
  disabled: boolean;
  author: boolean;
  onReview: (id: string) => void;
  withdraw: () => Promise<void>;
  evaluate: (decision: "accepted" | "revise", feedback: string) => Promise<void>;
}) {
  const { t, dateTime } = useI18n(),
    [reviewing, setReviewing] = useState(false);
  return (
    <article className="space-y-3 rounded-xl border border-slate-200 p-4 dark:border-slate-700">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm font-medium">
          {s.authorName ?? t("creative.artifacts.formerMember")} · {dateTime(s.submittedAt)}
        </span>
        <div className="flex gap-2">
          <Badge>{t(`creative.projects.status.${s.status}`)}</Badge>
          {s.late && <Badge tone="amber">{t("creative.projects.late")}</Badge>}
        </div>
      </div>
      <p className="text-xs text-slate-500">
        {t("creative.projects.reviewer")}: {s.reviewerName ?? t("creative.artifacts.formerMember")} ·{" "}
        {t("creative.projects.originalDue")}:{" "}
        {s.dueAtSubmission ? dateTime(s.dueAtSubmission) : t("creative.projects.noDue")}
      </p>
      <p className="whitespace-pre-wrap break-words text-sm">{s.reflection}</p>
      {s.versionAccessible && s.versionId ? (
        <Button variant="secondary" onClick={() => onReview(s.versionId!)}>
          {t("creative.projects.viewVersion")}: {s.versionTitle} · {s.versionNumber}
        </Button>
      ) : (
        <p className="text-sm text-slate-500">{t("creative.projects.accessRevoked")}</p>
      )}
      {s.feedback && (
        <div className="rounded-lg bg-slate-50 p-3 text-sm dark:bg-slate-800">
          <p className="font-medium">{t("creative.projects.review")}</p>
          <p className="whitespace-pre-wrap break-words">{s.feedback}</p>
        </div>
      )}
      {s.canReview && (
        <Button variant="secondary" disabled={disabled} onClick={() => setReviewing(true)}>
          {t("creative.projects.reviewSubmission")}
        </Button>
      )}
      {reviewing && <ReviewDialog submission={s} onClose={() => setReviewing(false)} evaluate={evaluate} />}
      {s.mine && author && s.status !== "withdrawn" && (
        <Button
          variant="ghost"
          disabled={disabled}
          onClick={async () => {
            if (await askConfirm(t("creative.projects.withdrawConfirm"))) void withdraw();
          }}
        >
          {t("creative.projects.withdraw")}
        </Button>
      )}
    </article>
  );
}
