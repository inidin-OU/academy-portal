import { textLocales } from "@academy/contracts";
import type { Claims } from "../../auth/plugin.js";
import { withTenant, type Sql } from "../../db/client.js";
import { learnerAi } from "../mentor/access.js";

/**
 * Who speaks to or listens to the AI, and on whose AI (ADR 0109): platform accounts and the
 * platform's own learners on the platform's, an organisation's accounts on the organisation's;
 * whether the person may use it at all, their language, and the account their own voice is kept
 * with (platform sessions and the platform's learners; null: kept with the organisation's user).
 * Their language is the portal's: the one saved with the organisation's user, else with the account,
 * else the first of the browser's languages (`Accept-Language`) the portal speaks, else English.
 */
export async function listenerOf(
  sql: Sql,
  user: Claims,
  browser?: string | string[],
): Promise<{ allowed: boolean; platform: boolean; language: string; account: string | null }> {
  if (user.kind === "account") {
    const [a] = await sql<{ locale: string | null }[]>`select locale from accounts where id = ${user.sub}`;
    return { allowed: true, platform: true, language: a?.locale ?? browserLanguage(browser), account: user.sub };
  }
  const ai = await learnerAi(sql, user);
  const [u] = await sql<{ locale: string | null }[]>`
    select coalesce(u.locale, a.locale) as locale from users u left join accounts a on a.id = u.account_id
    where u.id = ${user.sub} and u.tenant_id = ${user.tid}`;
  return {
    allowed: ai.allowed,
    platform: ai.platform,
    language: u?.locale ?? browserLanguage(browser),
    account: ai.platform ? (user.acc ?? null) : null,
  };
}

/** The first of the browser's languages the portal shows (its texts are written), else English: the same the web app picks. */
export function browserLanguage(header: string | string[] | undefined): string {
  const asked = (Array.isArray(header) ? header.join(",") : (header ?? ""))
    .split(",")
    .map((part) => part.split(";")[0]!.trim().toLowerCase().slice(0, 2));
  return asked.find((l) => (textLocales as readonly string[]).includes(l)) ?? "en";
}

/** The listener's own speakers, by provider (ADR 0118). */
export async function voiceChoices(sql: Sql, user: Claims, account: string | null): Promise<Map<string, string>> {
  const rows = account
    ? await sql<
        { connectionId: string; voice: string }[]
      >`select connection_id, voice from account_voices where account_id = ${account}`
    : await withTenant(
        sql,
        { tenantId: user.tid },
        (tx) => tx<{ connectionId: string; voice: string }[]>`
        select connection_id, voice from user_voices where user_id = ${user.sub}
          -- A saved voice whose person revoked their consent isn't read with any more (ADR 0315).
          and voice not in (select external_id from likeness_consent_items where provider = 'mistral' and kind = 'voice' group by external_id having not bool_or(active))`,
      );
  return new Map(rows.map((r) => [r.connectionId, r.voice]));
}
