/** Records which source pages belong to a factory job’s owner. */
import type { JobRow } from "./factory.js";

/** A page the job read is its owner's own material: its course may quote it (ADR 0402, 0404). */
export function markOwn(job: JobRow, url: string): void {
  job.state.own ??= [];
  if (!job.state.own.includes(url)) job.state.own.push(url);
}
