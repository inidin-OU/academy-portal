/**
 * How the ticket routes see a request and show a ticket: the viewer's capacities, the people and organisations a
 * ticket names (the console keeps only their ids) and its deadlines.
 */
import type { FastifyRequest } from "fastify";
import {
  can,
  TICKET_SLA_HOURS,
  type TicketAccess,
  type TicketCategory,
  type TicketDetail,
  type TicketEvent,
  type TicketPerson,
  type TicketSla,
  type TicketSummary,
} from "@academy/contracts";
import type { Sql } from "../../db/client.js";
import { accountIdOf } from "../../auth/accounts.js";
import { ticketCall, type ConsoleTicket, type ConsoleTicketView, type Viewer } from "./console.js";

const HOUR = 3_600_000;

/**
 * The deadlines of TICKET_SLA_HOURS still open, and which passed; nothing runs while the ticket waits for its
 * reporter.
 */
function slaOf(t: ConsoleTicket, now = Date.now()): TicketSla {
  const hours = TICKET_SLA_HOURS[t.priority];
  const settled = t.status === "resolved" || t.status === "closed";
  const created = new Date(t.createdAt).getTime();
  const respondBy = !t.firstResponseAt && !settled ? new Date(created + hours.response * HOUR) : null;
  const resolveBy = !settled ? new Date(created + hours.resolution * HOUR) : null;
  const overdue =
    t.status === "waiting"
      ? null
      : respondBy && respondBy.getTime() < now
        ? "response"
        : resolveBy && resolveBy.getTime() < now
          ? "resolution"
          : null;
  return { respondBy: respondBy?.toISOString() ?? null, resolveBy: resolveBy?.toISOString() ?? null, overdue };
}

/** Who is asking, and in which capacities. */
type Me = Viewer;

/** Names and addresses of the people a ticket names (the console keeps only their ids). */
async function peopleOf(sql: Sql, accounts: (string | null)[], users: (string | null)[]) {
  const a = [...new Set(accounts.filter((x): x is string => !!x))];
  const u = [...new Set(users.filter((x): x is string => !!x))];
  const acc = a.length
    ? await sql<
        { id: string; name: string; email: string }[]
      >`select id, name, email from accounts where id in ${sql(a)}`
    : [];
  const usr = u.length
    ? await sql<{ id: string; name: string; email: string }[]>`select id, name, email from users where id in ${sql(u)}`
    : [];
  const byAccount = new Map(acc.map((x) => [x.id, { name: x.name, email: x.email }]));
  const byUser = new Map(usr.map((x) => [x.id, { name: x.name, email: x.email }]));
  return (accountId: string | null, userId: string | null): TicketPerson | null =>
    (userId ? byUser.get(userId) : undefined) ?? (accountId ? byAccount.get(accountId) : undefined) ?? null;
}

async function tenantNames(sql: Sql, ids: (string | null)[]) {
  const t = [...new Set(ids.filter((x): x is string => !!x))];
  const rows = t.length
    ? await sql<{ id: string; name: string }[]>`select id, name from tenants where id in ${sql(t)}`
    : [];
  return new Map(rows.map((r) => [r.id, r.name]));
}

/** The viewer of a request and the tickets as the routes answer them, built once per registration on `sql`. */
export function ticketViews(sql: Sql) {
  async function me(req: FastifyRequest): Promise<Me> {
    const u = req.user;
    const accountId = await accountIdOf(sql, u);
    const tenantId = u.kind === "account" || !u.tid ? null : u.tid;
    const [member] = tenantId
      ? await sql<{ external: boolean }[]>`select external from users where id = ${u.sub} and tenant_id = ${tenantId}`
      : [];
    const external = !!member?.external;
    return {
      accountId,
      userId: tenantId ? u.sub : null,
      tenantId,
      name: u.name,
      orgAdmin: !!tenantId && !external && can(u, "manageOrg"),
      platformLearner: !tenantId || external,
    };
  }

  async function summaries(rows: ConsoleTicket[]): Promise<TicketSummary[]> {
    const who = await peopleOf(
      sql,
      rows.flatMap((t) => [t.reporterAccountId, t.assigneeAccountId]),
      rows.map((t) => t.reporterUserId),
    );
    const orgs = await tenantNames(
      sql,
      rows.map((t) => t.tenantId),
    );
    return rows.map((t) => {
      const assignee = t.assigneeAccountId ? who(t.assigneeAccountId, null) : null;
      return {
        id: t.id,
        number: Number(t.number),
        subject: t.subject,
        category: t.category as TicketCategory,
        priority: t.priority,
        status: t.status,
        queue: t.queue,
        escalated: t.escalated,
        organisation: t.tenantId ? { id: t.tenantId, name: orgs.get(t.tenantId) ?? "" } : null,
        reporter: who(t.reporterAccountId, t.reporterUserId) ?? { name: "", email: "" },
        assignee: t.assigneeAccountId
          ? { accountId: t.assigneeAccountId, name: assignee?.name ?? "", email: assignee?.email ?? "" }
          : null,
        sla: slaOf(t),
        rating: t.rating,
        mergedInto: t.mergedInto ? { id: t.mergedInto.id, number: Number(t.mergedInto.number) } : null,
        createdAt: new Date(t.createdAt).toISOString(),
        updatedAt: new Date(t.updatedAt).toISOString(),
      };
    });
  }

  async function detail(v: ConsoleTicketView): Promise<TicketDetail> {
    const [summary] = await summaries([v]);
    const who = await peopleOf(
      sql,
      [...v.messages.map((m) => m.authorAccountId), ...v.events.map((e) => e.actorAccountId)],
      [...v.messages.map((m) => m.authorUserId), ...v.events.map((e) => e.actorUserId)],
    );
    return {
      ...(summary as TicketSummary),
      context: v.context,
      ratingComment: v.ratingComment,
      messages: v.messages.map((m) => ({
        id: m.id,
        side: m.side,
        author: who(m.authorAccountId, m.authorUserId),
        body: m.body,
        internal: m.internal,
        files: m.files.map((f) => ({
          id: f.id,
          filename: f.filename,
          contentType: f.contentType,
          sizeBytes: Number(f.sizeBytes),
        })),
        createdAt: new Date(m.createdAt).toISOString(),
      })),
      events: v.events.map((e) => ({
        kind: e.kind as TicketEvent["kind"],
        value: e.value,
        actor: who(e.actorAccountId, e.actorUserId),
        at: new Date(e.at).toISOString(),
      })),
      access: v.access as TicketAccess,
    };
  }

  const view = (m: Me, id: string) => ticketCall<ConsoleTicketView>(sql, "ticket_view", m, id);
  const shown = async (m: Me, id: string) => ({ ticket: await detail(await view(m, id)) });
  return { me, summaries, view, shown };
}

/** The viewer of a request and the ticket answers, as ticketViews builds them. */
export type TicketViews = ReturnType<typeof ticketViews>;
