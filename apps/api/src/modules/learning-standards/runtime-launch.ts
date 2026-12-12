/**
 * The package launch: opens a session of a unit for the signed-in learner, issues the LRS credential, the cmi5 fetch
 * ticket and the content key, and answers with the URL the player opens.
 */
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { withTenant } from "../../db/client.js";
import { HttpError, notFound } from "../../errors.js";
import { signMediaToken } from "../../media/tokens.js";
import { contentSessionUrl, contentTicket } from "../../auth/media-session.js";
import { currentUser, externalContext, versionNow, roundStarted } from "./access.js";
import { launchKeyName } from "./content.js";
import { lmsStatement } from "./runtime-lms.js";
import {
  Id,
  VERB,
  activity,
  actorOf,
  random,
  type Credential,
  type Package,
  type Registration,
  type RuntimeDeps,
  type Session,
} from "./runtime-shared.js";

/** Registers the launch route of an external lesson's package. */
export function registerLaunch(app: FastifyInstance, deps: RuntimeDeps) {
  const { sql, redis, config, base, endpoint } = deps;
  const authed = { preHandler: [app.authenticate] };
  app.post("/v1/learning-objects/:id/external/package/launch", authed, async (req) => {
    const { id } = Id.parse(req.params),
      { unitId } = z.object({ unitId: z.string().max(2000).optional() }).parse(req.body ?? {});
    if (!config.scorm.contentUrl) throw new HttpError(409, "scorm_unavailable", "content server is not configured");
    const launched = await withTenant(sql, { tenantId: req.user.tid }, async (tx) => {
      await tx`select id from tenants where id=${req.user.tid} for no key update`;
      const user = await currentUser(tx, req.user),
        ctx = await externalContext(tx, user, id);
      const [p] = await tx<
        Package[]
      >`select id,learning_object_id,manifest from learning_packages where id=${String(ctx.learningObject.content.packageId ?? "00000000-0000-4000-8000-000000000000")} and learning_object_id=${id}`;
      if (!p) throw notFound("learning package");
      const u = p.manifest.units.find((u) => u.id === unitId) ?? (!unitId ? p.manifest.units[0] : undefined);
      if (!u) throw notFound("unit");
      const version = await versionNow(tx, ctx.courseId);
      const round = await roundStarted(tx, user.sub, ctx.courseId);
      let [r] = await tx<
        Registration[]
      >`select * from package_registrations where package_id=${p.id} and user_id=${user.sub} and course_version_id=${version}
    and (completed_at is null or exists(select 1 from lo_progress where user_id=${user.sub} and learning_object_id=${id} and status='completed'))
    and (${round}::timestamptz is null or created_at>=${round}::timestamptz) order by created_at desc limit 1 for update`;
      if (!r) {
        [r] = await tx<
          Registration[]
        >`insert into package_registrations(tenant_id,user_id,package_id,course_version_id) values(${user.tid},${user.sub},${p.id},${version}) returning *`;
      }
      const old = await tx<
        Session[]
      >`update package_sessions set abandoned_at=now() where registration_id=${r!.id} and unit_id=${u.id} and terminated_at is null and abandoned_at is null returning *`;
      for (const s of old)
        if (p.manifest.kind === "cmi5")
          await lmsStatement(
            deps,
            { tx, tenantId: user.tid, s, r: r!, p, u },
            "https://w3id.org/xapi/adl/verbs/abandoned",
            {
              duration:
                "PT" +
                Math.max(0, Math.round(((s.lastTimestamp ?? new Date()).getTime() - s.createdAt.getTime()) / 1000)) +
                "S",
            },
          );
      const [s] = await tx<
        Session[]
      >`insert into package_sessions(tenant_id,registration_id,unit_id) values(${user.tid},${r!.id},${u.id}) returning *`;
      if (p.manifest.kind === "cmi5")
        await lmsStatement(deps, { tx, tenantId: user.tid, s: s!, r: r!, p, u }, VERB + "launched");
      await deps.checkCompletion({ tx, tenantId: user.tid, r: r!, p, user, ctx, session: s! });
      return { s: s!, r: r!, p, u, user, courseId: ctx.courseId };
    });
    const { s, r, p, u, user, courseId } = launched;
    const token = Buffer.from(s.id + ":" + random()).toString("base64");
    const credential: Credential = { tenantId: user.tid, user, sessionId: s.id };
    await redis.set("standards:lrs:" + token, JSON.stringify(credential), "EX", 4 * 3600);
    const ticket = random();
    await redis.set("standards:fetch:" + ticket, token, "EX", 300);
    const contentToken = signMediaToken(config.keys.media, p.id, user.tid, 4 * 3600, "learning_package");
    // A key of this launch in the path (ADR 0337): the package's own fetch() from its opaque-origin frame
    // carries no cookie. It holds the person's sign-in and is checked against it at every request.
    const launchKey = random(),
      left = Math.floor(((req.user as { exp?: number }).exp ?? Date.now() / 1000 + 4 * 3600) - Date.now() / 1000);
    await redis.set(launchKeyName(launchKey), JSON.stringify(req.user), "EX", Math.max(1, Math.min(4 * 3600, left)));
    const packageUrl = config.scorm.contentUrl + "/scorm/standards/" + contentToken + "~" + launchKey + "/";
    const actor = actorOf(config, user.tid, user.sub, p.id);
    const params = { endpoint, registration: r.id, activityId: activity(p, u), actor: JSON.stringify(actor) };
    let url: URL;
    if (p.manifest.kind === "h5p") {
      url = new URL(packageUrl + "__h5p");
      url.hash = new URLSearchParams({ ...params, auth: "Basic " + token, sessionId: s.id }).toString();
    } else {
      url = new URL(u.href, packageUrl);
      for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
      if (p.manifest.kind === "cmi5") url.searchParams.set("fetch", base + "/fetch/" + ticket);
      else url.searchParams.set("auth", "Basic " + token);
    }
    // Our package files open through the content host's session page, which sets its media cookie first
    // (ADR 0337); an AU elsewhere opens as it is.
    const origin = new URL(config.scorm.contentUrl).origin;
    const href =
      url.origin === origin
        ? contentSessionUrl(origin, await contentTicket(redis, req.user), url.pathname + url.search + url.hash)
        : url.href;
    return {
      url: href,
      sessionId: s.id,
      registrationId: r.id,
      kind: p.manifest.kind,
      units: p.manifest.units.map((u) => ({ id: u.id, title: u.title })),
      unitId: u.id,
      returnUrl: config.webUrl + "/learn/" + courseId + "/" + id,
    };
  });
}
