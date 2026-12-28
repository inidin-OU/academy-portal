/** The Slack app's work: installations, members, direct-message answers and the Home tab. */

import type { FastifyInstance } from "fastify";
import { answer, botWord, markdown } from "../bot/ask.js";
import { textLocale, type Locale, type MyTraining, type TextLocale } from "@academy/contracts";
import type { Config } from "../config.js";
import type { Keyring } from "../crypto/keyring.js";
import type { PlatformKms } from "../crypto/kms.js";
import { withTenant, type Sql, type Tx } from "../db/client.js";
import { ProviderError } from "../integrations/http.js";
import { trainingsForPeople } from "../modules/teams/management.js";
import { memberZoneSql } from "../time/deadlines.js";
import { slackCall } from "./api.js";
import { warnIgnored } from "../logging/ignored.js";

/** The sealed field of an installation's bot token. */
export const F_SLACK_TOKEN = "slack_installations.bot_token";
/** What the Slack app's work needs: the database, keys and the configuration. */
export interface SlackDeps {
  sql: Sql;
  keyring: Keyring;
  kms: PlatformKms;
  config: Config;
}

/** The platform's Slack app, when platform administrators set it up. Only the owner connection reads it. */
export async function platformSlack(
  sql: Sql,
  kms: PlatformKms,
): Promise<{ clientId: string; clientSecret: string; signingSecret: string; updatedAt: Date } | null> {
  const [row] = await sql<
    { clientId: string; clientSecret: Buffer; signingSecret: Buffer; updatedAt: Date }[]
  >`select client_id, client_secret, signing_secret, updated_at from platform_slack`;
  return row
    ? {
        clientId: row.clientId,
        clientSecret: kms.openSecret(row.clientSecret),
        signingSecret: kms.openSecret(row.signingSecret),
        updatedAt: row.updatedAt,
      }
    : null;
}

/** The organisation's Slack installation with its token opened; null when there is none. */
export async function installation(
  tx: Tx,
  keyring: Keyring,
  tenantId: string,
): Promise<{ teamId: string; teamName: string; botUserId: string; token: string; installedAt: Date } | null> {
  const [row] = await tx<
    { teamId: string; teamName: string; botUserId: string; botToken: unknown; installedAt: Date }[]
  >`
    select team_id, team_name, bot_user_id, bot_token, installed_at from slack_installations where tenant_id = ${tenantId}`;
  if (!row) return null;
  return {
    ...row,
    token: (await keyring.openJson<{ token: string }>(tx, tenantId, F_SLACK_TOKEN, row.botToken)).token,
  };
}

/** Removes an installation and what it knew about people (uninstalled, revoked, or disconnected here). */
export async function forgetInstallation(tx: Tx, tenantId: string): Promise<void> {
  await tx`delete from slack_members where tenant_id = ${tenantId}`;
  await tx`delete from slack_installations where tenant_id = ${tenantId}`;
}

/** The person's Slack user, found by their email address (and kept); null when the workspace has no such member. */
async function slackIdFor(deps: SlackDeps, tenantId: string, token: string, userId: string): Promise<string | null> {
  return withTenant(deps.sql, { tenantId }, async (tx) => {
    const [known] = await tx<
      { slackUserId: string }[]
    >`select slack_user_id from slack_members where tenant_id = ${tenantId} and user_id = ${userId}`;
    if (known) return known.slackUserId;
    const [person] = await tx<
      { email: string }[]
    >`select email from users where id = ${userId} and not external and erased_at is null and suspended_at is null`;
    if (!person) return null;
    try {
      const r = await slackCall<{ user?: { id?: string; deleted?: boolean; is_bot?: boolean } }>(
        deps.config.slack,
        "users.lookupByEmail",
        token,
        { email: person.email },
        true,
      );
      const id = r.user && !r.user.deleted && !r.user.is_bot ? (r.user.id ?? null) : null;
      if (id)
        await tx`insert into slack_members (tenant_id, user_id, slack_user_id) values (${tenantId}, ${userId}, ${id})
        on conflict (tenant_id, user_id) do update set slack_user_id = excluded.slack_user_id, matched_at = now()`;
      return id;
    } catch (err) {
      if (err instanceof ProviderError && err.message === "users_not_found") return null;
      throw err;
    }
  });
}

/** A direct message to one person: a title line, the text and a link. */
export interface PersonMessage {
  /** One line, also the notification's preview. */
  title: string;
  text: string;
  link?: { url: string; label: string };
}

/**
 * A direct message from the app to one person (ADR 0065). False when the organisation has no
 * installation or the workspace has no member with the person's address: then the caller mails.
 */
export async function sendSlackMessage(
  deps: SlackDeps,
  tenantId: string,
  userId: string,
  msg: PersonMessage,
): Promise<boolean> {
  const install = await withTenant(deps.sql, { tenantId }, (tx) => installation(tx, deps.keyring, tenantId));
  if (!install) return false;
  let channel = await slackIdFor(deps, tenantId, install.token, userId);
  if (!channel) return false;
  const blocks = [
    { type: "section", text: { type: "mrkdwn", text: `*${escape(msg.title)}*\n${escape(msg.text)}` } },
    ...(msg.link
      ? [
          {
            type: "actions",
            elements: [
              {
                type: "button",
                text: { type: "plain_text", text: msg.link.label.slice(0, 75) },
                url: msg.link.url,
                style: "primary",
              },
            ],
          },
        ]
      : []),
  ];
  try {
    await slackCall(deps.config.slack, "chat.postMessage", install.token, {
      channel,
      text: msg.title,
      blocks,
      unfurl_links: false,
    });
  } catch (err) {
    // A member who left the workspace: forget the match, ask Slack once more.
    if (
      !(err instanceof ProviderError) ||
      !["channel_not_found", "user_not_found", "cannot_dm_bot"].includes(err.message)
    )
      throw err;
    await withTenant(
      deps.sql,
      { tenantId },
      (tx) => tx`delete from slack_members where tenant_id = ${tenantId} and user_id = ${userId}`,
    );
    channel = await slackIdFor(deps, tenantId, install.token, userId);
    if (!channel) return false;
    await slackCall(deps.config.slack, "chat.postMessage", install.token, {
      channel,
      text: msg.title,
      blocks,
      unfurl_links: false,
    });
  }
  return true;
}
/** Slack's mrkdwn treats &, < and > specially. */
const escape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const homeWords = {
  en: {
    title: "My trainings",
    none: "No required trainings right now.",
    open: "Open course",
    due: "due",
    valid: "valid until",
    unknown: "Your Slack address isn't an account of this organisation in the academy.",
    states: { done: "Done", open: "Open", overdue: "Overdue" },
    all: "Open the academy",
  },
  de: {
    title: "Meine Schulungen",
    none: "Gerade keine Pflichtschulungen.",
    open: "Kurs öffnen",
    due: "fällig",
    valid: "gültig bis",
    unknown: "Ihre Slack-Adresse ist kein Konto dieser Organisation in der Akademie.",
    states: { done: "Erledigt", open: "Offen", overdue: "Überfällig" },
    all: "Akademie öffnen",
  },
  fr: {
    title: "Mes formations",
    none: "Aucune formation obligatoire pour le moment.",
    open: "Ouvrir la formation",
    due: "échéance",
    valid: "valable jusqu’au",
    unknown: "Votre adresse Slack ne correspond à aucun compte de cette organisation dans l’académie.",
    states: { done: "Terminé", open: "En cours", overdue: "En retard" },
    all: "Ouvrir l’académie",
  },
  es: {
    title: "Mis formaciones",
    none: "Ninguna formación obligatoria por ahora.",
    open: "Abrir curso",
    due: "vence",
    valid: "válido hasta",
    unknown: "Su dirección de Slack no es una cuenta de esta organización en la academia.",
    states: { done: "Hecho", open: "Pendiente", overdue: "Vencido" },
    all: "Abrir la academia",
  },
  it: {
    title: "Le mie formazioni",
    none: "Nessuna formazione obbligatoria al momento.",
    open: "Apri corso",
    due: "scadenza",
    valid: "valido fino al",
    unknown: "Il Suo indirizzo Slack non è un account di questa organizzazione nell’accademia.",
    states: { done: "Fatto", open: "Aperto", overdue: "Scaduto" },
    all: "Apri l’accademia",
  },
  et: {
    title: "Minu koolitused",
    none: "Praegu pole kohustuslikke koolitusi.",
    open: "Ava kursus",
    due: "tähtaeg",
    valid: "kehtib kuni",
    unknown: "Teie Slacki aadress ei kuulu ühelegi selle organisatsiooni kontole Academys.",
    states: { done: "Lõpetatud", open: "Täitmata", overdue: "Tähtaeg ületatud" },
    all: "Ava Academy",
  },
} satisfies Record<TextLocale, object>;

/**
 * The organisation's member behind a Slack user: the one matched before, or the one with the
 * address Slack gives for them (users:read.email), then kept.
 */
export async function memberOf(
  deps: SlackDeps,
  tx: Tx,
  tenantId: string,
  token: string,
  slackUserId: string,
): Promise<{ id: string; locale: Locale | null } | null> {
  const [known] = await tx<
    { id: string; locale: Locale | null }[]
  >`select u.id, u.locale from slack_members m join users u on u.id = m.user_id
    where m.tenant_id = ${tenantId} and m.slack_user_id = ${slackUserId} and u.erased_at is null and u.suspended_at is null`;
  if (known) return known;
  const info = await slackCall<{ user?: { profile?: { email?: string } } }>(
    deps.config.slack,
    "users.info",
    token,
    { user: slackUserId },
    true,
  ).catch(
    warnIgnored(
      "slack.user-info",
      "Slack's profile of the person couldn't be read: they are not matched by address",
      null,
    ),
  );
  const email = info?.user?.profile?.email?.toLowerCase();
  const [person] = email
    ? await tx<
        { id: string; locale: Locale | null }[]
      >`select id, locale from users where tenant_id = ${tenantId} and email = ${email}
    and not external and erased_at is null and suspended_at is null`
    : [];
  if (person)
    await tx`insert into slack_members (tenant_id, user_id, slack_user_id) values (${tenantId}, ${person.id}, ${slackUserId})
    on conflict (tenant_id, user_id) do update set slack_user_id = excluded.slack_user_id, matched_at = now()`;
  return person ?? null;
}

/** A direct message to the app: the workspace, the sender, the chat it came in and its text. */
export interface SlackDirectMessage {
  teamId: string;
  slackUserId: string;
  channel: string;
  text: string;
}

/**
 * The knowledge bot in Slack (ADR 0090): a direct message to the app is answered in the same chat,
 * as the person, from what they may read.
 */
export async function answerDirectMessage(
  app: FastifyInstance,
  deps: SlackDeps,
  message: SlackDirectMessage,
): Promise<void> {
  const { teamId, slackUserId, channel, text } = message;
  const [row] = await deps.sql<
    { tenantId: string }[]
  >`select tenant_id from slack_installations where team_id = ${teamId}`;
  if (!row) return;
  const tenantId = row.tenantId;
  const install = await withTenant(deps.sql, { tenantId }, (tx) => installation(tx, deps.keyring, tenantId));
  if (!install) return;
  const person = await withTenant(deps.sql, { tenantId }, (tx) =>
    memberOf(deps, tx, tenantId, install.token, slackUserId),
  );
  const reply = (markdownText: string) =>
    slackCall(deps.config.slack, "chat.postMessage", install.token, {
      channel,
      text: markdownText.slice(0, 3000),
      blocks: [{ type: "markdown", text: markdownText.slice(0, 12000) }],
      unfurl_links: false,
    });
  if (!person) {
    await reply(botWord(null, "unknown"));
    return;
  }
  const result = await answer(
    { app, sql: deps.sql, cellId: deps.config.cell.id },
    { tenantId, userId: person.id, locale: person.locale },
    "slack",
    text,
  );
  await reply(markdown(result, person.locale));
}

/** The app's Home tab for one member: their trainings, each with "Open course". */
export async function publishHome(deps: SlackDeps, teamId: string, slackUserId: string): Promise<void> {
  const [row] = await deps.sql<
    { tenantId: string }[]
  >`select tenant_id from slack_installations where team_id = ${teamId}`;
  if (!row) return;
  const tenantId = row.tenantId;
  const install = await withTenant(deps.sql, { tenantId }, (tx) => installation(tx, deps.keyring, tenantId));
  if (!install) return;
  const web = deps.config.webUrl.replace(/\/$/, "");
  const view = await withTenant(deps.sql, { tenantId }, async (tx) => {
    const person = await memberOf(deps, tx, tenantId, install.token, slackUserId);
    const words = homeWords[textLocale(person?.locale ?? "en")];
    if (!person) return { type: "home", blocks: [{ type: "section", text: { type: "mrkdwn", text: words.unknown } }] };
    const trainings: MyTraining[] = (await trainingsForPeople(tx, [person.id])).get(person.id) ?? [];
    // Slack shows <!date> in the reader's zone; the fallback is the day in the person's own (ADR 0535 W2, Z6).
    const [{ zone } = { zone: "UTC" }] = await tx<
      { zone: string }[]
    >`select ${memberZoneSql(tx, tx`${person.id}::uuid`)} as zone`;
    const day = (d: string) =>
      `<!date^${Math.floor(Date.parse(d) / 1000)}^{date}|${new Date(d).toLocaleDateString(person.locale ?? "en", { dateStyle: "medium", timeZone: zone })}>`;
    const blocks: unknown[] = [{ type: "header", text: { type: "plain_text", text: words.title } }];
    if (!trainings.length) blocks.push({ type: "section", text: { type: "mrkdwn", text: words.none } });
    for (const tr of trainings.slice(0, 40)) {
      const when =
        tr.state !== "done" && tr.dueAt
          ? ` · ${words.due} ${day(tr.dueAt)}`
          : tr.validUntil
            ? ` · ${words.valid} ${day(tr.validUntil)}`
            : "";
      blocks.push({
        type: "section",
        text: {
          type: "mrkdwn",
          text: `*${escape(tr.course.title)}*\n${words.states[tr.state]}${when} · ${escape(tr.team.name)}`,
        },
        accessory: {
          type: "button",
          text: { type: "plain_text", text: words.open },
          url: `${web}/courses/${tr.course.id}`,
        },
      });
    }
    blocks.push({
      type: "actions",
      elements: [{ type: "button", text: { type: "plain_text", text: words.all }, url: web }],
    });
    return { type: "home", blocks };
  });
  await slackCall(deps.config.slack, "views.publish", install.token, { user_id: slackUserId, view });
}
