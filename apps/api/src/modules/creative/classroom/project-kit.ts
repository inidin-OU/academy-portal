/** A project's kit in a room: the packages for its participants and how far each one has got. */
import type { FastifyInstance } from "fastify";
import { UpdateKitPackage, type KitPackage, type ProjectKit } from "@academy/contracts";
import type { Sql, Tx } from "../../../db/client.js";
import { forbidden, HttpError, notFound, parseBody } from "../../../errors.js";
import { creativeActor, creativeEvent, withCreative } from "../access.js";
import { loadKitVersion, packingList, selfSourced } from "./kit-versions.js";
import { PackageId, ProjectId, project, type ClassroomContext } from "./shared.js";

/** Participants of the room who get a package: its active students. */
export async function participants(tx: Tx, id: string) {
  return tx<{ id: string; name: string | null; accountId: string | null }[]>`
      select m.id, creative_member_name(m.id) as name, u.account_id
      from creative_members m left join users u on u.id = m.user_id
      where m.space_id = ${id} and m.status = 'active' and m.role = 'student' order by name limit 200`;
}
async function hasAddress(sql: Sql, accountIds: string[]): Promise<Set<string>> {
  if (!accountIds.length) return new Set();
  const rows = await sql<
    { accountId: string }[]
  >`select account_id from account_addresses where account_id in ${sql(accountIds)}`;
  return new Set(rows.map((r) => r.accountId));
}

export function registerProjectKit(app: FastifyInstance, { sql, authed }: ClassroomContext) {
  app.get(
    "/v1/creative/spaces/:id/projects/:projectId/kit",
    authed,
    async (req): Promise<{ kit: ProjectKit | null }> => {
      const { id, projectId } = ProjectId.parse(req.params);
      const actor = await creativeActor(sql, req.user);
      const found = await withCreative(sql, actor, async (tx) => {
        const { space, project: p } = await project(tx, id, projectId);
        if (!p.kitVersionId) return null;
        const kit = await loadKitVersion(tx, p.kitVersionId);
        if (!kit) return null;
        const manages = ["owner", "trainer"].includes(space.role);
        const people = await participants(tx, id);
        if (kit.delivery === "self") return { kit, manages, people, rows: [] };
        // A trainer's first look lays out a package for everyone; later members get theirs the same way.
        if (manages && space.status === "active" && !p.archived && people.length)
          await tx`
        insert into creative_kit_packages (project_id, member_id) select ${projectId}, m from unnest(${people.map((x) => x.id)}::uuid[]) m
        on conflict do nothing`;
        const rows = await tx<{ memberId: string; status: KitPackage["status"]; problem: string; me: boolean }[]>`
        select k.member_id, k.status, k.problem, k.member_id = creative_current_member_id(${id}) as me
        from creative_kit_packages k where k.project_id = ${projectId}`;
        return { kit, manages, people, rows };
      });
      if (!found) return { kit: null };
      const { kit, manages, people, rows } = found;
      if (kit.delivery === "self") return { kit: { kit, packing: [], packages: [], totalCents: null } };
      const status = new Map(rows.map((r) => [r.memberId, r]));
      const addressed = manages
        ? await hasAddress(
            sql,
            people.flatMap((x) => (x.accountId ? [x.accountId] : [])),
          )
        : new Set<string>();
      // Package rows are RLS-bound: a participant reads only their own.
      const packages: KitPackage[] = (manages ? people : people.filter((x) => status.get(x.id)?.me)).map((x) => {
        const r = status.get(x.id);
        return {
          memberId: x.id,
          name: x.name,
          status: r?.status ?? "open",
          problem: r?.problem ?? "",
          me: r?.me ?? false,
          hasAddress: manages ? (x.accountId ? addressed.has(x.accountId) : false) : null,
        };
      });
      // A participant without a package row yet still sees their own, as open.
      if (!manages && !packages.length) {
        const [mine] = await withCreative(
          sql,
          actor,
          (tx) => tx<{ id: string }[]>`select creative_current_member_id(${id}) as id`,
        );
        const me = people.find((x) => x.id === mine?.id);
        if (me)
          packages.push({ memberId: me.id, name: me.name, status: "open", problem: "", me: true, hasAddress: null });
      }
      return {
        kit: {
          kit,
          packing: manages ? packingList(kit.items, people.length) : [],
          packages,
          totalCents: manages && kit.totalCents !== null ? kit.totalCents * people.length : null,
        },
      };
    },
  );
}

export function registerKitPackages(app: FastifyInstance, { sql, authed }: ClassroomContext) {
  /** Trainers mark a package sent (or open again); its participant marks it received or reports a problem. */
  app.put("/v1/creative/spaces/:id/projects/:projectId/kit/packages/:memberId", authed, async (req) => {
    const { id, projectId, memberId } = PackageId.parse(req.params);
    const body = parseBody(UpdateKitPackage, req.body);
    const actor = await creativeActor(sql, req.user);
    await withCreative(sql, actor, async (tx) => {
      const { space, project: p } = await project(tx, id, projectId);
      if (!p.kitVersionId) throw notFound("kit");
      if (space.status !== "active") throw new HttpError(409, "archived", "this space is archived");
      if ((await loadKitVersion(tx, p.kitVersionId))?.delivery === "self") throw selfSourced();
      const manages = ["owner", "trainer"].includes(space.role);
      const [me] = await tx<{ id: string }[]>`select creative_current_member_id(${id}) as id`;
      const own = me?.id === memberId;
      if (
        manages
          ? !["open", "sent"].includes(body.status) && !own
          : !own || !["received", "problem"].includes(body.status)
      )
        throw forbidden();
      const [member] =
        await tx`select id from creative_members where id = ${memberId} and space_id = ${id} and status = 'active' and role = 'student'`;
      if (!member) throw notFound("participant");
      const problem = body.status === "problem" ? body.problem : "";
      if (body.status === "problem" && !problem)
        throw new HttpError(400, "creative_kit_problem", "describe what is missing or broken");
      const rows =
        await tx`update creative_kit_packages set status = ${body.status}, problem = ${problem}, updated_at = now()
        where project_id = ${projectId} and member_id = ${memberId}`;
      if (!rows.count) {
        if (!manages) throw new HttpError(409, "creative_kit_pending", "your trainer has not sent the kits yet");
        await tx`insert into creative_kit_packages (project_id, member_id, status, problem) values (${projectId}, ${memberId}, ${body.status}, ${problem})`;
      }
      await creativeEvent(tx, actor, space, "kit.package", projectId);
    });
    return { ok: true };
  });
}
