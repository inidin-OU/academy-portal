/** The fields and permissions the manage tools share. */
import { z } from "zod";

/**
 * People, administration and finances (ADR 0175). People and their profiles, teams and
 * the trainings they require, ESCO links of skills, reports and compliance; the HR connection, the
 * integrations and the Slack, Teams and Outlook apps; knowledge sources; the organisation's AI and
 * course factory; the plan, payments, vouchers and learners. Secrets of other systems (API keys,
 * client secrets, signing secrets, passwords) stay in the portal: those routes are excluded, and
 * tools of routes that take a secret alongside other settings leave the secret's field out.
 * Deleting, disconnecting and anything that costs money or AI budget asks first.
 */
export const id = (what: string) => z.uuid().describe(`${what} id`);
export const confirm = z.literal(true).describe("Must be true: this cannot be undone. Ask the user before setting it.");
export const paid = z
  .literal(true)
  .describe("Must be true: this costs money. Tell the user what it costs and ask before setting it.");
export const aiBudget = z
  .literal(true)
  .describe("Must be true: this spends the organisation's AI budget. Tell the user and ask before setting it.");
export const empty = z.object({});
export const admin = "manageOrg" as const;
export const finance = "manageFinance" as const;
export const hr = "manageHr" as const;
export const teach = "teach" as const;
export const learn = "learn" as const;
export const NO_SECRETS = "Keys and secrets are entered in the portal, never here.";

export const withId = (what: string) => z.object({ id: id(what) });
export const team = withId("Team");
