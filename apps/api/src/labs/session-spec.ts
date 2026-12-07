/** A lab session's environment description and the checks before it starts or saves files. */

import { LAB_SESSION_MAX_BYTES, LAB_SESSION_MAX_FILES } from "@academy/contracts";
import { assertLabSessionFits } from "../billing/plans.js";
import type { Sql } from "../db/client.js";
import { HttpError } from "../errors.js";
import type { SessionService } from "./session-host.js";

/** The platform's part of an environment's description, as a session needs it. */
export interface SessionSpecJson {
  image: string;
  cpus: number;
  memoryMb: number;
  diskMb: number;
  services: SessionService[];
  actions: Record<string, string>;
  /** Places the session takes and its resource class (ADR 0183). */
  places?: number;
  resources?: string;
  /** The model bridge (ADR 0548): only nodes of MODEL_BRIDGE_PROTOCOL or later run it. */
  modelBridge?: boolean;
}

/** Files that fit a project in an environment: the first ones by name up to its limits. */
export function withinLimits(files: Record<string, string>): { files: Record<string, string>; left: number } {
  const kept: Record<string, string> = {};
  let bytes = 0;
  let left = 0;
  for (const name of Object.keys(files).sort()) {
    const size = Buffer.byteLength(files[name]!);
    if (Object.keys(kept).length >= LAB_SESSION_MAX_FILES || bytes + size > LAB_SESSION_MAX_BYTES) {
      left++;
      continue;
    }
    kept[name] = files[name]!;
    bytes += size;
  }
  return { files: kept, left };
}

/** Whether two projects' files are the same, name for name. */
export const sameFiles = (a: Record<string, string>, b: Record<string, string>) => {
  const ka = Object.keys(a);
  return ka.length === Object.keys(b).length && ka.every((k) => b[k] === a[k]);
};

/** In the shared pool: the organisation allows the environment's resource class, and its plan has room for it. */
export async function assertSharedPoolAllows(sql: Sql, tenantId: string, spec: SessionSpecJson): Promise<void> {
  const [allowed] = await sql<
    { resources: string[] | null }[]
  >`select resources from lab_org_environment_settings where tenant_id = ${tenantId}`;
  if (allowed?.resources && spec.resources && !allowed.resources.includes(spec.resources))
    throw new HttpError(
      403,
      "lab_env_resources_not_allowed",
      "your organisation doesn't allow this environment's resource class",
    );
  await assertLabSessionFits(sql, tenantId, spec.places ?? 1);
}
