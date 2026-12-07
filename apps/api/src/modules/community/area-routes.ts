/** Areas, the organisation's switch, and creative work on the board. */
import { SaveCommunityArea, SaveCommunityOrgSettings, UpdateCommunityArea } from "@academy/contracts";
import { areaFor, orgAdmin } from "../../community/access.js";
import { forbidden, HttpError, notFound, parseBody } from "../../errors.js";

import type { CommunityContext } from "./context.js";
import { Id, areaJson } from "./shared.js";

// ── Areas and the organisation's switch ──
export function postAreasRoute(c: CommunityContext) {
  const { app, sql, authed, actorOf } = c;
  app.post("/v1/community/areas", authed, async (req, reply) => {
    const a = await actorOf(req),
      body = parseBody(SaveCommunityArea, req.body);
    let tenant: string | null = null,
      classId: string | null = null;
    // The general areas are the console's to make and change (ADR 0450).
    if (body.kind === "general") throw forbidden();
    else if (body.kind === "organisation") {
      if (!orgAdmin(a)) throw forbidden();
      tenant = a.tenantId;
    } else {
      if (!body.classId || !a.userId) throw forbidden();
      const [c] = await sql<
        { tenantId: string }[]
      >`select c.tenant_id from classes c join class_members cm on cm.class_id = c.id
        where c.id = ${body.classId} and cm.user_id = ${a.userId} and cm.role = 'teacher' and c.archived_at is null`;
      if (!c) throw forbidden();
      [tenant, classId] = [c.tenantId, body.classId];
      const [exists] = await sql`select 1 from community_areas where class_id = ${classId}`;
      if (exists) throw new HttpError(409, "community_area_exists", "this class has its area already");
    }
    const [count] = await sql<
      { n: number }[]
    >`select count(*)::int as n from community_areas where kind = ${body.kind} and tenant_id is not distinct from ${tenant}::uuid`;
    if (count!.n >= 100) throw new HttpError(409, "community_limit", "at most 100 areas here");
    const [created] = await sql<
      { id: string }[]
    >`insert into community_areas (kind, tenant_id, class_id, title, description, moderators_post, questions, position, created_by)
      values (${body.kind}, ${tenant}, ${classId}, ${body.title}, ${body.description}, ${body.moderatorsPost}, ${body.questions}, ${count!.n}, ${a.accountId}) returning id`;
    return reply.status(201).send({ area: await areaJson(sql, a, await areaFor(sql, a, created!.id)) });
  });
}

export function patchAreasRoute(c: CommunityContext) {
  const { app, sql, authed, actorOf } = c;
  app.patch("/v1/community/areas/:id", authed, async (req) => {
    const a = await actorOf(req),
      { id } = Id.parse(req.params),
      body = parseBody(UpdateCommunityArea, req.body);
    const area = await areaFor(sql, a, id);
    // The general areas are the console's to change (ADR 0450); named moderators moderate their content.
    if (area.kind === "general" || !area.moderates) throw forbidden();
    await sql`update community_areas set title = ${body.title ?? area.title}, description = ${body.description ?? area.description},
      moderators_post = ${body.moderatorsPost ?? area.moderatorsPost}, questions = ${body.questions ?? area.questions},
      archived = ${body.archived ?? area.archived}, position = ${body.position ?? area.position} where id = ${id}`;
    return { area: await areaJson(sql, a, await areaFor(sql, a, id)) };
  });
}

export function putSettingsRoute(c: CommunityContext) {
  const { app, sql, authed, actorOf } = c;
  app.put("/v1/community/settings", authed, async (req) => {
    const a = await actorOf(req),
      body = parseBody(SaveCommunityOrgSettings, req.body);
    if (!orgAdmin(a)) throw forbidden();
    const [old] = await sql<
      { translate: boolean }[]
    >`select translate from community_org_settings where tenant_id = ${a.tenantId}`;
    const translate = body.translate ?? old?.translate ?? true;
    await sql`insert into community_org_settings (tenant_id, translate, updated_by) values (${a.tenantId}, ${translate}, ${a.accountId})
      on conflict (tenant_id) do update set translate = excluded.translate, updated_by = excluded.updated_by, updated_at = now()`;
    return { ok: true, translate };
  });
}

/** The area of a Creative Space class room, made on its first call by a member of the room. */
export function getCreativeRoute(c: CommunityContext) {
  const { app, sql, authed, actorOf } = c;
  app.get("/v1/community/creative/:id", authed, async (req) => {
    const a = await actorOf(req),
      { id } = Id.parse(req.params);
    const [space] = await sql<{ id: string; title: string; kind: string; tenantId: string | null }[]>`
      select s.id, s.title, s.kind, s.tenant_id from creative_spaces s join creative_members m on m.space_id = s.id
      where s.id = ${id} and m.status = 'active' and m.role in ('owner', 'trainer', 'student', 'viewer')
        and case when s.scope = 'platform' then m.account_id = ${a.accountId} and ${a.tenantId}::uuid is null else m.user_id = ${a.userId}::uuid end`;
    if (!space) throw notFound("creative space");
    if (space.kind !== "class") throw new HttpError(409, "community_not_class", "only class rooms have an area");
    await sql`insert into community_areas (kind, tenant_id, space_id, title) values ('creative', ${space.tenantId}, ${space.id}, ${space.title.slice(0, 120)})
      on conflict (space_id) do nothing`;
    const [area] = await sql<{ id: string }[]>`select id from community_areas where space_id = ${space.id}`;
    return { area: await areaJson(sql, a, await areaFor(sql, a, area!.id)) };
  });
}
