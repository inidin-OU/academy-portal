import { z } from "zod";
import { EngagementKind } from "./age";

/** Rules and escalations (ADR 0053): a trigger, conditions on employment fields, and actions. */
export const ruleFields = ["department", "location", "jobTitle"] as const;
export type RuleField = (typeof ruleFields)[number];
export const ruleOperators = ["is", "is_not", "one_of", "contains", "empty", "not_empty"] as const;

export const RuleCondition = z
  .object({
    field: z.enum(ruleFields),
    op: z.enum(ruleOperators),
    values: z.array(z.string().trim().min(1).max(200)).max(50).default([]),
  })
  .strict()
  .refine((c) => c.op === "empty" || c.op === "not_empty" || c.values.length > 0, {
    message: "this condition needs a value",
    path: ["values"],
  });
export type RuleCondition = z.output<typeof RuleCondition>;
export const RuleConditions = z.array(RuleCondition).max(10).default([]);

/** Employment fields a change can trigger on. */
export const ruleChangeFields = ["department", "location", "jobTitle", "managerId"] as const;
export const RuleTrigger = z.discriminatedUnion("type", [
  z.object({ type: z.literal("person_new") }).strict(),
  z.object({ type: z.literal("field_changed"), field: z.enum(ruleChangeFields) }).strict(),
  z.object({ type: z.literal("round_overdue"), days: z.number().int().min(0).max(365) }).strict(),
  z.object({ type: z.literal("evidence_expiring"), days: z.number().int().min(1).max(365) }).strict(),
]);
export type RuleTrigger = z.infer<typeof RuleTrigger>;
export const ruleTriggerTypes = ["person_new", "field_changed", "round_overdue", "evidence_expiring"] as const;

export const ruleRecipients = ["person", "manager", "team_leads", "admins"] as const;
export const RuleAction = z.discriminatedUnion("type", [
  z.object({ type: z.literal("add_to_team"), teamId: z.uuid() }).strict(),
  z
    .object({
      type: z.literal("assign_course"),
      courseId: z.uuid(),
      dueDays: z.number().int().min(1).max(365).nullable().default(null),
    })
    .strict(),
  z.object({ type: z.literal("notify"), to: z.enum(ruleRecipients) }).strict(),
  /** Presets a person's status (ADR 0216) while none is set; the person sees it at the first sign-in. */
  z.object({ type: z.literal("set_status"), engagement: EngagementKind }).strict(),
]);
export type RuleAction = z.infer<typeof RuleAction>;
export const ruleActionTypes = ["add_to_team", "assign_course", "notify", "set_status"] as const;

export const SaveRuleRequest = z
  .object({
    name: z.string().trim().min(1).max(120),
    enabled: z.boolean().default(true),
    trigger: RuleTrigger,
    conditions: RuleConditions,
    actions: z.array(RuleAction).min(1).max(5),
  })
  .strict()
  .superRefine((r, ctx) => {
    // Rounds and evidence belong to people already in teams; adding them to teams would loop.
    if (
      (r.trigger.type === "round_overdue" || r.trigger.type === "evidence_expiring") &&
      r.actions.some((a) => a.type !== "notify")
    )
      ctx.addIssue({ code: "custom", message: "rounds and evidence only notify", path: ["actions"] });
  });
export type SaveRuleRequest = z.input<typeof SaveRuleRequest>;

/** The fixed escalation of ADR 0029 as the standard rule: its timing can change, and it can be off. */
export const EscalationSettings = z
  .object({
    enabled: z.boolean(),
    leadDays: z.number().int().min(1).max(90),
    lineDays: z.number().int().min(1).max(180),
  })
  .strict()
  .refine((v) => v.lineDays > v.leadDays, { message: "the line hears later than the leads", path: ["lineDays"] });
export type EscalationSettings = z.infer<typeof EscalationSettings>;

export interface RuleView {
  id: string;
  name: string;
  enabled: boolean;
  trigger: RuleTrigger;
  conditions: RuleCondition[];
  actions: RuleAction[];
  createdAt: string;
  updatedAt: string;
  lastRunAt: string | null;
  runs: number;
}
export interface RulePreview {
  /** People the rule would act on now. */
  people: number;
  /** For rounds and evidence: how many rounds. */
  subjects: number;
  sample: { id: string; name: string }[];
}
export interface RuleRunView {
  id: string;
  person: { id: string; name: string } | null;
  subject: string;
  outcome: "done" | "skipped" | "failed";
  details: { action: RuleAction["type"]; result: string }[];
  at: string;
}

/** Teams whose members follow conditions (team source `rule`). */
export const SaveRuleTeamRequest = z
  .object({
    name: z.string().trim().min(1).max(120),
    conditions: z.array(RuleCondition).min(1).max(10),
  })
  .strict();
export type SaveRuleTeamRequest = z.input<typeof SaveRuleTeamRequest>;
export interface RuleTeamView {
  id: string;
  name: string;
  conditions: RuleCondition[];
  members: number;
}

export interface RulesOverview {
  rules: RuleView[];
  escalation: EscalationSettings;
  teams: RuleTeamView[];
  options: {
    teams: { id: string; name: string; source: string }[];
    courses: { id: string; name: string; kind: "course" | "program" }[];
    values: Record<RuleField, string[]>;
  };
}
