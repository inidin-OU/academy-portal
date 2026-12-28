/** The log context of a factory job (ADR 0667): its kind and id, its organisation and the request that started it. */
import type { LogContext } from "../../logging/context.js";
import type { JobRow } from "./types.js";

/** What every line of a job's stage names: `factory.<kind>` and its id, the topic's organisation, the request. */
export function jobLogContext(job: Pick<JobRow, "id" | "kind" | "tenantId" | "requestId">): LogContext {
  return {
    job: { kind: `factory.${job.kind}`, id: job.id },
    ...(job.tenantId ? { tenant: job.tenantId } : {}),
    ...(job.requestId ? { requestId: job.requestId } : {}),
  };
}
