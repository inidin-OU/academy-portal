import { randomBytes } from "node:crypto";
import type { Sql } from "../../db/client.js";
import type { Mailer } from "../../mail/mailer.js";
import type { Config } from "../../config.js";
import { tokenHash } from "./routes.js";
import { addressLines, operatorSettings } from "../../operator/operator.js";
import { dataRequestNotice, dataRequestReceipt, dataRequestVerification, type DataRequestRow } from "./mail.js";

interface DataRequestDelivery extends DataRequestRow {
  verificationSentAt: Date | null;
  notificationSentAt: Date | null;
  receiptSentAt: Date | null;
}
interface DeliveryDeps {
  sql: Sql;
  mailer: Mailer;
  config: Config;
  log: { warn(data: object, message: string): void };
}

/** Durable, at-least-once delivery: a claimed row is invisible to other workers. */
export async function deliverPrivacyRequestMail(deps: DeliveryDeps): Promise<void> {
  await deliverDataRequests(deps);
}

async function deliverDataRequests({ sql, mailer, config, log }: DeliveryDeps) {
  await sql`delete from data_requests where confirmed_at is null and created_at < now() - interval '7 days'`;
  await sql`delete from data_requests where confirmed_at < now() - interval '3 years'`;
  const rows = await sql<DataRequestDelivery[]>`
    update data_requests r set claimed_until=now()+interval '15 minutes', delivery_attempts=delivery_attempts+1
    from (select id from data_requests
      where (verification_sent_at is null or (confirmed_at is not null and (notification_sent_at is null or receipt_sent_at is null)))
        and next_attempt_at<=now() and (claimed_until is null or claimed_until<now())
      order by created_at limit 5 for update skip locked) due
    where r.id=due.id returning r.*`;
  if (!rows.length) return;
  // The inbox: the console's inbox for data requests (operator/settings.ts), else the operator's email; the mails close with the operator's name (ADR 0269).
  const operator = await operatorSettings(sql);
  const inbox = config.contact.email ?? operator.email;
  const lines = addressLines(operator.address);
  const place = [lines.at(-2)?.replace(/^[\d\s-]+/, ""), lines.at(-1)].filter(Boolean).join(", ");
  const brand = {
    product: operator.productName,
    footer: [operator.companyName ?? operator.productName, place].filter(Boolean).join(" · "),
  };
  if (!inbox) {
    log.warn({ requests: rows.length }, "data requests wait: set the operator's email in the admin console");
    await sql`update data_requests set claimed_until=null, next_attempt_at=now()+interval '15 minutes' where id = any(${rows.map((r) => r.id)}::uuid[])`;
    return;
  }
  for (const request of rows) {
    try {
      if (!request.verificationSentAt) {
        // A new token on every attempt: only its hash is kept, and only the mail that went out carries it.
        const token = randomBytes(32).toString("base64url");
        await sql`update data_requests set token_hash=${tokenHash(token)} where id=${request.id}`;
        const link = `${config.webUrl}/data-request?confirm=${token}`;
        await mailer.send(dataRequestVerification(request, link, config.webUrl, inbox, brand));
        await sql`update data_requests set verification_sent_at=now() where id=${request.id}`;
      }
      if (request.confirmedAt) {
        if (!request.notificationSentAt) {
          await mailer.send(dataRequestNotice(request, inbox, config.webUrl, brand));
          await sql`update data_requests set notification_sent_at=now() where id=${request.id}`;
        }
        if (!request.receiptSentAt) {
          await mailer.send(dataRequestReceipt(request, config.webUrl, inbox, brand));
          await sql`update data_requests set receipt_sent_at=now() where id=${request.id}`;
        }
      }
    } catch {
      log.warn({ requestId: request.id }, "data request email delivery deferred");
    } finally {
      await sql`update data_requests set claimed_until=null, next_attempt_at=now()+interval '5 minutes' where id=${request.id}`;
    }
  }
}
