import { AsyncLocalStorage } from "node:async_hooks";
import type { HrField, HrSourceField } from "@academy/contracts";

/**
 * A person as an HR system knows them, in the platform's words. A field that is missing from
 * `fields` was not delivered and stays as it is; null clears it.
 */
export interface HrPerson {
  externalId: string;
  email: string | null;
  name: string | null;
  /** Separate source names; omitted components do not overwrite an existing value. */
  firstName?: string;
  lastName?: string;
  /** Employed now (also on leave or onboarding). */
  active: boolean;
  /** Last day of employment, when known (YYYY-MM-DD). */
  endDate: string | null;
  fields: Partial<Record<Exclude<HrField, "managerId">, string | null>>;
  /** The manager's id in the HR system; undefined when not delivered, null for none. */
  managerExternalId?: string | null;
}

/** What every HR system adapter does (ADR 0039). */
export interface HrSource {
  /** Checks the credentials; answers a short label of the account. */
  check(): Promise<string>;
  /** Attribute definitions only, never sample personnel values. */
  fields?(): Promise<HrSourceField[]>;
  /** Everyone in the HR system. */
  people(): Promise<HrPerson[]>;
}

/**
 * The zone of the HR connection a sync reads people for (ADR 0045, ADR 0535 W4): the sync sets it around `people()`,
 * and a source's "today" (common.ts) is that connection's day.
 */
export const hrRunZone = new AsyncLocalStorage<string>();
