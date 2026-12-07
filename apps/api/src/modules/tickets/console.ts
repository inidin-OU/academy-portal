import type { Sql } from "../../db/client.js";
import { HttpError } from "../../errors.js";

/*
 * The ticket system is the admin console's (its ADR 0004, here ADR 0457): its tables are in the
 * console's schema `platform`, and the portal reaches them only through the console's functions,
 * which keep the rules of who sees and does what. Each call names who asks (the viewer, as this
 * portal signed them in); results carry people's ids, which the portal turns into names itself.
 * The functions' errors (SQLSTATE TK400/403/404/409) become the matching HTTP answers.
 */

export interface Viewer {
  accountId: string | null;
  userId: string | null;
  tenantId: string | null;
  orgAdmin: boolean;
  platformLearner: boolean;
  name: string;
}

const CODES: Record<string, [number, string]> = {
  TK400: [400, "bad_request"],
  TK403: [403, "forbidden"],
  TK404: [404, "not_found"],
  TK409: [409, "conflict"],
};

/** Calls platform.<fn>(…) with jsonb for objects; maps the console's errors to HTTP. */
export async function ticketCall<T>(sql: Sql, fn: string, ...args: unknown[]): Promise<T> {
  if (!/^tickets?_[a-z_]+$/.test(fn)) throw new Error(`not a ticket function: ${fn}`);
  // Objects go as they are: postgres.js serialises a parameter it knows as jsonb itself (a string
  // would end up a JSON string). Nothing undefined goes to the database.
  const params = args.map((a) => (a === undefined ? null : a));
  const casts = args.map((a, i) =>
    a !== null && typeof a === "object" && !Array.isArray(a) && !(a instanceof Date)
      ? `$${i + 1}::jsonb`
      : Array.isArray(a)
        ? `$${i + 1}::uuid[]`
        : `$${i + 1}`,
  );
  try {
    const rows = await sql.unsafe<{ r: T }[]>(`select platform.${fn}(${casts.join(", ")}) as r`, params as never[]);
    return (rows[0]?.r ?? null) as T;
  } catch (err) {
    const code = (err as { code?: string }).code ?? "";
    const known = CODES[code];
    // A function names a more precise code in the hint (e.g. ticket_closed).
    const hint = (err as { hint?: string }).hint;
    if (known)
      throw new HttpError(known[0], hint && /^[a-z_]{3,40}$/.test(hint) ? hint : known[1], (err as Error).message);
    throw err;
  }
}

/** A ticket as the console returns it (people as ids). */
export interface ConsoleTicket {
  id: string;
  number: number;
  tenantId: string | null;
  reporterAccountId: string | null;
  reporterUserId: string | null;
  queue: "organisation" | "platform";
  escalated: boolean;
  subject: string;
  category: string;
  priority: "low" | "normal" | "high" | "urgent";
  status: "new" | "open" | "waiting" | "resolved" | "closed";
  assigneeAccountId: string | null;
  context: Record<string, string>;
  createdAt: string;
  updatedAt: string;
  firstResponseAt: string | null;
  resolvedAt: string | null;
  rating: number | null;
  ratingComment: string | null;
  mergedInto: { id: string; number: number } | null;
}

export interface ConsoleTicketView extends ConsoleTicket {
  access: {
    reporter: boolean;
    handler: "organisation" | "platform" | null;
    readOnly: boolean;
    canEscalate: boolean;
    canRate: boolean;
  };
  messages: {
    id: string;
    side: "reporter" | "organisation" | "platform";
    authorAccountId: string | null;
    authorUserId: string | null;
    body: string;
    internal: boolean;
    createdAt: string;
    files: { id: string; filename: string; contentType: string; sizeBytes: number }[];
  }[];
  events: {
    kind: string;
    value: string | null;
    actorAccountId: string | null;
    actorUserId: string | null;
    at: string;
  }[];
}

/** A ticket the portal files by itself (a reported message, a server alert, a privacy notice, an order …). */
export interface FiledTicket {
  tenantId: string | null;
  reporterAccountId: string | null;
  reporterUserId: string | null;
  reporterName: string;
  queue: "organisation" | "platform";
  subject: string;
  category: string;
  priority: "low" | "normal" | "high" | "urgent";
  body: string;
  context: Record<string, string>;
}

export const fileTicketInConsole = (sql: Sql, t: FiledTicket) =>
  ticketCall<{ id: string; number: number; messageId: string }>(sql, "ticket_file", t);

/** A line of the reporter's side on a ticket the portal filed, closing it when `close`. */
export const noteTicket = (
  sql: Sql,
  ticketId: string,
  p: { body: string; authorAccountId?: string | null; authorUserId?: string | null; close?: boolean },
) => ticketCall<{ messageId: string; closed: boolean }>(sql, "ticket_note", ticketId, p);

/** Numbers and states of tickets by id (an order's ticket, a notice's ticket …). */
export type TicketRefs = Record<
  string,
  { number: number; status: string; reporterUserId: string | null; category: string; context: Record<string, string> }
>;
export const ticketRefs = (sql: Sql, ids: string[]): Promise<TicketRefs> =>
  ids.length ? ticketCall<TicketRefs>(sql, "ticket_refs", ids) : Promise.resolve({});

/** Where the portal's pages are, for the links in the ticket mails the console sends. */
export const notePortalWebUrl = (sql: Sql, webUrl: string) => sql`
  insert into platform_settings (key, value) values ('portalWebUrl', ${sql.json(webUrl)})
  on conflict (key) do update set value = excluded.value, updated_at = now()
  where platform_settings.value is distinct from excluded.value`;
