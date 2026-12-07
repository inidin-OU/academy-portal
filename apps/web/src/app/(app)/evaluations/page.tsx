"use client";

/**
 * The evaluations page: everyone answers the rounds they are invited to; those who teach also write forms,
 * open and close rounds and read the results. The state lives here, the tabs and windows in `_evaluations/`.
 */

import { useEffect, useState } from "react";
import type {
  EvaluationCampaignView,
  EvaluationFormView,
  EvaluationInvitation,
  EvaluationOptions,
  EvaluationQuestion,
  EvaluationResult,
} from "@academy/contracts";
import { api } from "@/lib/api";
import { can, useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useFeedback } from "@/components/admin";
import { askConfirm } from "@/components/dialogs";
import { SummaryList } from "@/components/summary-list";
import { TabBar, useTab } from "@/components/tabs";
import { Explain } from "@/components/steps";
import { comparedRounds, formVersions, type TargetKind } from "./_evaluations/common";
import { FormEditor } from "./_evaluations/form-editor";
import { FormList } from "./_evaluations/form-list";
import { Invitation } from "./_evaluations/invitation";
import { RoundDialog } from "./_evaluations/round-dialog";
import { RoundList } from "./_evaluations/round-list";
import { ResultsCompare, ResultsView } from "./_evaluations/results";

/** The page's parts (#answer, #forms, #rounds, #results); the last three for those who teach. */
const PARTS = ["answer", "forms", "rounds", "results"] as const;

/** The evaluations of the signed-in person's organisation; a platform account has none and sees nothing here. */
export default function EvaluationsPage() {
  const { session } = useAuth();
  return session && session.kind !== "account" ? (
    <Evaluations
      key={session.token}
      token={session.token}
      teaching={can(session.user, "teach") || can(session.user, "manageOrg")}
    />
  ) : null;
}
/** The page for one session: it loads and keeps everything its tabs and windows show and change. */
function Evaluations({ token, teaching }: { token: string; teaching: boolean }) {
  const { t } = useI18n();
  const { run, quiet, view } = useFeedback();
  const [invitations, setInvitations] = useState<EvaluationInvitation[] | null>(null);
  const [options, setOptions] = useState<EvaluationOptions | null>(null);
  const [campaigns, setCampaigns] = useState<EvaluationCampaignView[]>([]);
  const [editing, setEditing] = useState<EvaluationFormView | null>(null);
  const [title, setTitle] = useState("");
  const [questions, setQuestions] = useState<EvaluationQuestion[]>([{ id: "q1", kind: "scale", label: "" }]);
  const [versionId, setVersionId] = useState("");
  const [targetKind, setTargetKind] = useState<TargetKind>("course");
  const [targetId, setTargetId] = useState("");
  const [minimum, setMinimum] = useState(5);
  const [part, setPart] = useTab(PARTS);
  const [formOpen, setFormOpen] = useState(false);
  const [roundOpen, setRoundOpen] = useState(false);
  const [results, setResults] = useState<EvaluationResult[]>([]);
  const [compareVersion, setCompareVersion] = useState("");
  const [busy, setBusy] = useState(false);
  const reloadMine = async () => setInvitations((await api.evaluations.mine(token)).invitations);
  const reloadStaff = async () => {
    const [o, c] = await Promise.all([api.evaluations.options(token), api.evaluations.campaigns(token)]);
    setOptions(o);
    setCampaigns(c.campaigns);
  };
  useEffect(() => {
    let active = true;
    void quiet(async () => {
      const mine = await api.evaluations.mine(token);
      if (active) setInvitations(mine.invitations);
      if (teaching) {
        const [o, c] = await Promise.all([api.evaluations.options(token), api.evaluations.campaigns(token)]);
        if (active) {
          setOptions(o);
          setCampaigns(c.campaigns);
        }
      }
    });
    return () => {
      active = false;
    };
  }, [token, teaching, quiet]);
  const perform = (fn: () => Promise<string | void>) => {
    setBusy(true);
    void run(fn).finally(() => setBusy(false));
  };
  const reset = () => {
    setEditing(null);
    setTitle("");
    setQuestions([{ id: "q1", kind: "scale", label: "" }]);
    setFormOpen(false);
  };
  const revise = (form: EvaluationFormView) => {
    setEditing(form);
    setTitle(form.title);
    setQuestions(form.questions);
    setFormOpen(true);
  };
  const showResults = (list: EvaluationResult[]) => {
    setResults(list);
    setPart("results");
  };
  const parts = teaching ? PARTS : (["answer"] as const);
  const changeQuestion = (i: number, patch: Partial<EvaluationQuestion>) =>
    setQuestions(questions.map((q, j) => (j === i ? { ...q, ...patch } : q)));
  const versions = formVersions(campaigns);
  const saveForm = () =>
    perform(async () => {
      if (editing) await api.evaluations.revise(token, editing.id, editing.version, { title, questions });
      else await api.evaluations.forms(token, { title, questions });
      reset();
      await reloadStaff();
      return t("evaluations.saved");
    });
  const openRound = () =>
    perform(async () => {
      await api.evaluations.open(token, {
        formVersionId: versionId,
        minResponses: minimum,
        courseId: targetKind === "course" ? targetId : null,
        sessionId: targetKind === "session" ? targetId : null,
      });
      setRoundOpen(false);
      await reloadStaff();
      return t("evaluations.saved");
    });
  const roundResults = (c: EvaluationCampaignView) =>
    perform(async () => {
      showResults([await api.evaluations.results(token, c.id)]);
    });
  const closeRound = async (c: EvaluationCampaignView) => {
    if (
      !(await askConfirm(t("evaluations.closeWarning"), {
        confirm: t("evaluations.confirmClose"),
      }))
    )
      return;
    perform(async () => {
      await api.evaluations.close(token, c.id);
      await reloadStaff();
      showResults([await api.evaluations.results(token, c.id)]);
    });
  };
  const compare = () =>
    perform(async () => {
      setResults(
        await Promise.all(comparedRounds(campaigns, compareVersion).map((c) => api.evaluations.results(token, c.id))),
      );
    });
  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-semibold">{t("evaluations.title")}</h1>
        <Explain text={t("evaluations.intro")} className="mt-2" />
      </header>
      {parts.length > 1 && (
        <TabBar
          tabs={parts.map((id) => ({
            id,
            label:
              id === "answer"
                ? `${t("evaluations.mine")} (${invitations?.length ?? 0})`
                : id === "rounds"
                  ? `${t("evaluations.rounds")} (${campaigns.filter((c) => !c.closedAt).length})`
                  : t(`evaluations.${id}`),
          }))}
          value={part}
          onChange={setPart}
          label={t("evaluations.title")}
        />
      )}
      {!formOpen && !roundOpen && view}
      {(part === "answer" || !teaching) && (
        <section className="space-y-3">
          {invitations === null ? (
            <p>{t("common.loading")}</p>
          ) : (
            <SummaryList empty={t("evaluations.none")} label={t("evaluations.mine")}>
              {invitations.map((invitation) => (
                <Invitation key={invitation.id} invitation={invitation} token={token} done={reloadMine} />
              ))}
            </SummaryList>
          )}
        </section>
      )}
      {teaching && options && (
        <>
          {part === "forms" && (
            <FormList
              forms={options.forms}
              busy={busy}
              onCreate={() => (reset(), setFormOpen(true))}
              onRevise={revise}
            />
          )}
          {/* A form is written or revised in a large window. */}
          <FormEditor
            open={formOpen}
            editing={editing}
            title={title}
            questions={questions}
            busy={busy}
            view={view}
            setTitle={setTitle}
            setQuestions={setQuestions}
            changeQuestion={changeQuestion}
            onClose={reset}
            onSave={saveForm}
          />
          <RoundDialog
            open={roundOpen}
            options={options}
            versionId={versionId}
            targetKind={targetKind}
            targetId={targetId}
            minimum={minimum}
            busy={busy}
            view={view}
            setVersionId={setVersionId}
            setTargetKind={setTargetKind}
            setTargetId={setTargetId}
            setMinimum={setMinimum}
            onClose={() => setRoundOpen(false)}
            onOpen={openRound}
          />
          {part === "rounds" && (
            <RoundList
              campaigns={campaigns}
              busy={busy}
              onOpen={() => setRoundOpen(true)}
              onResults={roundResults}
              onClose={closeRound}
            />
          )}
          {part === "results" && (
            <ResultsCompare
              versions={versions}
              compareVersion={compareVersion}
              busy={busy}
              setCompareVersion={setCompareVersion}
              onCompare={compare}
            />
          )}
          {part === "results" && <ResultsView results={results} />}
        </>
      )}
    </div>
  );
}
