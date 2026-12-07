/**
 * What the topic kit route parts share, built once per registration: the services, the route options and audit of
 * the course area, its path prefix, the ownership check and the topic view, and the parameter schemas.
 */
import type { FastifyRequest, RouteShorthandOptions } from "fastify";
import type { Keyring } from "../../../crypto/keyring.js";
import type { ObjectStore } from "../../../storage/store.js";
import { z } from "zod";
import { KitKey, type KitBlockEstimate, type KitTopicView } from "@academy/contracts";
import type { Sql } from "../../../db/client.js";
import { HttpError } from "../../../errors.js";
import { topicView } from "../../../kits/store.js";
import { inScope, type KitPart } from "../../../kits/scope.js";

/** The services the kit routes use. */
export interface KitRouteDeps {
  sql: Sql;
  /** An organisation's kept pictures for its courses (ADR 0409). */
  pictures?: { keyring: Keyring; store: ObjectStore };
  /** What writing a block costs about with the scope's current models and effort (ADR 0418). */
  estimate?: (owner: string) => Promise<KitBlockEstimate>;
}

/** The course area's route options for reading, writing and reviewing, who acts, and its audit log. */
export interface KitRouteSide {
  read: RouteShorthandOptions;
  write: RouteShorthandOptions;
  review: RouteShorthandOptions;
  actor: (req: FastifyRequest) => Promise<string | null>;
  record: (req: FastifyRequest, action: string, target: string, details: Record<string, unknown>) => Promise<void>;
}

/**
 * An organisation's course area (ADR 0245): its paths, whose topics it works on, and where a course from a kit
 * goes (ADR 0246).
 */
export interface KitRouteScope {
  prefix: string;
  owner: (req: FastifyRequest) => string;
  courseOwner: (req: FastifyRequest) => Promise<{ tenantId: string; authorId: string }>;
}

/** A topic, version, composition, source or job by its id. */
export const IdParams = z.object({ id: z.uuid() });

/** The run to go on at its cost cap: a person's step, signed in, never an agent's or an access token's (ADR 0530). */
export function resumeInPerson(req: FastifyRequest) {
  if (req.user.via === "access_token" || req.user.scp)
    throw new HttpError(
      403,
      "resume_in_person",
      "a run at its cost cap goes on only when a person raises the cap in the course studio, signed in: not through an agent or an access token",
    );
  return IdParams.parse(req.params);
}

/** A topic and one of its blocks, module templates or project templates by key. */
export const KeyParams = z.object({ id: z.uuid(), key: KitKey });

/** What every kit route part gets: the services, the area's options and scope, and the shared helpers. */
export interface KitRouteContext {
  deps: KitRouteDeps;
  side: KitRouteSide;
  scope: KitRouteScope;
  sql: Sql;
  p: string;
  own: (req: FastifyRequest, kind: KitPart, id: string) => Promise<void>;
  topic: (id: string) => Promise<{ topic: KitTopicView }>;
}

/** Builds the context the kit route parts share, once per registration of a course area. */
export function kitContext(deps: KitRouteDeps, side: KitRouteSide, scope: KitRouteScope): KitRouteContext {
  const { sql } = deps;
  const p = scope.prefix;
  /** What is asked for belongs to this area's owner; anything else isn't there (404). */
  const own = (req: FastifyRequest, kind: KitPart, id: string) => inScope(sql, kind, id, scope.owner(req));
  const topic = async (id: string) => ({ topic: await topicView(sql, id) });
  return { deps, side, scope, sql, p, own, topic };
}
