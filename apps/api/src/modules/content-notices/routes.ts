/** Notices about content in the portal: reporting it, the person's own reports, and the organisation's decisions. */
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Redis } from "ioredis";
import { z } from "zod";
import {
  can,
  categoryFits,
  DecideNoticeRequest,
  DECISIONS_FOR,
  ORGANISATION_DECISIONS,
  ReportContentRequest,
  type MyNoticeView,
  type NoticeDecisionView,
  type OrganisationNoticeView,
} from "@academy/contracts";
import { accountIdOf } from "../../auth/accounts.js";
import { twoFactorRequired } from "../../auth/plugin.js";
import { limit } from "../../auth/ratelimit.js";
import type { Config } from "../../config.js";
import type { Sql } from "../../db/client.js";
import { forbidden, HttpError, notFound, parseBody } from "../../errors.js";
import type { Mailer } from "../../mail/mailer.js";
import { noticeOrganisationDays } from "../../notices/deadline.js";
import { canSee, excerptOf, resolveItem } from "../../notices/items.js";
import type { Keyring } from "../../crypto/keyring.js";
import { decideNotice, fileNotice, noticeNeedsPerson } from "../../notices/notices.js";
import { personActs } from "../../compliance/consents.js";

const Id = z.object({ id: z.uuid() });

// Administrators decide while their rights are in force: not while paused for want of a second step (ADR 0076, 0332).
const admin = async (req: FastifyRequest) => {
  // The session's own roles, before the pause takes the duties off (auth/plugin.ts): a paused administrator hears why.
  if (!can({ roles: req.pausedRoles ?? req.user.roles }, "manageOrg")) throw forbidden();
  if (req.pausedRoles || (await req.server.adminPaused(req.user))) throw twoFactorRequired();
  return req.user.tid;
};

/** A preHandler of the notice routes. */
type Hook = (req: FastifyRequest, reply: FastifyReply) => Promise<void>;

/** What the parts of the notice routes share: services, the notices' dependencies and route options, built once. */
interface NoticeContext {
  sql: Sql;
  redis: Redis;
  config: Config;
  keyring: Keyring;
  deps: { sql: Sql; redis: Redis; mailer: Mailer; config: Config; log: FastifyInstance["log"] };
  anyone: { preHandler: [FastifyInstance["authenticateAccount"], Hook] };
  members: { preHandler: [FastifyInstance["authenticate"], Hook] };
}

/**
 * Notices about content (ADR 0332, Art. 16 DSA), signed in only. Anyone signed in reports what
 * they see; the organisation's administrators decide the notices about their organisation's content
 * until the deadline; the platform's team decides the rest in the admin console.
 */
export async function contentNoticeRoutes(
  app: FastifyInstance,
  { sql, redis, mailer, config, keyring }: { sql: Sql; redis: Redis; mailer: Mailer; config: Config; keyring: Keyring },
) {
  const deps: NoticeContext["deps"] = { sql, redis, mailer, config, log: app.log };
  const noStore = async (_req: FastifyRequest, reply: FastifyReply) => {
    reply.header("Cache-Control", "private, no-store");
  };
  const anyone: NoticeContext["anyone"] = { preHandler: [app.authenticateAccount, noStore] };
  const members: NoticeContext["members"] = { preHandler: [app.authenticate, noStore] };
  const ctx: NoticeContext = { sql, redis, config, keyring, deps, anyone, members };
  registerReports(app, ctx);
  registerOrganisationNotices(app, ctx);
}

/** Reporting content, and the person's own reports. */
function registerReports(app: FastifyInstance, { sql, redis, keyring, deps, anyone }: NoticeContext) {
  app.post("/v1/content-notices", anyone, async (req, reply) => {
    // The statement of good faith (Art. 16(2)(d) DSA) is the person's own: in the portal or their own app, never an agent's (ADR 0354, 0379).
    if (!personActs(req.user)) throw noticeNeedsPerson();
    const body = parseBody(ReportContentRequest, req.body);
    if (!categoryFits(body.ground, body.category))
      throw new HttpError(400, "validation_failed", "the category doesn't fit the ground");
    const accountId = await accountIdOf(sql, req.user);
    if (!accountId) throw new HttpError(403, "report_needs_account", "reporting needs an Academy account");
    // An organisation's public page names itself by its address (public pages carry no ids).
    const itemId = body.id ?? (await sql<{ id: string }[]>`select id from tenants where slug = ${body.slug!}`)[0]?.id;
    if (!itemId) throw notFound(body.kind.replace(/_/g, " "));
    const item = await resolveItem(sql, body.kind, itemId);
    // What the person can't see doesn't exist for them, here as everywhere.
    if (!item || !(await canSee(sql, req.user, item))) throw notFound(body.kind.replace(/_/g, " "));
    if (item.affectedAccountId === accountId)
      throw new HttpError(400, "own_content", "you can't report your own content");
    await limit(redis, `notice:report:${accountId}`, 20, 60 * 60);
    const [acc] = await sql<
      { name: string; email: string; locale: string | null }[]
    >`select name, email, locale from accounts where id = ${accountId}`;
    const filed = await fileNotice(deps, {
      source: "portal",
      reporter: { accountId, name: acc!.name, email: acc!.email, locale: (acc!.locale ?? null) as never },
      item,
      ground: body.ground,
      category: body.category,
      explanation: body.explanation,
      excerpt: await excerptOf(sql, keyring, item),
    });
    return reply.status(filed.created ? 201 : 200).send({ id: filed.id, ref: filed.ref });
  });

  /** The person's own reports and how they stand (Help → My reports). */
  app.get("/v1/content-notices/mine", anyone, async (req): Promise<{ notices: MyNoticeView[] }> => {
    const accountId = await accountIdOf(sql, req.user);
    if (!accountId) return { notices: [] };
    const rows = await sql<
      {
        id: string;
        ref: string;
        itemKind: MyNoticeView["kind"];
        itemLabel: string;
        ground: MyNoticeView["ground"];
        category: MyNoticeView["category"];
        receivedAt: Date;
        status: MyNoticeView["status"];
        decision: MyNoticeView["decision"];
        decidedAt: Date | null;
      }[]
    >`
      select id, ref, item_kind, item_label, ground, category, received_at, status, decision, decided_at
      from content_notices where reporter_account_id = ${accountId} order by received_at desc limit 100`;
    return {
      notices: rows.map((r) => ({
        id: r.id,
        ref: Number(r.ref),
        kind: r.itemKind,
        itemLabel: r.itemLabel,
        ground: r.ground,
        category: r.category,
        receivedAt: r.receivedAt.toISOString(),
        status: r.status,
        decision: r.decision,
        decidedAt: r.decidedAt?.toISOString() ?? null,
      })),
    };
  });
}

/** The organisation's administrators: the notices about its content, and deciding one. */
function registerOrganisationNotices(app: FastifyInstance, { sql, redis, config, deps, members }: NoticeContext) {
  /** Manage → Reported content: the notices about this organisation's content, except those only the platform's team handles (ADR 0351). */
  app.get(
    "/v1/organisation/content-notices",
    members,
    async (req): Promise<{ notices: OrganisationNoticeView[]; days: number }> => {
      const tenantId = await admin(req);
      const rows = await sql<
        {
          id: string;
          ref: string;
          itemKind: OrganisationNoticeView["kind"];
          itemId: string | null;
          itemLabel: string;
          itemLink: string | null;
          ground: OrganisationNoticeView["ground"];
          category: OrganisationNoticeView["category"];
          explanation: string;
          itemExcerpt: string | null;
          source: "portal" | "email";
          receivedAt: Date;
          handler: OrganisationNoticeView["handler"];
          escalatedAt: Date | null;
          status: OrganisationNoticeView["status"];
        }[]
      >`
      select id, ref, item_kind, item_id, item_label, item_link, ground, category, explanation, item_excerpt, source, received_at, handler, escalated_at, status
      from content_notices where tenant_id = ${tenantId} and category <> 'illegal_child_safety' order by status = 'open' desc, received_at desc limit 200`;
      const decisions = rows.length
        ? await sql<(NoticeDecisionView & { noticeId: string; createdAt: Date })[]>`
      select notice_id, decision, decided_by, facts, ground, rule, automated, created_at from content_notice_decisions
      where notice_id in ${sql(rows.map((r) => r.id))} order by created_at`
        : [];
      const days = await noticeOrganisationDays(sql, config.contentNotices.organisationDays);
      return {
        days,
        notices: rows.map((r) => ({
          id: r.id,
          ref: Number(r.ref),
          kind: r.itemKind,
          itemId: r.itemId,
          itemLabel: r.itemLabel,
          link: r.itemLink,
          ground: r.ground,
          category: r.category,
          explanation: r.explanation,
          excerpt: r.itemExcerpt,
          source: r.source,
          receivedAt: r.receivedAt.toISOString(),
          handler: r.handler,
          escalatedAt: r.escalatedAt?.toISOString() ?? null,
          dueAt: new Date(r.receivedAt.getTime() + days * 86_400_000).toISOString(),
          status: r.status,
          decisions: decisions
            .filter((d) => d.noticeId === r.id)
            .map(({ noticeId: _n, createdAt, ...d }) => ({ ...d, createdAt: createdAt.toISOString() })),
          allowed:
            r.status === "open" && r.handler === "organisation"
              ? DECISIONS_FOR[r.itemKind].filter((d) => (ORGANISATION_DECISIONS as readonly string[]).includes(d))
              : [],
        })),
      };
    },
  );

  app.post("/v1/organisation/content-notices/:id/decide", members, async (req) => {
    const tenantId = await admin(req);
    // A decision about someone's content is a person's: no access token takes it (ADR 0332).
    if (req.user.via || req.user.ro)
      throw new HttpError(
        403,
        "decision_needs_person",
        "an administrator decides this signed in, not through an access token",
      );
    const { id } = Id.parse(req.params);
    const body = parseBody(DecideNoticeRequest, req.body);
    await limit(redis, `notice:decide:${req.user.sub}`, 60, 60 * 60);
    const accountId = await accountIdOf(sql, req.user);
    const { statementId } = await decideNotice(
      deps,
      id,
      { ...body, until: body.until ? new Date(body.until) : null },
      { by: "organisation", tenantId, userId: req.user.sub, accountId },
    );
    return { ok: true, statementId };
  });
}
