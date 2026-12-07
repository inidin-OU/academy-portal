/**
 * Pro for learners: the status, then the planner, own documents, flashcards and insights, each registered by its
 * own part on the same app.
 */
import { operatorSettings } from "../../operator/operator.js";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Redis } from "ioredis";
import { SaveProReportSettings, type ProInsights, type ProStatus } from "@academy/contracts";
import { accountIdOf } from "../../auth/accounts.js";
import { premiumActive } from "../../auth/premium.js";
import type { AiGateway } from "../../ai/gateway.js";
import type { Config } from "../../config.js";
import type { Sql } from "../../db/client.js";
import { forbidden, HttpError, parseBody } from "../../errors.js";
import { Docling } from "../../knowledge/docling.js";
import { proInsights } from "../../pro/core.js";
import { registerProDocuments } from "./documents.js";
import { registerProFlashcards } from "./flashcards.js";
import { registerProPlanner } from "./planner.js";
import type { ProContext } from "./shared.js";

/**
 * Pro for learners (ADR 0100), per account, across every organisation the person learns in:
 * the planner, own documents for the companion, flashcards and personal insights. Everything but
 * the status needs Pro; the platform's own learners only (members of an organisation's staff
 * don't buy Premium).
 */
export async function proRoutes(
  app: FastifyInstance,
  { sql, redis, config, gateway }: { sql: Sql; redis: Redis; config: Config; gateway: AiGateway },
) {
  const docling = config.knowledge.doclingUrl
    ? new Docling({ url: config.knowledge.doclingUrl, apiKey: config.knowledge.doclingApiKey })
    : null;
  const authed = { preHandler: [app.authenticateAccount] };
  const accountOf = async (req: FastifyRequest) => {
    const id = await accountIdOf(sql, req.user);
    if (!id) throw forbidden();
    return id;
  };
  /** The account, if it has Pro. */
  const single = async () => (await operatorSettings(sql)).operationMode === "single";
  const pro = async (req: FastifyRequest) => {
    const id = await accountOf(req);
    // A single instance offers no Pro (ADR 0269).
    if ((await single()) || !(await premiumActive(sql, id)))
      throw new HttpError(403, "pro_required", "this comes with Pro");
    return id;
  };
  const ctx: ProContext = { sql, redis, gateway, docling, authed, pro };

  app.get("/v1/pro", authed, async (req): Promise<ProStatus> => {
    const id = await accountOf(req);
    const [a] = await sql<{ tenantId: string | null }[]>`select tenant_id from accounts where id = ${id}`;
    if (await single()) return { pro: false, eligible: false };
    return { pro: await premiumActive(sql, id), eligible: a?.tenantId === null };
  });

  // ── Planner ──
  registerProPlanner(app, ctx);

  // ── Own documents ──
  await registerProDocuments(app, ctx);

  // ── Flashcards ──
  registerProFlashcards(app, ctx);

  // ── Insights ──
  app.get("/v1/pro/insights", authed, async (req): Promise<ProInsights> => proInsights(sql, await pro(req)));
  app.put("/v1/pro/insights/settings", authed, async (req) => {
    const id = await pro(req),
      { monthlyEmail } = parseBody(SaveProReportSettings, req.body);
    await sql`insert into pro_report_settings (account_id, monthly_email) values (${id}, ${monthlyEmail})
      on conflict (account_id) do update set monthly_email = excluded.monthly_email`;
    return proInsights(sql, id);
  });
}
