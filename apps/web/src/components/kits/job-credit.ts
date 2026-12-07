/** Identifies factory jobs waiting for a credit before the next step. */
import type { KitJobView } from "@academy/contracts";

/** The job waits because no model has credit left at its provider; it tries again by itself. */
export const waitsForCredit = (job: KitJobView) =>
  job.error?.startsWith("ai_resources:") === true && (job.status === "queued" || job.status === "running");
