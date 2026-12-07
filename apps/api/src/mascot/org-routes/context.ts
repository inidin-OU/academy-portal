/**
 * The shared context of the organisation mascot's routes, built once per registration: the route options, the
 * single-instance check, the transaction as the organisation that answers with the view, and the upload checks.
 */
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Redis } from "ioredis";
import type { OrganisationMascotView } from "@academy/contracts";
import type { Claims } from "../../auth/plugin.js";
import { requirePermission } from "../../auth/plugin.js";
import { limit } from "../../auth/ratelimit.js";
import { planIncludes } from "../../billing/plans.js";
import { withTenant, type Sql, type Tx } from "../../db/client.js";
import { operatorSettings } from "../../operator/operator.js";
import { forgetMascot } from "../mascot.js";
import { globalAdmin, noFeature, singleInstance } from "./common.js";

/** What the organisation's administrators see of its mascot, read in the given language. */
export type MascotView = (tx: Tx, user: Claims, language: string) => Promise<OrganisationMascotView>;

export type OrgMascotContext = ReturnType<typeof orgMascotContext>;

/** What every route part uses, built once per registration: the guards, the edit and upload helpers. */
export function orgMascotContext(app: FastifyInstance, { sql, redis }: { sql: Sql; redis: Redis }, view: MascotView) {
  const readers = { preHandler: [app.authenticate, requirePermission("manageOrg")] };
  const editors = { preHandler: [app.authenticate, requirePermission("grantRoles")] };

  const notSingle = async () => {
    if ((await operatorSettings(sql)).operationMode === "single") throw singleInstance();
  };
  const languageOf = (req: FastifyRequest) => {
    const lang = (req.query as { lang?: unknown }).lang;
    return typeof lang === "string" && /^[a-z]{2}$/.test(lang) ? lang : "en";
  };

  /** Reads or changes as the organisation, then answers with the view; the set read for its people is forgotten after a change. */
  const asOrganisation = (req: FastifyRequest, run: (tx: Tx) => Promise<void>) =>
    withTenant(sql, { tenantId: req.user.tid, userId: req.user.sub }, async (tx) => {
      await run(tx);
      return view(tx, req.user, languageOf(req));
    }).finally(() => forgetMascot(sql, req.user.tid));

  /** A change by a global administrator; adding anything needs the plan's feature. */
  const edit = (req: FastifyRequest, adds: boolean, run: (tx: Tx) => Promise<void>) =>
    asOrganisation(req, async (tx) => {
      await globalAdmin(tx, req.user);
      if (adds && !(await planIncludes(tx, req.user.tid, "own_mascot"))) throw noFeature();
      await run(tx);
    });

  const uploads = (req: FastifyRequest) => limit(redis, `mascot-upload:${req.user.tid}`, 300, 3600);

  /** Before a picture is made: the person may add to the set (checked again in the change's transaction). */
  async function mayAdd(req: FastifyRequest): Promise<void> {
    await withTenant(sql, { tenantId: req.user.tid }, async (tx) => {
      await globalAdmin(tx, req.user);
      if (!(await planIncludes(tx, req.user.tid, "own_mascot"))) throw noFeature();
    });
  }

  return { sql, readers, editors, notSingle, asOrganisation, edit, uploads, mayAdd };
}
