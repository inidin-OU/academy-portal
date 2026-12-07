/** What every SCIM part shares: the schema names, the SCIM error, the request shapes and the small helpers. */
import { createHash } from "node:crypto";
import type { FastifyReply } from "fastify";
import { z } from "zod";

export const USER = "urn:ietf:params:scim:schemas:core:2.0:User";
export const GROUP = "urn:ietf:params:scim:schemas:core:2.0:Group";
export const LIST = "urn:ietf:params:scim:api:messages:2.0:ListResponse";
export const ERROR = "urn:ietf:params:scim:api:messages:2.0:Error";

export const hash = (token: string) => createHash("sha256").update(token).digest("hex");

/** An error the SCIM handler answers in SCIM's own shape (status, detail, scimType). */
export class ScimError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly scimType?: string,
  ) {
    super(message);
  }
}

export interface ScimUserBody {
  userName?: string;
  externalId?: string;
  displayName?: string;
  active?: boolean;
  name?: { givenName?: string; familyName?: string; formatted?: string };
  emails?: { value?: string; primary?: boolean }[];
}

export interface PatchOp {
  op: string;
  path?: string;
  value?: unknown;
}

export const IdParams = z.object({ id: z.uuid() });

/** `attr eq "value"` (the only filter Entra and Okta need for matching). */
export function eqFilter(filter: string | undefined): { attr: string; value: string } | null {
  if (!filter) return null;
  const m = /^\s*([\w.]+)\s+eq\s+"((?:[^"\\]|\\.)*)"\s*$/i.exec(filter);
  if (!m) throw new ScimError(400, 'only `attribute eq "value"` filters are supported', "invalidFilter");
  return { attr: m[1]!.toLowerCase(), value: m[2]!.replace(/\\"/g, '"') };
}

export const send = (reply: FastifyReply, status: number, body: unknown) =>
  reply.status(status).header("content-type", "application/scim+json").send(body);
