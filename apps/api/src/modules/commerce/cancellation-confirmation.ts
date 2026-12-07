import type { Locale } from "@academy/contracts";
import type { Config } from "../../config.js";
import type { Sql } from "../../db/client.js";
import type { Mailer } from "../../mail/mailer.js";
import { renderMail } from "../../mail/templates.js";
import { declarationLines, moment, subscriptionCancelledSentence } from "../../premium/texts.js";
import { zoneOfPerson } from "../../time/zones.js";

/**
 * The confirmation of receipt when a person cancels a course subscription in the portal (§ 312k
 * BGB; ADR 0277): which subscription, with whom, when it ends. It goes to the account's address.
 */
export async function confirmOfferCancellation(
  deps: { sql: Sql; config: Config; mailer: Mailer },
  tenantId: string,
  accountId: string,
  c: { title: string; until: Date | null; org: string },
) {
  const [a] = await deps.sql<
    { email: string; name: string; locale: Locale | null }[]
  >`select email, name, locale from accounts where id = ${accountId}`;
  if (!a) return;
  const loc = a.locale ?? "de",
    receivedAt = new Date(),
    zone = await zoneOfPerson(deps.sql, accountId, tenantId);
  const details = declarationLines(loc, {
    zone,
    kind: "cancel",
    extraordinary: false,
    name: a.name || a.email,
    email: a.email,
    reason: "",
    receivedAt,
    contract: "organisation",
    reference: `${c.title} · ${c.org}`,
  });
  await deps.mailer.send(
    renderMail("declaration_received", loc, a.email, {
      tenantId,
      name: a.name || a.email,
      organisation: c.org,
      link: `${deps.config.webUrl}/purchases`,
      when: moment(receivedAt, loc, zone),
      topic: subscriptionCancelledSentence(loc, c.title, c.org, c.until, zone),
      details,
    }),
  );
}
