import type { DeliveryChannel } from "@academy/contracts";
import { withTenant, type Tx } from "../db/client.js";
import { sendSlackMessage, type PersonMessage, type SlackDeps } from "../slack/service.js";
import { sendTeamsActivity, teamsDeliveryReady } from "../msteams/service.js";

export type { PersonMessage };

/** The channels set up in an organisation: email always, Slack once installed, Teams once it may use the activity feed. */
export async function availableChannels(tx: Tx, tenantId: string): Promise<DeliveryChannel[]> {
  const [row] = await tx<
    { slack: boolean }[]
  >`select exists (select 1 from slack_installations where tenant_id = ${tenantId}) as slack`;
  return [
    "email",
    ...(row?.slack ? (["slack"] as const) : []),
    ...((await teamsDeliveryReady(tx, tenantId)) ? (["teams"] as const) : []),
  ];
}

/** The channel that applies to a person: their own choice, else the organisation's, and only one that is set up. */
export async function deliveryChannel(tx: Tx, tenantId: string, userId: string): Promise<DeliveryChannel> {
  const [row] = await tx<{ own: DeliveryChannel | null; fallback: DeliveryChannel | null }[]>`
    select (select channel from delivery_preferences where tenant_id = ${tenantId} and user_id = ${userId}) as own,
      (select default_channel from delivery_settings where tenant_id = ${tenantId}) as fallback`;
  const wanted = row?.own ?? row?.fallback ?? "email";
  return wanted !== "email" && (await availableChannels(tx, tenantId)).includes(wanted) ? wanted : "email";
}

/**
 * Tells one person something the way they want to hear it (ADR 0065). Returns the channel used,
 * or null when it is email: the caller then sends its own mail, as before. Meant for reminders,
 * escalations and notices that would otherwise go by email only.
 */
export async function deliverToPerson(
  deps: SlackDeps,
  tenantId: string,
  userId: string,
  msg: PersonMessage,
): Promise<"slack" | "teams" | null> {
  const channel = await withTenant(deps.sql, { tenantId }, (tx) => deliveryChannel(tx, tenantId, userId));
  try {
    if (channel === "slack") return (await sendSlackMessage(deps, tenantId, userId, msg)) ? "slack" : null;
    // Teams (ADR 0072): only for people who opened the app, so their Entra id is known.
    if (channel === "teams") return (await sendTeamsActivity(deps, tenantId, userId, msg)) ? "teams" : null;
  } catch {
    // A failing channel is no reason to stay silent: the caller mails.
  }
  return null;
}
