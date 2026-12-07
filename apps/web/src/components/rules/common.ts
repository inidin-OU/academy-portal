/** What the rules page's parts share: the draft shapes, the defaults per trigger and action, and the save body. */
import type { RuleAction, RuleCondition, RulesOverview, RuleTrigger, SaveRuleRequest } from "@academy/contracts";
import type { useFeedback } from "@/components/admin";

export type Options = RulesOverview["options"];
export type Draft = {
  name: string;
  enabled: boolean;
  trigger: RuleTrigger;
  conditions: RuleCondition[];
  actions: RuleAction[];
};
/** A team by conditions being written; `id` is null for a new one. */
export type TeamDraft = { id: string | null; name: string; conditions: RuleCondition[] };
/** The page's feedback runner, shared by its parts. */
export type Run = ReturnType<typeof useFeedback>["run"];

export const emptyRule = (): Draft => ({
  name: "",
  enabled: true,
  trigger: { type: "person_new" },
  conditions: [],
  actions: [{ type: "notify", to: "manager" }],
});
export const triggerOf = (type: RuleTrigger["type"]): RuleTrigger =>
  type === "field_changed"
    ? { type, field: "department" }
    : type === "round_overdue"
      ? { type, days: 7 }
      : type === "evidence_expiring"
        ? { type, days: 30 }
        : { type };
export const actionOf = (type: RuleAction["type"], options: Options): RuleAction =>
  type === "add_to_team"
    ? { type, teamId: options.teams.find((t) => t.source === "manual")?.id ?? "" }
    : type === "assign_course"
      ? { type, courseId: options.courses[0]?.id ?? "", dueDays: null }
      : type === "set_status"
        ? { type, engagement: "apprentice" }
        : { type: "notify", to: "manager" };
export const onlyNotify = (t: RuleTrigger) => t.type === "round_overdue" || t.type === "evidence_expiring";
export const needsValues = (op: RuleCondition["op"]) => op !== "empty" && op !== "not_empty";
/** What a draft saves (and previews) as: rounds and evidence keep only their notifications. */
export const ruleBody = (d: Draft): SaveRuleRequest => ({
  ...d,
  actions: onlyNotify(d.trigger) ? d.actions.filter((a) => a.type === "notify") : d.actions,
});
