/**
 * The trainer an automation acts for: found among the organisation's active trainers, and portal calls made as them.
 */
import type { FastifyInstance } from "fastify";
import type { Role } from "@academy/contracts";
import type { Tx } from "../../db/client.js";
import { HttpError, notFound } from "../../errors.js";

/** A trainer of the organisation, with what a session made for them carries. */
export interface Trainer {
  id: string;
  tenantId: string;
  roles: Role[];
  name: string;
  email: string;
  accountId: string | null;
}

/** An active trainer of the organisation: whom a course or a course run is made for, and who acts for it. */
export async function findTrainer(tx: Tx, where: { id?: string; email?: string }): Promise<Trainer> {
  const [t] = await tx<Trainer[]>`
    select id, tenant_id, roles, name, email, account_id from users
    where ${where.id ? tx`id = ${where.id}` : tx`lower(email) = ${where.email!.toLowerCase()}`}
      and erased_at is null and suspended_at is null and not external`;
  if (!t) throw notFound("trainer");
  if (!t.roles.includes("trainer"))
    throw new HttpError(409, "not_a_trainer", "courses are made for a trainer of the organisation");
  return t;
}

/** The portal route a trainer call goes to, and the JSON body it sends. */
export interface TrainerCall {
  method: "POST";
  url: string;
  payload: object;
}

/**
 * Calls a portal route as the trainer, with a short session carrying their current roles (as MCP
 * and the bot do): the route's own rules apply, and nothing of its logic is repeated here.
 */
export async function asTrainer(
  app: FastifyInstance,
  cellId: string,
  t: Trainer,
  { method, url, payload }: TrainerCall,
): Promise<Record<string, unknown>> {
  const jwt = app.jwt.sign(
    {
      sub: t.id,
      tid: t.tenantId,
      roles: t.roles,
      name: t.name,
      email: t.email,
      ...(t.accountId ? { acc: t.accountId } : {}),
      cid: cellId,
      via: "access_token",
    },
    { expiresIn: "5m" },
  );
  const res = await app.inject({
    method,
    url,
    headers: { authorization: `Bearer ${jwt}`, "content-type": "application/json" },
    payload: JSON.stringify(payload),
  });
  const body = res.body ? (JSON.parse(res.body) as Record<string, unknown>) : {};
  if (res.statusCode >= 400)
    throw new HttpError(res.statusCode, String(body.error ?? "failed"), String(body.message ?? res.body));
  return body;
}
