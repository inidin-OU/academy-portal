/** The inbox's contact list: the people the caller knows, grouped by class, course, live session and team. */
import type { InboxContacts, InboxPerson, Role } from "@academy/contracts";
import { withTenant, type Tx } from "../../../db/client.js";
import type { InboxRoutesContext } from "./shared.js";

/** Registers the contact list, which the inbox shows next to the people search. */
export function registerInboxContactsRoute(ctx: InboxRoutesContext) {
  const { app, sql, authed } = ctx;

  /** The people the caller knows from their classes, courses, live sessions and team, and the administrators. */
  app.get("/v1/inbox/contacts", authed, async (req): Promise<InboxContacts> => {
    const user = req.user;
    return withTenant(sql, { tenantId: user.tid }, async (tx) => {
      const [me] = await tx<
        { external: boolean; managerId: string | null }[]
      >`select external, manager_id from users where id = ${user.sub}`;
      const catalog = me?.external ?? false;
      const present = tx`u.erased_at is null and u.suspended_at is null and u.id <> ${user.sub}`;
      const person = (r: { userId: string; name: string; roles: Role[] }): InboxPerson => ({
        id: r.userId,
        name: r.name,
        roles: r.roles,
      });
      /** Rows of (group, person) into groups in their order, each person once per group. */
      const grouped = <R extends { id: string; userId: string; name: string; roles: Role[] }>(rows: R[]) => {
        const out = new Map<string, { first: R; people: R[] }>();
        for (const r of rows) {
          const g = out.get(r.id) ?? { first: r, people: [] };
          if (!g.people.some((x) => x.userId === r.userId)) g.people.push(r);
          out.set(r.id, g);
        }
        return [...out.values()];
      };

      const classRows = await tx<
        { id: string; title: string; userId: string; name: string; roles: Role[]; role: "teacher" | "learner" }[]
      >`
        select c.id, c.name as title, u.id as user_id, u.name, u.roles, m.role
        from class_members mine join classes c on c.id = mine.class_id
        join class_members m on m.class_id = c.id join users u on u.id = m.user_id
        where mine.user_id = ${user.sub} and ${present}
        order by c.name, u.name
      `;
      const courseRows = await tx<{ id: string; title: string; userId: string; name: string; roles: Role[] }[]>`
        select co.id, co.title, u.id as user_id, u.name, u.roles
        from course_enrollments e join courses co on co.id = e.course_id
        join lateral (
          select co.created_by as user_id
          union
          select t.user_id from course_class_assignments a
          join class_members t on t.class_id = a.class_id and t.role = 'teacher'
          join class_members l on l.class_id = a.class_id and l.user_id = ${user.sub}
          where a.course_id = co.id
        ) tr on true
        join users u on u.id = tr.user_id
        where e.user_id = ${user.sub} and e.status = 'active' and co.status <> 'archived' and ${present}
        order by co.title, u.name
      `;
      const liveRows = await tx<{ id: string; title: string; userId: string; name: string; roles: Role[] }[]>`
        select s.id, s.title, u.id as user_id, u.name, u.roles
        from live_registrations r join live_sessions s on s.id = r.session_id join users u on u.id = s.host_id
        where r.user_id = ${user.sub} and r.status = 'active' and s.status <> 'ended' and ${present}
        order by s.scheduled_start, u.name
      `;
      const people = async (where: ReturnType<Tx>) =>
        (
          await tx<{ userId: string; name: string; roles: Role[] }[]>`
          select u.id as user_id, u.name, u.roles from users u where ${present} and ${where} order by u.name limit 200
        `
        ).map(person);

      const team = catalog
        ? null
        : {
            manager: me?.managerId ? ((await people(tx`u.id = ${me.managerId}`))[0] ?? null) : null,
            reports: await people(tx`u.manager_id = ${user.sub}`),
            peers: me?.managerId ? await people(tx`u.manager_id = ${me.managerId}`) : [],
          };
      return {
        classes: grouped(classRows).map((g) => ({
          id: g.first.id,
          name: g.first.title,
          teachers: g.people.filter((p) => p.role === "teacher").map(person),
          learners: g.people.filter((p) => p.role === "learner").map(person),
        })),
        courses: grouped(courseRows).map((g) => ({
          id: g.first.id,
          title: g.first.title,
          trainers: g.people.map(person),
        })),
        liveSessions: grouped(liveRows).map((g) => ({
          id: g.first.id,
          title: g.first.title,
          hosts: g.people.map(person),
        })),
        team,
        admins: catalog ? [] : await people(tx`u.roles && array['global_admin', 'org_admin']`),
        searchesColleagues: !catalog,
      };
    });
  });
}
