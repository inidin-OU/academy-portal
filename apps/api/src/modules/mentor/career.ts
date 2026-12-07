import type { FastifyInstance } from "fastify";
import { z } from "zod";
import {
  LinkEscoRequest,
  ReportDemandRequest,
  SetCareerTargetRequest,
  type CareerView,
  type DemandTopic,
  type EscoMatch,
} from "@academy/contracts";
import { withTenant, type Sql } from "../../db/client.js";
import { HttpError, notFound, parseBody } from "../../errors.js";
import { requirePermission, type Claims } from "../../auth/plugin.js";
import type { PersonKeyring } from "../../crypto/person-keys.js";
import { asPerson } from "../../companion/memory.js";
import { wishesOf } from "../../companion/plan.js";
import { careerOf, demandTopics, escoSearch, reportDemand, setTarget } from "../../companion/career.js";

const IdParams = z.object({ id: z.uuid() });
const EscoQuery = z.object({
  q: z.string().trim().min(2).max(120),
  language: z.enum(["de", "en", "fr", "es", "it"]).default("en"),
});

/**
 * The companion in the organisation (ADR 0146). The person's role, target role and required
 * trainings are theirs to see; demand reaches trainers only when the person reports it, and only as
 * a count from 5 people on; administrators link the organisation's skills to ESCO.
 */
export async function companionCareerRoutes(
  app: FastifyInstance,
  { sql, personKeys }: { sql: Sql; personKeys: PersonKeyring },
) {
  const authed = { preHandler: [app.authenticateCompanion] };
  const teaching = { preHandler: [app.authenticate, requirePermission("teach")] };
  const admins = { preHandler: [app.authenticate, requirePermission("manageOrg")] };
  const person = (user: Claims) => ({ tenantId: user.tid, userId: user.sub });

  app.get("/v1/companion/career", authed, (req): Promise<CareerView> =>
    asPerson(sql, person(req.user), (tx) => careerOf(tx, personKeys, person(req.user))),
  );

  /** The role the person aims for; null clears it. Kept in their vault. */
  app.put("/v1/companion/career/target", authed, async (req): Promise<CareerView> => {
    const { profileId } = parseBody(SetCareerTargetRequest, req.body);
    const user = req.user;
    return asPerson(sql, person(user), async (tx) => {
      if (!(await careerOf(tx, personKeys, person(user))).inOrganisation)
        throw new HttpError(403, "not_in_organisation", "roles belong to an organisation");
      if (!(await setTarget(tx, personKeys, person(user), profileId))) throw notFound("job profile");
      return careerOf(tx, personKeys, person(user));
    });
  });

  /** The person reports one of their wishes as anonymous demand to the trainers, or takes it back. */
  app.post("/v1/companion/wishes/:id/demand", authed, async (req) => {
    const { id } = IdParams.parse(req.params);
    const { report } = parseBody(ReportDemandRequest, req.body);
    const user = req.user;
    await asPerson(sql, person(user), async (tx) => {
      if (!(await careerOf(tx, personKeys, person(user))).inOrganisation)
        throw new HttpError(403, "not_in_organisation", "demand goes to an organisation's trainers");
      const wish = (await wishesOf(tx, personKeys, person(user))).find((w) => w.id === id);
      if (!wish) throw notFound("wish");
      await reportDemand(tx, person(user), wish, report);
    });
    return { ok: true };
  });

  /** For trainers: what people asked for and found no course for, counted, from 5 people on. */
  app.get("/v1/teaching/demand", teaching, async (req): Promise<{ topics: DemandTopic[] }> => ({
    topics: await withTenant(sql, { tenantId: req.user.tid }, (tx) => demandTopics(tx)),
  }));

  /** ESCO skills matching a word, to link one of the organisation's skills to. */
  app.get("/v1/admin/skills/:id/esco", admins, async (req): Promise<{ matches: EscoMatch[] }> => {
    IdParams.parse(req.params);
    const { q, language } = EscoQuery.parse(req.query);
    try {
      return { matches: await escoSearch(q, language) };
    } catch {
      throw new HttpError(502, "esco_unavailable", "the ESCO service couldn't be reached; try again later");
    }
  });

  app.put("/v1/admin/skills/:id/esco", admins, async (req) => {
    const { id } = IdParams.parse(req.params);
    const { uri, label } = parseBody(LinkEscoRequest, req.body);
    if (uri && !uri.startsWith("http://data.europa.eu/esco/skill/"))
      throw new HttpError(400, "validation_failed", "uri: not an ESCO skill");
    const res = await withTenant(
      sql,
      { tenantId: req.user.tid },
      (tx) => tx`update skills set esco_uri = ${uri}, esco_label = ${uri ? label : null} where id = ${id}`,
    );
    if (res.count === 0) throw notFound("skill");
    return { ok: true };
  });
}
