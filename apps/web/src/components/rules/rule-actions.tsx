"use client";
/** The rule window's actions: one row per action with the fields its type needs, up to five. */
import type { Dispatch, SetStateAction } from "react";
import {
  engagementKinds,
  ruleActionTypes,
  ruleRecipients,
  type EngagementKind,
  type RuleAction,
} from "@academy/contracts";
import { Button, Input, Select } from "@/components/ui";
import { useI18n } from "@/lib/i18n";
import { actionOf, onlyNotify, type Draft, type Options } from "./common";

export function RuleActions({
  draft,
  setDraft,
  options,
  setAction,
}: {
  draft: Draft;
  setDraft: Dispatch<SetStateAction<Draft | null>>;
  options: Options;
  setAction: (i: number, a: RuleAction) => void;
}) {
  const { t } = useI18n();
  return (
    <div className="space-y-2">
      <span className="text-sm font-medium">{t("rules.actionsTitle")}</span>
      {onlyNotify(draft.trigger) && <p className="text-xs text-slate-500">{t("rules.onlyNotify")}</p>}
      {draft.actions.map((a, i) => (
        <div key={i} className="flex flex-wrap items-center gap-2">
          <Select
            className="w-48"
            aria-label={t("rules.action")}
            value={a.type}
            onChange={(e) => setAction(i, actionOf(e.target.value as RuleAction["type"], options))}
          >
            {ruleActionTypes
              .filter((x) => !onlyNotify(draft.trigger) || x === "notify")
              .map((x) => (
                <option key={x} value={x}>
                  {t(`rules.actions.${x}`)}
                </option>
              ))}
          </Select>
          {a.type === "add_to_team" && (
            <Select
              className="min-w-0 flex-1"
              aria-label={t("rules.team")}
              value={a.teamId}
              onChange={(e) => setAction(i, { ...a, teamId: e.target.value })}
            >
              {options.teams
                .filter((x) => x.source === "manual")
                .map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name}
                  </option>
                ))}
            </Select>
          )}
          {a.type === "assign_course" && (
            <>
              <Select
                className="min-w-0 flex-1"
                aria-label={t("rules.course")}
                value={a.courseId}
                onChange={(e) => setAction(i, { ...a, courseId: e.target.value })}
              >
                {options.courses.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name}
                  </option>
                ))}
              </Select>
              <Input
                type="number"
                min={1}
                max={365}
                className="w-28"
                aria-label={t("rules.dueDays")}
                placeholder={t("rules.dueDays")}
                value={a.dueDays ?? ""}
                onChange={(e) =>
                  setAction(i, {
                    ...a,
                    dueDays: e.target.value ? Math.min(365, Math.max(1, Number(e.target.value))) : null,
                  })
                }
              />
            </>
          )}
          {a.type === "set_status" && (
            <Select
              className="min-w-0 flex-1"
              aria-label={t("age.rules.status")}
              value={a.engagement}
              onChange={(e) => setAction(i, { ...a, engagement: e.target.value as EngagementKind })}
            >
              {engagementKinds.map((x) => (
                <option key={x} value={x}>
                  {t(`age.engagement.${x}`)}
                </option>
              ))}
            </Select>
          )}
          {a.type === "notify" && (
            <Select
              className="w-56"
              aria-label={t("rules.recipient")}
              value={a.to}
              onChange={(e) => setAction(i, { ...a, to: e.target.value as (typeof ruleRecipients)[number] })}
            >
              {ruleRecipients.map((x) => (
                <option key={x} value={x}>
                  {t(`rules.recipients.${x}`)}
                </option>
              ))}
            </Select>
          )}
          {draft.actions.length > 1 && (
            <Button
              type="button"
              variant="ghost"
              aria-label={t("common.delete")}
              onClick={() => setDraft({ ...draft, actions: draft.actions.filter((_, j) => j !== i) })}
            >
              ✕
            </Button>
          )}
        </div>
      ))}
      {draft.actions.length < 5 && (
        <Button
          type="button"
          variant="ghost"
          onClick={() => setDraft({ ...draft, actions: [...draft.actions, actionOf("notify", options)] })}
        >
          {t("rules.addAction")}
        </Button>
      )}
    </div>
  );
}
