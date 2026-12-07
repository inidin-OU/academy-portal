/** A team's own routes: the list, creating one, one team, changing it and deleting it with the roles it gave. */
import type { FastifyInstance } from "fastify";
import { CreateTeamRequest, UpdateTeamRequest, type Role, type TeamDetail, type TeamSummary } from "@academy/contracts";
import { isUniqueViolation, withTenant } from "../../../db/client.js";
import { HttpError, notFound, parseBody } from "../../../errors.js";
import { audit } from "../../../compliance/audit.js";
import { grantRole, withdrawRole } from "../records.js";
import { syncDirectoryTeam } from "../directory.js";
import { directoryConnection } from "./directory-groups.js";
import { assertMayChangeRolesOf, detail, IdParams, teams, toSummary, type TeamContext } from "./shared.js";

/** The list of teams, creating a team (manual or from a directory group) and one team. */
export function registerTeamListCreateRead(app: FastifyInstance, { deps, sql, admins, readers }: TeamContext) {
  app.get("/v1/teams", readers, async (req): Promise<{ teams: TeamSummary[] }> => ({
    teams: (await withTenant(sql, { tenantId: req.user.tid }, (tx) => teams(tx))).map(toSummary),
  }));

  app.post("/v1/teams", admins, async (req, reply) => {
    const body = parseBody(CreateTeamRequest, req.body);
    const user = req.user;
    try {
      const id = await withTenant(sql, { tenantId: user.tid }, async (tx) => {
        const source = body.directory
          ? (await directoryConnection(tx, body.directory.connectionId)).provider === "google"
            ? "google"
            : "entra"
          : "manual";
        const [t] = await tx<{ id: string }[]>`
          insert into teams (tenant_id, name, description, grants_role, created_by, source, connection_id, external_id)
          values (${user.tid}, ${body.name}, ${body.description}, ${body.grantsRole}, ${user.sub},
                  ${source}, ${body.directory?.connectionId ?? null}, ${body.directory?.groupId ?? null}) returning id
        `;
        await audit(tx, {
          tenantId: user.tid,
          actorId: user.sub,
          action: "team.created",
          target: `team:${t!.id}`,
          details: body.directory ? { group: body.directory.groupId } : {},
        });
        return t!.id;
      });
      // Members of a directory team come from the directory right away.
      if (body.directory) await syncDirectoryTeam({ ...deps, log: req.log }, user.tid, id);
      return reply.status(201).send({ team: await withTenant(sql, { tenantId: user.tid }, (tx) => detail(tx, id)) });
    } catch (err) {
      if (isUniqueViolation(err)) throw new HttpError(409, "team_exists", "a team with this name already exists");
      throw err;
    }
  });

  app.get("/v1/teams/:id", readers, async (req): Promise<{ team: TeamDetail }> => {
    const { id } = IdParams.parse(req.params);
    return { team: await withTenant(sql, { tenantId: req.user.tid }, (tx) => detail(tx, id)) };
  });
}

/** Changing a team and the role it grants, and deleting it: the role it gave goes with it. */
export function registerTeamChanges(app: FastifyInstance, { sql, admins, signOut }: TeamContext) {
  app.patch("/v1/teams/:id", admins, async (req) => {
    const { id } = IdParams.parse(req.params);
    const body = parseBody(UpdateTeamRequest, req.body);
    const user = req.user;
    const changed: string[] = [];
    try {
      const team = await withTenant(sql, { tenantId: user.tid }, async (tx) => {
        const [t] = await tx<{ grantsRole: Role | null }[]>`select grants_role from teams where id = ${id} for update`;
        if (!t) throw notFound("team");
        await tx`
          update teams set name = coalesce(${body.name ?? null}, name), description = coalesce(${body.description ?? null}, description),
            grants_role = ${body.grantsRole !== undefined ? body.grantsRole : t.grantsRole}
          where id = ${id}
        `;
        if (body.grantsRole !== undefined && body.grantsRole !== t.grantsRole) {
          // The members swap the old role for the new one.
          const members = (await tx<{ userId: string }[]>`select user_id from team_members where team_id = ${id}`).map(
            (m) => m.userId,
          );
          await assertMayChangeRolesOf(tx, user, members);
          for (const m of members) {
            const lost = await withdrawRole(tx, id, m, { actorId: user.sub });
            const got = body.grantsRole
              ? await grantRole(
                  tx,
                  { tenantId: user.tid, teamId: id, role: body.grantsRole, userId: m },
                  { actorId: user.sub },
                )
              : false;
            if (lost || got) changed.push(m);
          }
        }
        await audit(tx, {
          tenantId: user.tid,
          actorId: user.sub,
          action: "team.changed",
          target: `team:${id}`,
          details: {
            fields: Object.keys(body),
            ...(body.grantsRole !== undefined && body.grantsRole !== t.grantsRole
              ? { grantsRole: { from: t.grantsRole, to: body.grantsRole } }
              : {}),
          },
        });
        return detail(tx, id);
      });
      await signOut(changed);
      return { team };
    } catch (err) {
      if (isUniqueViolation(err)) throw new HttpError(409, "team_exists", "a team with this name already exists");
      throw err;
    }
  });

  app.delete("/v1/teams/:id", admins, async (req, reply) => {
    const { id } = IdParams.parse(req.params);
    const user = req.user;
    const changed: string[] = [];
    await withTenant(sql, { tenantId: user.tid }, async (tx) => {
      const [t] = await tx`select 1 from teams where id = ${id} for update`;
      if (!t) throw notFound("team");
      const [kept] = await tx`
        select 1 from training_records r join training_requirements q on q.id = r.requirement_id where q.team_id = ${id} limit 1
      `;
      if (kept)
        throw new HttpError(
          409,
          "team_has_records",
          "this team has training records; remove its members and requirements instead",
        );
      const [role] = await tx<{ grantsRole: Role | null }[]>`select grants_role from teams where id = ${id}`;
      if (role?.grantsRole)
        await assertMayChangeRolesOf(
          tx,
          user,
          (await tx<{ userId: string }[]>`select user_id from team_members where team_id = ${id}`).map((m) => m.userId),
        );
      for (const m of await tx<{ userId: string }[]>`select user_id from team_members where team_id = ${id}`) {
        if (await withdrawRole(tx, id, m.userId, { actorId: user.sub })) changed.push(m.userId);
      }
      // A role kept for the last administrator stays explained by its grant: the team can't go with it.
      const [keptGrant] = await tx`select 1 from team_role_grants where team_id = ${id} limit 1`;
      if (keptGrant)
        throw new HttpError(
          409,
          "last_admin",
          "the organisation's last administrator holds the role through this team; make someone else an administrator first",
        );
      await tx`delete from teams where id = ${id}`;
      await audit(tx, { tenantId: user.tid, actorId: user.sub, action: "team.removed", target: `team:${id}` });
    });
    await signOut(changed);
    return reply.status(204).send();
  });
}
