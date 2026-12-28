/**
 * The integration routes: AI connections, the providers' keys, their webhooks and the AI video jobs, registered in
 * this order on one app. The keys and jobs live in parts under routes/, sharing one context built per registration.
 */
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import type { IntegrationProvider as Provider } from "@academy/contracts";
import { withTenant } from "../../db/client.js";
import { HttpError, notFound } from "../../errors.js";
import { requirePermission } from "../../auth/plugin.js";
import { audit } from "../../compliance/audit.js";
import { AiKeys } from "../../ai/connections.js";
import { aiSetupRoutes } from "../ai-connections/routes.js";
import { heygenEventIds, verifyHeyGen } from "../../integrations/heygen.js";
import { synthesiaEventIds, verifySynthesia } from "../../integrations/synthesia.js";
import { credentials } from "../../integrations/settings.js";
import type { IntegrationContext, IntegrationDeps, PermissionGuard } from "./routes/context.js";
import { registerIntegrationKeys, registerIntegrationList } from "./routes/keys.js";
import { registerPictureOrder } from "./routes/picture-order.js";
import { registerAvatarJobs } from "./routes/jobs.js";

/** AI connections: several vendors and models per purpose (ADR 0109). */
async function registerAiSetup(app: FastifyInstance, { sql, keyring, config, llm, admins }: IntegrationContext) {
  await aiSetupRoutes(
    app,
    {
      sql,
      config,
      keys: new AiKeys({ keyring }),
      effort: config.ai.effort,
      forget: (scope) => llm.forget(scope),
    },
    {
      prefix: "/v1/admin/ai",
      read: admins,
      write: admins,
      scope: (req) => req.user.tid,
      actor: async (req) => req.user.sub,
      record: (req, action, target, details) =>
        withTenant(sql, { tenantId: req.user.tid }, (tx) =>
          audit(tx, { tenantId: req.user.tid, actorId: req.user.sub, action, target, details }),
        ),
    },
  );
}

/** Webhooks: signed by the provider; they only wake the job, the worker does the rest. */
async function registerProviderWebhooks(app: FastifyInstance, { sql, keyring }: IntegrationContext) {
  await app.register(async (hook) => {
    hook.addContentTypeParser("application/json", { parseAs: "buffer" }, (_req, body, done) => done(null, body));
    const wake = async (tenantId: string, ids: string[], jobId: string | null) => {
      await withTenant(
        sql,
        { tenantId },
        (tx) => tx`
        update avatar_jobs set run_after = now(), updated_at = now()
        where status in ('queued', 'running') and (id::text = ${jobId ?? ""} or external_ids && ${tx.array(ids)}::text[])
      `,
      );
    };
    const secretOf = async (provider: Provider, tenantId: string) => {
      const [tenant] = await sql`select 1 from tenants where id = ${tenantId}`;
      const creds = tenant
        ? await withTenant(sql, { tenantId }, (tx) => credentials(tx, tenantId, keyring, provider))
        : null;
      if (!creds?.webhookSecret) throw notFound("route");
      return creds.webhookSecret;
    };
    const parse = (raw: Buffer) => {
      try {
        return JSON.parse(raw.toString("utf8")) as unknown;
      } catch {
        throw new HttpError(400, "invalid_body", "not JSON");
      }
    };

    hook.post("/v1/integrations/heygen/webhook/:tenantId", { bodyLimit: 512 * 1024 }, async (req: FastifyRequest) => {
      const { tenantId } = z.object({ tenantId: z.uuid() }).parse(req.params);
      const secret = await secretOf("heygen", tenantId);
      const raw = req.body as Buffer;
      if (!verifyHeyGen(secret, raw, req.headers["signature"] as string | undefined))
        throw new HttpError(400, "invalid_signature", "signature does not match");
      const { ids, jobId } = heygenEventIds(parse(raw));
      await wake(tenantId, ids, jobId);
      return { received: true };
    });

    hook.post(
      "/v1/integrations/synthesia/webhook/:tenantId",
      { bodyLimit: 512 * 1024 },
      async (req: FastifyRequest) => {
        const { tenantId } = z.object({ tenantId: z.uuid() }).parse(req.params);
        const secret = await secretOf("synthesia", tenantId);
        const raw = req.body as Buffer;
        const ok = verifySynthesia(
          secret,
          raw,
          req.headers["synthesia-timestamp"] as string | undefined,
          req.headers["synthesia-signature"] as string | undefined,
        );
        if (!ok) throw new HttpError(400, "invalid_signature", "signature does not match");
        const { ids, jobId } = synthesiaEventIds(parse(raw));
        await wake(tenantId, ids, jobId);
        return { received: true };
      },
    );
  });
}

/**
 * AI video providers: each organisation's keys (admins), the providers' webhooks, and jobs that
 * make, translate or dub videos into the media library (trainers).
 */
export async function integrationRoutes(
  app: FastifyInstance,
  { sql, keyring, config, llm, store, gateway }: IntegrationDeps,
) {
  const admins: PermissionGuard = { preHandler: [app.authenticate, requirePermission("manageOrg")] };
  const authoring: PermissionGuard = { preHandler: [app.authenticate, requirePermission("teach")] };
  const webhookUrl = (provider: Provider, tenantId: string) =>
    `${config.cell.apiUrl}/v1/integrations/${provider}/webhook/${tenantId}`;
  const ctx: IntegrationContext = { sql, keyring, config, llm, store, gateway, admins, authoring, webhookUrl };

  await registerAiSetup(app, ctx);
  // Keys (Admin → Integrations).
  registerIntegrationList(app, ctx);
  registerIntegrationKeys(app, ctx);
  registerPictureOrder(app, ctx);
  await registerProviderWebhooks(app, ctx);
  // Jobs (Studio → AI avatars).
  registerAvatarJobs(app, ctx);
}
