/**
 * The HR evidence routes (ADR 0074): the settings and the targets read, the settings saved, a failed round retried.
 * The parts share one context built once per registration.
 */
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import {
  SaveHrEvidenceRequest,
  supportsHrEvidence,
  type HrEvidenceSettings,
  type HrEvidenceTargets,
} from "@academy/contracts";
import { requirePermission } from "../../auth/plugin.js";
import { audit } from "../../compliance/audit.js";
import { withTenant, type Sql } from "../../db/client.js";
import type { Keyring } from "../../crypto/keyring.js";
import type { Config } from "../../config.js";
import { HttpError, notFound, parseBody } from "../../errors.js";
import { providerFailure } from "../../integrations/http.js";
import { assertHrAdmin, F_HR_CREDENTIALS, type HrCredentials } from "../../hr/sync.js";
import { evidenceView, evidenceWriter, type EvidenceConnection } from "../../hr/evidence.js";
import { tenantDay } from "../../time/customer.js";

const RecordParams = z.object({ recordId: z.uuid() });
const none: HrEvidenceTargets = { categories: [], tables: [] };

/** The services the evidence routes use. */
interface EvidenceDeps {
  sql: Sql;
  keyring: Keyring;
  config: Config;
}

/**
 * What the evidence route parts share, built once per registration: the administrators' route options, the
 * organisation's connection row and the evidence targets its HR system offers.
 */
function evidenceContext(app: FastifyInstance, { sql, keyring, config }: EvidenceDeps) {
  const admins = {
    preHandler: [
      app.authenticate,
      requirePermission("manageOrg"),
      async (req: import("fastify").FastifyRequest) => {
        await withTenant(sql, { tenantId: req.user.tid }, (tx) => assertHrAdmin(tx, req.user.sub));
      },
    ],
  };
  const row = (tenantId: string) =>
    withTenant(sql, { tenantId }, async (tx) => {
      const [c] = await tx<
        (EvidenceConnection & { credentials: string })[]
      >`select id, tenant_id, kind, base_url, database, evidence, credentials from hr_connections`;
      if (!c) throw notFound("HR connection");
      return c;
    });
  const connection = async (tenantId: string) => {
    const c = await row(tenantId);
    if (!supportsHrEvidence(c.kind as never)) return { c, creds: null };
    const creds = await withTenant(sql, { tenantId }, (tx) =>
      keyring.openJson<HrCredentials>(tx, tenantId, F_HR_CREDENTIALS, JSON.parse(c.credentials)),
    );
    return { c, creds };
  };
  const targets = async (tenantId: string): Promise<HrEvidenceTargets> => {
    const { c, creds } = await connection(tenantId);
    if (!creds) return none;
    const writer = await evidenceWriter({ config }, c, creds);
    if (!writer?.evidenceTargets) return none;
    return writer.evidenceTargets().catch((err) => {
      throw providerFailure(err);
    });
  };
  return { sql, admins, row, targets };
}

/** The shared context each evidence route part receives. */
type EvidenceContext = ReturnType<typeof evidenceContext>;

/** The evidence settings with what failed, and the targets the HR system offers. */
function registerEvidenceReads(app: FastifyInstance, { sql, admins, targets }: EvidenceContext) {
  app.get("/v1/admin/hr/evidence", admins, async (req) => ({ evidence: await evidenceView(sql, req.user.tid) }));
  app.get("/v1/admin/hr/evidence/targets", admins, async (req) => ({ targets: await targets(req.user.tid) }));
}

/** Saving the evidence settings, checked against what the HR system takes. */
function registerEvidenceSave(app: FastifyInstance, { sql, admins, row, targets }: EvidenceContext) {
  app.put("/v1/admin/hr/evidence", admins, async (req) => {
    const body = parseBody(SaveHrEvidenceRequest, req.body);
    const c = await row(req.user.tid);
    if (body.enabled) {
      if (!supportsHrEvidence(c.kind as never))
        throw new HttpError(
          400,
          "hr_evidence_unsupported",
          "This HR system takes no evidence; use the webhooks or the n8n node.",
        );
      if (c.kind === "personio" && (!body.pdf || !body.personioCategoryId))
        throw new HttpError(
          400,
          "validation_failed",
          "personioCategoryId: Personio keeps certificates as documents of a category",
        );
      if (c.kind === "hibob") {
        if (!body.hibobTableId || !body.hibobColumns)
          throw new HttpError(400, "validation_failed", "hibobTableId: choose the custom table and its columns");
        const table = (await targets(req.user.tid)).tables.find((t) => t.id === body.hibobTableId);
        const known = new Set(table?.columns.map((col) => col.id));
        const chosen = Object.values(body.hibobColumns).filter((v): v is string => !!v);
        if (!table || chosen.some((col) => !known.has(col)))
          throw new HttpError(
            400,
            "hr_evidence_target_unknown",
            "The custom table or one of its columns does not exist in HiBob.",
          );
      }
      if (
        c.kind === "personio" &&
        !(await targets(req.user.tid)).categories.some((cat) => cat.id === body.personioCategoryId)
      ) {
        throw new HttpError(400, "hr_evidence_target_unknown", "The document category does not exist in Personio.");
      }
    }
    // From the day it is switched on, the organisation's day (ADR 0535, R6): earlier rounds are not sent late.
    const since = body.enabled && c.evidence?.enabled ? c.evidence.since : (await tenantDay(sql, req.user.tid)).day;
    const settings: HrEvidenceSettings = { ...body, since };
    await withTenant(sql, { tenantId: req.user.tid }, async (tx) => {
      await tx`update hr_connections set evidence = ${tx.json(settings as never)} where id = ${c.id}`;
      await audit(tx, {
        tenantId: req.user.tid,
        actorId: req.user.sub,
        action: "hr.evidence_changed",
        details: { enabled: body.enabled, pdf: body.pdf, mandatoryOnly: body.mandatoryOnly },
      });
    });
    return { evidence: await evidenceView(sql, req.user.tid) };
  });
}

/** Retrying a failed round. */
function registerEvidenceRetry(app: FastifyInstance, { sql, admins }: EvidenceContext) {
  /** A failed round is tried again with the next sweep. */
  app.post("/v1/admin/hr/evidence/:recordId/retry", admins, async (req) => {
    const { recordId } = RecordParams.parse(req.params);
    await withTenant(sql, { tenantId: req.user.tid }, async (tx) => {
      const [row] =
        await tx`update hr_evidence set status = 'pending', attempts = 0, next_attempt_at = now(), error = null
        where record_id = ${recordId} and status in ('failed', 'pending') returning record_id`;
      if (!row) throw notFound("evidence");
      await audit(tx, {
        tenantId: req.user.tid,
        actorId: req.user.sub,
        action: "hr.evidence_retried",
        target: `record:${recordId}`,
      });
    });
    return { evidence: await evidenceView(sql, req.user.tid) };
  });
}

/** Admin → Integrations → HR system → Evidence (ADR 0074): what goes back, where, and what failed. */
export async function hrEvidenceRoutes(app: FastifyInstance, deps: EvidenceDeps) {
  const ctx = evidenceContext(app, deps);
  registerEvidenceReads(app, ctx);
  registerEvidenceSave(app, ctx);
  registerEvidenceRetry(app, ctx);
}
