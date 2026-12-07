"use client";
import { useCallback, useEffect, useState } from "react";
import type {
  RuleAction,
  RuleCondition,
  RulePreview,
  RuleRunView,
  RulesOverview,
  RuleTrigger,
  RuleView,
} from "@academy/contracts";
import { Card } from "@/components/ui";
import { useFeedback } from "@/components/admin";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { FormDialog } from "@/components/form-dialog";
import { PillTabs, useSubTab } from "@/components/tabs";
import { Explain } from "@/components/steps";
import { emptyRule, needsValues, type Draft, type TeamDraft } from "./rules/common";
import { EscalationCard } from "./rules/escalation-card";
import { RuleForm } from "./rules/rule-form";
import { RuleList } from "./rules/rule-list";
import { TeamForm, TeamList } from "./rules/teams";

/** The page's parts, one at a time (#rules/teams …). */
const RULE_PARTS = ["rules", "teams", "escalation"] as const;

/**
 * Rules and escalations (ADR 0053): triggers, conditions on employment fields, actions, preview and log.
 * The page's state lives here; its parts under ./rules render it.
 */
export function RulesPanel({ token }: { token: string }) {
  const { t } = useI18n();
  const { run, view } = useFeedback();
  const [data, setData] = useState<RulesOverview | null>(null);
  const [editing, setEditing] = useState<RuleView | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [preview, setPreview] = useState<RulePreview | null>(null);
  const [log, setLog] = useState<{ id: string; runs: RuleRunView[] } | null>(null);
  const [team, setTeam] = useState<TeamDraft | null>(null);
  // The page's topic is always "rules" here: for HR alone it is the only one (no hash), and a part's own name
  // ("teams") must not stand where the topic does (#teams would name the administrators' topic).
  const [part, setPart] = useSubTab(RULE_PARTS, "rules");

  const load = useCallback(async () => setData(await api.rules.overview(token)), [token]);
  useEffect(() => {
    void run(load);
  }, [run, load]);
  if (!data) return view;
  const options = data.options;
  const edit = (r: RuleView | null) => {
    setEditing(r);
    setDraft(
      r
        ? { name: r.name, enabled: r.enabled, trigger: r.trigger, conditions: r.conditions, actions: r.actions }
        : emptyRule(),
    );
    setPreview(null);
  };
  const setAction = (i: number, a: RuleAction) =>
    draft && setDraft({ ...draft, actions: draft.actions.map((x, j) => (j === i ? a : x)) });
  const describe = (r: { trigger: RuleTrigger }) =>
    r.trigger.type === "field_changed"
      ? t("rules.triggers.field_changed_of", { field: t(`rules.changeFields.${r.trigger.field}`) })
      : r.trigger.type === "round_overdue"
        ? t("rules.triggers.round_overdue_days", { n: r.trigger.days })
        : r.trigger.type === "evidence_expiring"
          ? t("rules.triggers.evidence_expiring_days", { n: r.trigger.days })
          : t("rules.triggers.person_new");
  const conditionText = (c: RuleCondition) =>
    `${t(`rules.fields.${c.field}`)} ${t(`rules.ops.${c.op}`)}${needsValues(c.op) ? ` ${c.values.join(", ")}` : ""}`;

  return (
    <Card className="space-y-6">
      <div>
        <h2 className="text-lg font-semibold">{t("rules.title")}</h2>
        <Explain text={t("rules.intro")} />
      </div>
      <PillTabs
        tabs={[
          { id: "rules" as const, label: t("rules.list"), count: data.rules.length },
          { id: "teams" as const, label: t("rules.teams.title"), count: data.teams.length },
          { id: "escalation" as const, label: t("rules.escalation.title") },
        ]}
        value={part}
        onChange={setPart}
        label={t("rules.title")}
      />
      {/* Messages show where the person works: in the open window, else on the page. */}
      {!draft && !team && view}
      {part === "escalation" && (
        <EscalationCard
          key={JSON.stringify(data.escalation)}
          token={token}
          value={data.escalation}
          onSaved={(escalation) => setData({ ...data, escalation })}
        />
      )}

      {part === "rules" && (
        <RuleList
          token={token}
          rules={data.rules}
          run={run}
          load={load}
          edit={edit}
          log={log}
          setLog={setLog}
          describe={describe}
          conditionText={conditionText}
        />
      )}

      <FormDialog
        open={!!draft}
        onClose={() => setDraft(null)}
        size="lg"
        title={t(editing ? "rules.editing" : "rules.new")}
      >
        {draft && (
          <RuleForm
            token={token}
            draft={draft}
            setDraft={setDraft}
            editing={editing}
            options={options}
            preview={preview}
            setPreview={setPreview}
            setAction={setAction}
            run={run}
            load={load}
            view={view}
          />
        )}
      </FormDialog>

      {part === "teams" && <TeamList teams={data.teams} setTeam={setTeam} conditionText={conditionText} />}
      <FormDialog open={!!team} onClose={() => setTeam(null)} title={t(team?.id ? "common.edit" : "rules.teams.new")}>
        {team && (
          <TeamForm token={token} team={team} setTeam={setTeam} options={options} run={run} load={load} view={view} />
        )}
      </FormDialog>
    </Card>
  );
}
