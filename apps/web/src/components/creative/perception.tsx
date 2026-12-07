"use client";
import { useCallback, useEffect, useState } from "react";
import type {
  CreativePerceptionDetail,
  CreativePerceptionSummary,
  CreateCreativePerception,
  AnswerCreativePerception,
} from "@academy/contracts";
import { Badge, Button, Card, ErrorText, Field, Input, Select, Textarea } from "@/components/ui";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
export function CreativePerception({
  token,
  spaceId,
  versionId,
  canCreate,
}: {
  token: string;
  spaceId: string;
  versionId: string;
  canCreate: boolean;
}) {
  const { t, dateTime, number } = useI18n(),
    errorText = useErrorText(),
    client = api.creative(token);
  const [tests, setTests] = useState<CreativePerceptionSummary[]>([]),
    [selected, setSelected] = useState<string | null>(null),
    [data, setData] = useState<CreativePerceptionDetail | null>(null);
  const [error, setError] = useState<string | null>(null),
    [busy, setBusy] = useState(false),
    [refresh, setRefresh] = useState(0),
    [createOpen, setCreateOpen] = useState(false),
    [createEpoch, setCreateEpoch] = useState(0);
  useEffect(() => {
    let active = true;
    void api
      .creative(token)
      .perceptionTests(spaceId, versionId)
      .then(
        (r) => {
          if (active) setTests(r.tests);
        },
        (e) => {
          if (active) setError(errorText(e));
        },
      );
    return () => {
      active = false;
    };
  }, [token, spaceId, versionId, refresh, errorText]);
  useEffect(() => {
    let active = true;
    setData(null);
    if (selected)
      void api
        .creative(token)
        .perceptionTest(spaceId, versionId, selected)
        .then(
          (d) => {
            if (active) setData(d);
          },
          (e) => {
            if (active) setError(errorText(e));
          },
        );
    return () => {
      active = false;
    };
  }, [token, spaceId, versionId, selected, refresh, errorText]);
  const run = useCallback(
    async (fn: () => Promise<void>) => {
      setBusy(true);
      setError(null);
      try {
        await fn();
      } catch (e) {
        setError(errorText(e));
      } finally {
        setBusy(false);
      }
    },
    [errorText],
  );
  const apply = (d: CreativePerceptionDetail) => {
    setData(d);
    setTests((list) => list.map((x) => (x.id === d.test.id ? d.test : x)));
  };
  return (
    <Card role="region" className="space-y-4" aria-label={t("creative.perception.title")}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold">{t("creative.perception.title")}</h3>
        <Button variant="ghost" disabled={busy} onClick={() => setRefresh((n) => n + 1)}>
          {t("creative.perception.reload")}
        </Button>
      </div>
      <p className="text-sm text-slate-500">{t("creative.perception.hint")}</p>
      <ErrorText error={error} />
      {canCreate && (
        <details open={createOpen} onToggle={(e) => setCreateOpen(e.currentTarget.open)}>
          <summary className="cursor-pointer text-sm font-medium">{t("creative.perception.create")}</summary>
          <div className="mt-3">
            <CreateTest
              key={createEpoch}
              disabled={busy}
              save={(body) =>
                run(async () => {
                  const d = await client.createPerceptionTest(spaceId, versionId, body);
                  setTests((list) => [d.test, ...list]);
                  setSelected(d.test.id);
                  setData(d);
                  setCreateOpen(false);
                  setCreateEpoch((n) => n + 1);
                })
              }
            />
          </div>
        </details>
      )}
      <Field label={t("creative.perception.select")}>
        <Select value={selected ?? ""} onChange={(e) => setSelected(e.target.value || null)}>
          <option value="">{t("creative.perception.select")}</option>
          {tests.map((test) => (
            <option key={test.id} value={test.id}>
              {test.title}
              {test.closed ? " · " + t("creative.projects.closed") : ""}
            </option>
          ))}
        </Select>
      </Field>
      {!tests.length && <p className="text-sm text-slate-500">{t("creative.perception.empty")}</p>}
      {data && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="font-semibold">{data.test.title}</h4>
            {data.test.closed && <Badge>{t("creative.projects.closed")}</Badge>}
            {data.test.mine && canCreate && (
              <Button
                variant="ghost"
                disabled={busy}
                onClick={() =>
                  void run(async () =>
                    apply(
                      await client.closePerceptionTest(
                        spaceId,
                        versionId,
                        data.test.id,
                        data.test.revision,
                        !data.test.closed,
                      ),
                    ),
                  )
                }
              >
                {t(data.test.closed ? "creative.reopen" : "creative.perception.close")}
              </Button>
            )}
          </div>
          {data.test.canRespond ? (
            <AnswerTest
              key={data.test.id}
              data={data}
              disabled={busy}
              send={(body) =>
                run(async () => apply(await client.answerPerceptionTest(spaceId, versionId, data.test.id, body)))
              }
            />
          ) : (
            <ol className="list-decimal space-y-2 pl-5 text-sm">
              {data.questions.map((q) => (
                <li key={q.id}>
                  {q.prompt}
                  {q.kind === "scale" ? " · " + t("creative.perception.scale") : ""}
                </li>
              ))}
            </ol>
          )}
          {data.intent === null ? (
            <p className="rounded-xl bg-slate-50 p-3 text-sm text-slate-500 dark:bg-slate-800">
              {t("creative.perception.hidden")}
            </p>
          ) : (
            <div className="rounded-xl border border-brand-200 bg-brand-50 p-4 dark:border-slate-700 dark:bg-slate-800">
              <h5 className="font-semibold">{t("creative.perception.intent")}</h5>
              <p className="mt-2 whitespace-pre-wrap break-words text-sm">{data.intent}</p>
              <p className="mt-2 text-xs text-slate-500">{t("creative.perception.compare")}</p>
            </div>
          )}
          {data.responses.length > 0 && (
            <div className="space-y-3">
              <h5 className="font-semibold">
                {t(data.test.mine ? "creative.perception.responses" : "creative.perception.yourResponse")}
              </h5>
              {data.test.mine &&
                data.questions
                  .filter((q) => q.kind === "scale")
                  .map((q) => {
                    const ratings = data.responses.flatMap((r) =>
                      r.answers
                        .filter((a) => a.questionId === q.id && typeof a.value === "number")
                        .map((a) => a.value as number),
                    );
                    return ratings.length > 0 ? (
                      <p key={q.id} className="text-sm">
                        {q.prompt}: {t("creative.perception.average")}{" "}
                        {number(ratings.reduce((a, b) => a + b, 0) / ratings.length, { maximumFractionDigits: 1 })}
                        /5 · {ratings.length} {t("creative.perception.responses")}
                      </p>
                    ) : null;
                  })}
              {data.responses.map((r) => (
                <article key={r.id} className="rounded-xl border border-slate-200 p-3 dark:border-slate-700">
                  <p className="text-xs text-slate-500">
                    {r.authorName ?? t("creative.artifacts.formerMember")} · {dateTime(r.createdAt)}
                  </p>
                  <dl className="mt-2 space-y-3">
                    {r.answers.map((a) => (
                      <div key={a.questionId}>
                        <dt className="text-sm font-medium">
                          {data.questions.find((q) => q.id === a.questionId)?.prompt}
                        </dt>
                        <dd className="whitespace-pre-wrap break-words text-sm">{a.value}</dd>
                      </div>
                    ))}
                  </dl>
                </article>
              ))}
            </div>
          )}
        </div>
      )}
    </Card>
  );
}
function CreateTest({
  disabled,
  save,
}: {
  disabled: boolean;
  save: (body: typeof CreateCreativePerception._output) => Promise<void>;
}) {
  const { t } = useI18n(),
    [title, setTitle] = useState(""),
    [intent, setIntent] = useState(""),
    [questions, setQuestions] = useState<{ prompt: string; kind: "text" | "scale" }[]>([{ prompt: "", kind: "text" }]);
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        void save({ title, intent, questions });
      }}
    >
      <Field label={t("creative.perception.name")}>
        <Input required maxLength={200} disabled={disabled} value={title} onChange={(e) => setTitle(e.target.value)} />
      </Field>
      {questions.map((q, i) => (
        <div key={i} className="space-y-2 rounded-lg border border-slate-200 p-3 dark:border-slate-700">
          <Field label={t("creative.perception.question") + " " + (i + 1)}>
            <Input
              required
              maxLength={500}
              disabled={disabled}
              value={q.prompt}
              onChange={(e) =>
                setQuestions((list) => list.map((q, j) => (i === j ? { ...q, prompt: e.target.value } : q)))
              }
            />
          </Field>
          <Field label={t("creative.perception.answerType")}>
            <Select
              disabled={disabled}
              value={q.kind}
              onChange={(e) =>
                setQuestions((list) =>
                  list.map((q, j) => (i === j ? { ...q, kind: e.target.value as "text" | "scale" } : q)),
                )
              }
            >
              <option value="text">{t("creative.perception.text")}</option>
              <option value="scale">{t("creative.perception.scale")}</option>
            </Select>
          </Field>
          {questions.length > 1 && (
            <Button
              type="button"
              variant="ghost"
              disabled={disabled}
              onClick={() => setQuestions((list) => list.filter((_, j) => i !== j))}
            >
              {t("creative.perception.removeQuestion")}
            </Button>
          )}
        </div>
      ))}
      <Button
        type="button"
        variant="ghost"
        disabled={disabled || questions.length >= 10}
        onClick={() => setQuestions((list) => [...list, { prompt: "", kind: "text" }])}
      >
        {t("creative.perception.addQuestion")}
      </Button>
      <Field label={t("creative.perception.intent")}>
        <Textarea
          required
          maxLength={5000}
          disabled={disabled}
          value={intent}
          onChange={(e) => setIntent(e.target.value)}
        />
      </Field>
      <p className="text-sm text-slate-500">{t("creative.perception.createHint")}</p>
      <Button disabled={disabled || !title.trim() || !intent.trim() || questions.some((q) => !q.prompt.trim())}>
        {t("creative.perception.create")}
      </Button>
    </form>
  );
}
function AnswerTest({
  data,
  disabled,
  send,
}: {
  data: CreativePerceptionDetail;
  disabled: boolean;
  send: (body: typeof AnswerCreativePerception._output) => Promise<void>;
}) {
  const { t } = useI18n(),
    [values, setValues] = useState<Record<string, string>>({});
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        void send({
          answers: data.questions.map((q) => ({
            questionId: q.id,
            value: q.kind === "scale" ? Number(values[q.id]) : (values[q.id] ?? ""),
          })),
        });
      }}
    >
      <p className="text-sm text-slate-500">{t("creative.perception.answerHint")}</p>
      {data.questions.map((q) => (
        <Field key={q.id} label={q.prompt}>
          {q.kind === "text" ? (
            <Textarea
              required
              maxLength={5000}
              disabled={disabled}
              value={values[q.id] ?? ""}
              onChange={(e) => setValues((v) => ({ ...v, [q.id]: e.target.value }))}
            />
          ) : (
            <Select
              required
              disabled={disabled}
              value={values[q.id] ?? ""}
              onChange={(e) => setValues((v) => ({ ...v, [q.id]: e.target.value }))}
            >
              <option value="">{t("creative.perception.choose")}</option>
              {[1, 2, 3, 4, 5].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </Select>
          )}
        </Field>
      ))}
      <Button disabled={disabled || data.questions.some((q) => !values[q.id]?.trim())}>
        {t("creative.perception.finish")}
      </Button>
    </form>
  );
}
