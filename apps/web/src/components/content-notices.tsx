"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import type { DecisionGround, MyNoticeView, NoticeDecision, OrganisationNoticeView } from "@academy/contracts";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { FormDialog } from "@/components/form-dialog";
import { Fold, Folds } from "@/components/fold";
import { ListToolbar } from "@/components/summary-list";
import { Badge, Button, Card, ErrorText, Field, Input, Select, Textarea } from "@/components/ui";

/*
 * Notices about content (ADR 0332): a person's own reports (Help → My reports) and the
 * organisation's reports about its content, which its administrators decide (Manage → Reported
 * content) until the platform's team takes over.
 */

/** Help → My reports: what the person reported and how each stands. */
export function MyNotices({ token }: { token: string }) {
  const { t, date } = useI18n();
  const errorText = useErrorText();
  const [notices, setNotices] = useState<MyNoticeView[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api.contentNotices.mine(token).then(
      (r) => setNotices(r.notices),
      (e) => setError(errorText(e)),
    );
  }, [token, errorText]);
  if (error) return <ErrorText error={error} />;
  if (!notices) return <p className="text-sm text-slate-500">{t("common.loading")}</p>;
  return (
    <div className="space-y-3">
      <p className="max-w-2xl text-sm text-slate-600 dark:text-slate-400">{t("notices.mine.intro")}</p>
      {notices.length === 0 && (
        <Card>
          <p className="text-sm text-slate-500">{t("notices.mine.empty")}</p>
        </Card>
      )}
      <ul className="space-y-2">
        {notices.map((n) => (
          <li key={n.id}>
            <Card className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="font-medium break-words">
                  #{n.ref} · {t(`notices.kinds.${n.kind}`)}
                  {n.itemLabel ? `: ${n.itemLabel}` : ""}
                </p>
                <p className="text-sm text-slate-500">
                  {t(`notices.categories.${n.category}`)} · {t("notices.mine.receivedOn", { date: date(n.receivedAt) })}
                </p>
              </div>
              {n.status === "open" ? (
                <Badge tone="amber">{t("notices.mine.open")}</Badge>
              ) : (
                <div className="text-right">
                  <Badge tone="green">
                    {n.decision ? t(`notices.decided.${n.decision}`) : t("notices.admin.decided")}
                  </Badge>
                  {n.decidedAt && (
                    <p className="mt-1 text-xs text-slate-500">
                      {t("notices.mine.decidedOn", { date: date(n.decidedAt) })}
                    </p>
                  )}
                </div>
              )}
            </Card>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Manage → Reported content: the reports about the organisation's content, decided here until the deadline. */
export function OrganisationNotices({ token }: { token: string }) {
  const { t, date } = useI18n();
  const errorText = useErrorText();
  const [data, setData] = useState<{ notices: OrganisationNoticeView[]; days: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [state, setState] = useState<"all" | "open" | "decided">("all");
  const load = useCallback(
    () => api.contentNotices.organisation(token).then(setData, (e) => setError(errorText(e))),
    [token, errorText],
  );
  useEffect(() => {
    void load();
  }, [load]);
  if (error) return <ErrorText error={error} />;
  if (!data) return <p className="text-sm text-slate-500">{t("common.loading")}</p>;
  const shown = data.notices.filter((n) => state === "all" || (state === "decided") === (n.status === "decided"));
  return (
    <div className="space-y-4">
      <p className="max-w-3xl text-sm text-slate-600 dark:text-slate-400">
        {t("notices.admin.intro", { days: data.days })}
      </p>
      {data.notices.length === 0 && (
        <Card>
          <p className="text-sm text-slate-500">{t("notices.admin.empty")}</p>
        </Card>
      )}
      {data.notices.length > 0 && (
        <ListToolbar
          count={data.notices.length}
          shown={shown.length}
          filters={
            <Select
              value={state}
              onChange={(e) => setState(e.target.value as typeof state)}
              aria-label={t("notices.admin.filter")}
              className="!w-auto"
              data-testid="notices-filter"
            >
              <option value="all">{t("notices.admin.filterAll")}</option>
              <option value="open">{t("notices.admin.open")}</option>
              <option value="decided">{t("notices.admin.decided")}</option>
            </Select>
          }
        />
      )}
      {data.notices.length > 0 && shown.length === 0 && (
        <p className="text-sm text-slate-500">{t("notices.admin.filterNone")}</p>
      )}
      <Folds>
        {shown.map((n) => (
          <Fold
            key={n.id}
            id={`notice-${n.id}`}
            defaultOpen={n.status === "open" && n.handler !== "platform"}
            title={`#${n.ref} · ${t(`notices.kinds.${n.kind}`)}${n.itemLabel ? `: ${n.itemLabel}` : ""}`}
            meta={`${t("notices.admin.reported")} ${t(`notices.categories.${n.category}`)} · ${date(n.receivedAt)}${n.source === "email" ? ` · ${t("notices.admin.viaEmail")}` : ""}`}
            aside={
              <>
                {n.status === "decided" ? (
                  <Badge tone="green">{t("notices.admin.decided")}</Badge>
                ) : n.handler === "platform" ? (
                  <Badge>{t("notices.admin.escalated")}</Badge>
                ) : (
                  <Badge tone="amber">{t("notices.admin.due", { date: date(n.dueAt) })}</Badge>
                )}
                {n.ground === "illegal" && <Badge>{t("notices.grounds.illegal")}</Badge>}
              </>
            }
          >
            <div className="text-sm">
              <p className="font-medium">{t("notices.admin.explanation")}</p>
              <p className="whitespace-pre-wrap break-words text-slate-700 dark:text-slate-300">{n.explanation}</p>
            </div>
            {n.excerpt && (
              <div className="text-sm">
                <p className="font-medium">{t("notices.admin.excerpt")}</p>
                <blockquote className="border-l-4 border-slate-200 pl-3 whitespace-pre-wrap break-words text-slate-600 dark:border-slate-700 dark:text-slate-400">
                  {n.excerpt.slice(0, 2000)}
                </blockquote>
              </div>
            )}
            {n.link && n.link.startsWith("/") && (
              <Link href={n.link} className="text-sm font-medium text-brand-600 hover:underline">
                {t("notices.admin.open_item")}
              </Link>
            )}
            {n.decisions.length > 0 && (
              <div className="text-sm">
                <p className="font-medium">{t("notices.admin.history")}</p>
                <ul className="space-y-1">
                  {n.decisions.map((d, i) => (
                    <li key={i} className="text-slate-600 dark:text-slate-400">
                      {date(d.createdAt)} · {t(`notices.decided.${d.decision}`)} {t(`notices.admin.by.${d.decidedBy}`)}:{" "}
                      {d.facts}
                      {d.rule ? ` (${d.rule})` : ""}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {n.status === "open" &&
              (n.allowed.length > 0 ? (
                <DecideForm token={token} notice={n} onDone={() => void load()} />
              ) : (
                <p className="text-sm text-slate-500">{t("notices.admin.noneAllowed")}</p>
              ))}
          </Fold>
        ))}
      </Folds>
    </div>
  );
}

function DecideForm({ token, notice, onDone }: { token: string; notice: OrganisationNoticeView; onDone: () => void }) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const [open, setOpen] = useState(false);
  const [decision, setDecision] = useState<NoticeDecision>(notice.allowed[notice.allowed.length - 1]!);
  const [facts, setFacts] = useState("");
  const [ground, setGround] = useState<DecisionGround>("terms");
  const [rule, setRule] = useState("");
  const [automated, setAutomated] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const measure = decision !== "no_action";
  const ready = facts.trim().length >= 10 && (!measure || rule.trim().length >= 3) && !busy;
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.contentNotices.decide(token, notice.id, {
        decision,
        facts: facts.trim(),
        ground: measure ? ground : null,
        rule: rule.trim(),
        automated,
      });
      onDone();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)}>
        {t("notices.admin.decide")}
      </Button>
      <FormDialog
        open={open}
        onClose={() => setOpen(false)}
        size="lg"
        title={`${t("notices.admin.decide")} · #${notice.ref}`}
        dirty={!!facts.trim()}
      >
        <form className="space-y-3" onSubmit={(e) => (e.preventDefault(), void save())}>
          <Field label={t("notices.admin.decision")}>
            <Select value={decision} onChange={(e) => setDecision(e.target.value as NoticeDecision)}>
              {notice.allowed.map((d) => (
                <option key={d} value={d}>
                  {t(`notices.decisions.${d}`)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t("notices.admin.facts")} hint={t("notices.admin.factsHint")}>
            <Textarea
              required
              minLength={10}
              maxLength={3000}
              rows={3}
              value={facts}
              onChange={(e) => setFacts(e.target.value)}
            />
          </Field>
          {measure && (
            <div className="flex flex-wrap gap-3">
              <Field label={t("notices.admin.groundLabel")}>
                <Select value={ground} onChange={(e) => setGround(e.target.value as DecisionGround)}>
                  <option value="terms">{t("notices.admin.groundTerms")}</option>
                  <option value="law">{t("notices.admin.groundLaw")}</option>
                </Select>
              </Field>
              <Field label={t("notices.admin.rule")} hint={t("notices.admin.ruleHint")}>
                <Input required minLength={3} maxLength={500} value={rule} onChange={(e) => setRule(e.target.value)} />
              </Field>
            </div>
          )}
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={automated} onChange={(e) => setAutomated(e.target.checked)} />
            {t("notices.admin.automated")}
          </label>
          <ErrorText error={error} />
          <div className="flex gap-2">
            <Button disabled={!ready}>{t("notices.admin.save")}</Button>
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
              {t("notices.cancel")}
            </Button>
          </div>
        </form>
      </FormDialog>
    </>
  );
}
