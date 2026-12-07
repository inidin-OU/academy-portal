"use client";
/** The teams part of the page: teams whose members follow conditions, and the window that writes one. */
import type { Dispatch, ReactNode, SetStateAction } from "react";
import type { RuleCondition, RuleTeamView } from "@academy/contracts";
import { Button, Field, Input } from "@/components/ui";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { Explain } from "@/components/steps";
import { ConditionsEditor } from "./conditions-editor";
import type { Options, Run, TeamDraft } from "./common";

export function TeamList({
  teams,
  setTeam,
  conditionText,
}: {
  teams: RuleTeamView[];
  setTeam: Dispatch<SetStateAction<TeamDraft | null>>;
  conditionText: (c: RuleCondition) => string;
}) {
  const { t, number } = useI18n();
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Explain text={t("rules.teams.intro")} className="max-w-2xl" />
        <Button
          variant="secondary"
          onClick={() => setTeam({ id: null, name: "", conditions: [{ field: "department", op: "is", values: [] }] })}
        >
          {t("rules.teams.new")}
        </Button>
      </div>
      <ul className="divide-y divide-slate-200 dark:divide-slate-800">
        {teams.map((x: RuleTeamView) => (
          <li key={x.id} className="flex flex-wrap items-center gap-2 py-2 text-sm">
            <span className="font-semibold">{x.name}</span>
            <span className="text-xs text-slate-500">
              {x.conditions.map(conditionText).join(" · ")} · {t("rules.teams.members", { n: number(x.members) })}
            </span>
            <Button variant="ghost" onClick={() => setTeam({ id: x.id, name: x.name, conditions: x.conditions })}>
              {t("common.edit")}
            </Button>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function TeamForm({
  token,
  team,
  setTeam,
  options,
  run,
  load,
  view,
}: {
  token: string;
  team: TeamDraft;
  setTeam: Dispatch<SetStateAction<TeamDraft | null>>;
  options: Options;
  run: Run;
  load: () => Promise<void>;
  view: ReactNode;
}) {
  const { t } = useI18n();
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        void run(async () => {
          const payload = { name: team.name, conditions: team.conditions };
          const saved = team.id
            ? await api.rules.updateTeam(token, team.id, payload)
            : await api.rules.createTeam(token, payload);
          setTeam(null);
          await load();
          return t("rules.teams.saved", { n: saved.team.members });
        });
      }}
    >
      {view}
      <Field label={t("rules.teams.name")}>
        <Input
          required
          maxLength={120}
          value={team.name}
          onChange={(e) => setTeam({ ...team, name: e.target.value })}
        />
      </Field>
      <ConditionsEditor
        value={team.conditions}
        options={options}
        onChange={(conditions) => setTeam({ ...team, conditions })}
      />
      <div className="flex gap-2">
        <Button type="submit" disabled={!team.conditions.length}>
          {t(team.id ? "common.save" : "common.create")}
        </Button>
        <Button type="button" variant="ghost" onClick={() => setTeam(null)}>
          {t("common.cancel")}
        </Button>
      </div>
    </form>
  );
}
