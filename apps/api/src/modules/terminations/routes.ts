/** Cancelling and withdrawing from a contract, signed in: Pro is handled at once, other purchases passed on. */
import type { FastifyBaseLogger, FastifyInstance } from "fastify";
import { ContractDeclaration, type Locale, type PremiumTerminationReceipt } from "@academy/contracts";
import type { Redis } from "ioredis";
import type { z } from "zod";
import { limit } from "../../auth/ratelimit.js";
import { accountIdOf, memberships } from "../../auth/accounts.js";
import { siteNameOf } from "../../auth/invitations.js";
import type { Config } from "../../config.js";
import { withTenant, type Sql } from "../../db/client.js";
import { forbidden, HttpError, parseBody } from "../../errors.js";
import type { Mailer } from "../../mail/mailer.js";
import { renderMail } from "../../mail/templates.js";
import { currentSubscription, refresh, WITHDRAWAL_DAYS } from "../../premium/subscriptions.js";
import { day, declarationLines, handlingSentence, kindWord, moment } from "../../premium/texts.js";
import { fileTicket } from "../tickets/routes.js";

/** How far back a purchase still counts as the contract a declaration may be about. */
const LOOKBACK = "1 year";

interface Seller {
  tenantId: string;
  userId: string;
  name: string;
  slug: string;
}
interface Account {
  id: string;
  email: string;
  name: string;
  locale: Locale | null;
}
type Declaration = z.output<typeof ContractDeclaration> & { name: string };
interface Deps {
  sql: Sql;
  config: Config;
  mailer: Mailer;
}

/**
 * The organisations a person bought from (ADR 0277): a paid or open order (course, live date,
 * mentoring) or a course purchase or subscription within the last year, or one still running.
 */
async function sellersOf(sql: Sql, accountId: string): Promise<Seller[]> {
  const out: Seller[] = [];
  for (const m of await memberships(sql, accountId)) {
    const [hit] = await withTenant(
      sql,
      { tenantId: m.tenantId },
      (tx) => tx<{ n: number }[]>`
      select (select count(*) from orders where user_id = ${m.id} and status in ('paid', 'pending') and created_at > now() - ${LOOKBACK}::interval)
        + (select count(*) from course_offer_purchases where user_id = ${m.id} and (status = 'active' or created_at > now() - ${LOOKBACK}::interval)) as n`,
    );
    if (Number(hit?.n ?? 0) > 0)
      out.push({ tenantId: m.tenantId, userId: m.id, name: m.tenantName, slug: m.tenantSlug });
  }
  return out;
}

/** Whether the person bought a course on request or features of one from the platform within the last year. */
async function boughtFromAcademy(sql: Sql, accountId: string): Promise<boolean> {
  const [hit] = await sql`
    select 1 from course_orders where account_id = ${accountId} and pay = 'money' and status not in ('pending', 'expired', 'failed') and created_at > now() - ${LOOKBACK}::interval
    union all
    select 1 from course_feature_orders where account_id = ${accountId} and pay = 'money' and status = 'paid' and created_at > now() - ${LOOKBACK}::interval
    limit 1`;
  return !!hit;
}

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

/**
 * The sellers of the person's own purchases whose id the reference carries (the withdrawal button at a
 * purchase puts it there): exact, so a short name or address that happens to occur inside an id
 * sends nothing to another organisation. Only the person's own orders count.
 */
async function sellersByPurchaseId(sql: Sql, sellers: Seller[], reference: string): Promise<Seller[]> {
  const ids = [...new Set((reference.match(UUID) ?? []).map((s) => s.toLowerCase()))].slice(0, 5);
  if (!ids.length) return [];
  const out: Seller[] = [];
  for (const s of sellers) {
    const [hit] = await withTenant(
      sql,
      { tenantId: s.tenantId },
      (tx) => tx`
      select 1 from orders where user_id = ${s.userId} and id = any(${ids}::uuid[])
      union all
      select 1 from course_offer_purchases where user_id = ${s.userId} and id = any(${ids}::uuid[])
      limit 1`,
    );
    if (hit) out.push(s);
  }
  return out;
}

/**
 * Which of the sellers the declaration is about: the one whose purchase id it carries (above), else
 * the one it names (by name or address), else the only one. With several and none named, nobody
 * guesses: the platform's team passes it on.
 */
export function sellersNamed(sellers: Seller[], reference: string): Seller[] {
  const ref = reference.toLowerCase();
  const named = ref
    ? sellers.filter((s) => ref.includes(s.name.toLowerCase()) || ref.includes(s.slug.toLowerCase()))
    : [];
  if (named.length) return named;
  return sellers.length === 1 ? sellers : [];
}

/**
 * An account's declaration about one of its contracts (ADR 0277, 0281). Pro is ended at once. A
 * purchase from an organisation is passed on to that organisation as a ticket; a course on request,
 * a point pack and whatever matches no seller wait in the admin console for the platform's team. The
 * confirmation of receipt goes to the account's address. Returns the receipt and the declaration's id.
 */
async function declare(
  deps: Deps,
  log: FastifyBaseLogger,
  account: Account,
  body: Declaration,
): Promise<{ receipt: PremiumTerminationReceipt; id: string }> {
  const email = account.email.toLowerCase();
  const loc = account.locale ?? "de";
  const extraordinary = body.kind === "cancel" && body.extraordinary;

  const who: Who = { email, loc, extraordinary };
  if (body.contract !== "premium") return declareToSeller(deps, log, account, body, who);
  return declarePremium(deps, log, account, body, who);
}

/** Who declares, as the row and the mails need it: the address in lower case, the language, "extraordinary". */
interface Who {
  email: string;
  loc: Locale;
  extraordinary: boolean;
}

/**
 * A declaration about a purchase from an organisation or from the platform: recorded, passed on to the seller it is
 * about as a ticket, else left for the platform's team; the receipt is confirmed by email.
 */
async function declareToSeller(
  deps: Deps,
  log: FastifyBaseLogger,
  account: Account,
  body: Declaration,
  who: Who,
): Promise<{ receipt: PremiumTerminationReceipt; id: string }> {
  const { sql, config, mailer } = deps;
  const { email, loc, extraordinary } = who;
  const all = body.contract === "organisation" ? await sellersOf(sql, account.id) : [];
  const byId = await sellersByPurchaseId(sql, all, body.reference);
  const sellers = byId.length ? byId : sellersNamed(all, body.reference);
  const found = body.contract === "organisation" ? all.length > 0 : await boughtFromAcademy(sql, account.id);
  const [row] = await sql<{ id: string; receivedAt: Date; zone: string }[]>`
    insert into premium_terminations (kind, contract, reference, name, email, account_id, extraordinary, reason, outcome, needs_review)
    values (${body.kind}, ${body.contract}, ${body.reference}, ${body.name}, ${email}, ${account.id}, ${extraordinary}, ${body.reason},
      ${found ? "received" : "not_found"}, ${sellers.length === 0})
    returning id, received_at, customer_time_zone as zone`;
  const { receivedAt, zone } = row!;
  const details = declarationLines(loc, {
    kind: body.kind,
    extraordinary,
    name: body.name,
    email,
    reason: body.reason,
    ...row!,
    contract: body.contract,
    reference: body.reference,
  });
  const forwarded: { tenantId: string; ticketId: string }[] = [];
  for (const s of sellers) {
    const ticket = await fileTicket(
      { sql, mailer, config, log },
      {
        tenantId: s.tenantId,
        reporterAccountId: account.id,
        reporterUserId: s.userId,
        reporterName: body.name,
        queue: "organisation",
        subject: `${kindWord(loc, body.kind, extraordinary)}: ${body.reference || body.name}`,
        category: "billing",
        priority: "high",
        body: details,
        context: { declaration: row!.id, kind: body.kind },
      },
    );
    forwarded.push({ tenantId: s.tenantId, ticketId: ticket.id });
  }
  if (forwarded.length)
    await sql`update premium_terminations set outcome = 'forwarded', forwarded = ${sql.json(forwarded)} where id = ${row!.id}`;
  const vars = {
    name: account.name || account.email,
    organisation: siteNameOf(config),
    link: `${config.webUrl}/purchases`,
    when: moment(receivedAt, loc, zone),
    topic: handlingSentence(
      loc,
      sellers.map((s) => s.name),
      found,
    ),
    details,
  };
  await mailer
    .send(renderMail("declaration_received", loc, account.email, vars))
    .catch((err) => log.warn({ err }, "declaration confirmation mail failed"));
  return {
    id: row!.id,
    receipt: {
      kind: body.kind,
      contract: body.contract,
      receivedAt: receivedAt.toISOString(),
      outcome: found ? "received" : "not_found",
      effectiveAt: null,
      refundedCents: 0,
      currency: null,
      review: sellers.length === 0,
    },
  };
}

/** A declaration about Pro: it is ended at once (cancelled to the period's end, or withdrawn and refunded). */
async function declarePremium(
  deps: Deps,
  log: FastifyBaseLogger,
  account: Account,
  body: Declaration,
  who: Who,
): Promise<{ receipt: PremiumTerminationReceipt; id: string }> {
  const { sql, config, mailer } = deps;
  const { email, loc, extraordinary } = who;
  const { live, outcome, effectiveAt, refundedCents, late } = await premiumOutcome(deps, account, body);
  const [row] = await sql<
    { id: string; receivedAt: Date; zone: string }[]
  >`insert into premium_terminations (kind, contract, reference, name, email, account_id, subscription_id, extraordinary, reason, outcome, effective_at, needs_review)
    values (${body.kind}, 'premium', ${body.reference}, ${body.name}, ${email}, ${account.id}, ${live?.id ?? null}, ${extraordinary}, ${body.reason}, ${outcome}, ${effectiveAt}, ${extraordinary || late})
    returning id, received_at, customer_time_zone as zone`;
  const { receivedAt, zone } = row!;
  if (outcome === "cancelled" || outcome === "withdrawn" || outcome === "late_withdrawal") {
    const money = refundedCents
      ? new Intl.NumberFormat(loc, { style: "currency", currency: (live?.currency ?? "eur").toUpperCase() }).format(
          refundedCents / 100,
        )
      : "";
    const details = declarationLines(loc, {
      kind: body.kind,
      extraordinary,
      name: body.name,
      email,
      reason: body.reason,
      ...row!,
    });
    const vars = {
      name: account.name || account.email,
      organisation: siteNameOf(config),
      link: `${config.webUrl}/premium`,
      when: moment(receivedAt, loc, zone),
      details,
    };
    const mail = premiumMail({ outcome, extraordinary, effectiveAt, loc, zone, account, money, vars });
    await mailer.send(mail).catch((err) => log.warn({ err }, "premium confirmation mail failed"));
  }
  return {
    id: row!.id,
    receipt: {
      kind: body.kind,
      contract: "premium",
      receivedAt: receivedAt.toISOString(),
      outcome,
      effectiveAt: effectiveAt?.toISOString() ?? null,
      refundedCents,
      currency: live?.currency ?? null,
      review: extraordinary || late,
    },
  };
}

/** What the confirmation of a declaration about Pro needs: its outcome, the person and the mail's values. */
interface PremiumMailInput {
  outcome: PremiumTerminationReceipt["outcome"];
  extraordinary: boolean;
  effectiveAt: Date | null;
  loc: Locale;
  zone: string;
  account: Account;
  money: string;
  vars: {
    name: string;
    organisation: string;
    link: string;
    when: ReturnType<typeof moment>;
    details: ReturnType<typeof declarationLines>;
  };
}

/** The confirmation's mail: withdrawn with the refund, waiting for review, or cancelled to the period's end. */
function premiumMail(m: PremiumMailInput) {
  const { outcome, extraordinary, effectiveAt, loc, zone, account, money, vars } = m;
  return outcome === "withdrawn"
    ? renderMail("premium_withdrawn", loc, account.email, { ...vars, topic: money })
    : outcome === "late_withdrawal"
      ? renderMail("premium_review", loc, account.email, { ...vars, topic: "" })
      : extraordinary
        ? renderMail("premium_review", loc, account.email, {
            ...vars,
            topic: effectiveAt ? `${day(effectiveAt, loc, zone)}.` : "",
          })
        : renderMail("premium_cancelled", loc, account.email, {
            ...vars,
            topic: effectiveAt ? day(effectiveAt, loc, zone) : "",
          });
}

/**
 * What a declaration about Pro does to the subscription: nothing found or already ended, a withdrawal too late or
 * done (refunded), or a cancellation to the period's end.
 */
async function premiumOutcome(deps: Deps, account: Account, body: Declaration) {
  const { sql, config, mailer } = deps;
  const sub = await currentSubscription(sql, account.id);
  const live = sub && sub.status !== "pending" ? sub : null;
  let outcome: PremiumTerminationReceipt["outcome"] = "not_found",
    effectiveAt: Date | null = null,
    refundedCents = 0;
  if (!live) {
    const [ended] =
      await sql`select 1 from premium_subscriptions where account_id = ${account.id} and status in ('ended', 'withdrawn') limit 1`;
    if (ended) outcome = "already_ended";
  }
  let late = false;
  if (live && body.kind === "withdraw") {
    late = !live.startedAt || Date.now() > live.startedAt.getTime() + WITHDRAWAL_DAYS * 86400_000;
    if (late) outcome = "late_withdrawal";
    else {
      const r = await refresh({ sql, config, mailer }, live.id, { withdraw: true });
      refundedCents = r?.refundedCents ?? 0;
      outcome = "withdrawn";
      effectiveAt = new Date();
    }
  } else if (live) {
    await refresh({ sql, config, mailer }, live.id, { cancel: true });
    const [after] = await sql<
      { periodEnd: Date | null }[]
    >`select period_end from premium_subscriptions where id = ${live.id}`;
    outcome = "cancelled";
    effectiveAt = after?.periodEnd ?? null;
  }
  return { live, outcome, effectiveAt, refundedCents, late };
}

/**
 * Cancelling and withdrawing (§ 312k BGB, Art. 11a Consumer Rights Directive; ADR 0092, 0277, 0281):
 * signed in only, for the account's own contracts (My account → Contracts). The portal has no page
 * or form without signing in (ADR 0282); the other ways are a ticket, and the website's contact
 * form or an email from the account's address, which the platform's team handles.
 */
export async function terminationRoutes(
  app: FastifyInstance,
  { sql, config, redis, mailer }: { sql: Sql; config: Config; redis: Redis; mailer: Mailer },
) {
  const deps: Deps = { sql, config, mailer };
  const accountOf = async (id: string) =>
    (await sql<Account[]>`select id, email, name, locale from accounts where id = ${id}`)[0];

  app.post(
    "/v1/contracts/terminate",
    { preHandler: [app.authenticateAccount], bodyLimit: 16 * 1024 },
    async (req): Promise<PremiumTerminationReceipt> => {
      // Access tokens (MCP) don't end contracts.
      if (req.user.via) throw forbidden();
      const accountId = await accountIdOf(sql, req.user);
      const account = accountId ? await accountOf(accountId) : undefined;
      if (!account) throw forbidden();
      // A business: its contract is the organisation's plan, cancelled under Finances; no consumer rights (ADR 0281).
      const [own] = await sql<{ tenantId: string | null }[]>`select tenant_id from accounts where id = ${account.id}`;
      if (own?.tenantId)
        throw new HttpError(
          403,
          "organisation_contract",
          "an organisation's contract is its plan: cancel it under Finances",
        );
      await limit(redis, `contracts:terminate:${account.id}`, 10, 3600);
      const body = parseBody(ContractDeclaration, req.body);
      return (await declare(deps, req.log, account, { ...body, name: account.name || account.email })).receipt;
    },
  );
}
