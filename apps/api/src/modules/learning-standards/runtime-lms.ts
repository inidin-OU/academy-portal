/**
 * The statements the LMS itself writes for a session (launched, abandoned) and the cmi5 context template that the
 * launch data and those statements share.
 */
import { randomUUID } from "node:crypto";
import type { Tx } from "../../db/client.js";
import { CMI5_CATEGORY, SESSION_EXT } from "../../interop/cmi5.js";
import type { Unit } from "./packages.js";
import {
  EXT,
  VERB,
  activity,
  actorOf,
  type Package,
  type Registration,
  type RuntimeDeps,
  type Session,
} from "./runtime-shared.js";

/** The session a statement of the LMS belongs to: the transaction, the person's registration, package and unit. */
export type LmsSession = { tx: Tx; tenantId: string; s: Session; r: Registration; p: Package; u: Unit };

/** The cmi5 context template of a session: registration, session ID and the unit as grouping. */
export function template(s: Session, r: Registration, u: Unit) {
  return { registration: r.id, extensions: { [SESSION_EXT]: s.id }, contextActivities: { grouping: [{ id: u.id }] } };
}
/** Stores a statement the LMS makes for a session; a launched one carries the cmi5 launch extensions. */
export async function lmsStatement(
  { config }: RuntimeDeps,
  { tx, tenantId, s, r, p, u }: LmsSession,
  verb: string,
  result?: Record<string, unknown>,
) {
  const value = {
    id: randomUUID(),
    actor: actorOf(config, tenantId, r.userId, p.id),
    verb: { id: verb },
    object: { objectType: "Activity", id: activity(p, u) },
    context: {
      ...template(s, r, u),
      contextActivities: { grouping: [{ id: u.id }], category: [{ id: CMI5_CATEGORY }] },
      extensions: {
        [SESSION_EXT]: s.id,
        ...(verb === VERB + "launched"
          ? {
              [EXT + "launchmode"]: "Normal",
              [EXT + "moveon"]: u.moveOn,
              ...(u.masteryScore !== undefined ? { [EXT + "masteryscore"]: u.masteryScore } : {}),
              ...(u.launchParameters ? { [EXT + "launchparameters"]: u.launchParameters } : {}),
            }
          : {}),
      },
    },
    ...(result ? { result } : {}),
    timestamp: new Date().toISOString(),
  };
  await tx`insert into package_statements(id,tenant_id,session_id,statement) values(${value.id},${tenantId},${s.id},${tx.json(value as never)})`;
}
