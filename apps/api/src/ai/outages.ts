// AI outages: a model that failed and the ones that stepped in are told to the platform team or the organisation.
import { createHash } from "node:crypto";
import { withTenant, type Sql } from "../db/client.js";
import { fellBackRow, type FellBackRow } from "./fell-back.js";
import type { FellBack } from "./provider.js";
import { warnIgnored } from "../logging/ignored.js";

/**
 * Total outages of the AI chains: a call on which every model of its task failed leaves no usage
 * record (it used nothing, ADR 0546), so it is reported instead. The platform's chains report into
 * the console's log (ADR 0547); an organisation's own chain into its own table, which only its
 * administrators read and the console never does (ADR 0551).
 */

/** How the call asked: a streamed answer, a JSON answer, or one of the speech tasks. */
export type OutageKind = "chat" | "json" | "transcription" | "speech" | "pronunciation";

/** Called by a routed provider when every model of its task failed, with each model given up and why. */
export type OnOutage = (kind: OutageKind, fellBack: readonly FellBack[]) => void;

/**
 * Reports one total outage into the console's `platform.ai_outages` through its function, which checks
 * what it gets and counts the same chain failing the same way once a minute (the console's migration
 * 0041). Codes only (`fellBackRow`): models, connections and the reason's code, no prompt, no answer,
 * no provider's words, no person. True when it was kept.
 */
export async function sendOutage(
  sql: Sql,
  kind: OutageKind,
  purpose: string,
  fellBack: readonly FellBack[],
): Promise<boolean> {
  const links = fellBackRow(fellBack);
  if (!links) return false;
  const [row] = await sql<{ kept: boolean | null }[]>`
    select platform.ai_outage_report_portal(${kind}, ${purpose}, ${JSON.stringify(links)}::text::jsonb) as kept`;
  return row?.kept === true;
}

/**
 * The report for the platform's chain of a task. Fire and forget: reporting never changes the call's
 * own error, and without the console's schema (a Docker installation without the console) the report
 * goes nowhere.
 */
export const reportOutage =
  (sql: Sql, purpose: string): OnOutage =>
  (kind, fellBack) => {
    void sendOutage(sql, kind, purpose, fellBack).catch(
      warnIgnored("ai.outage-notice", "the platform team's notice of an AI outage couldn't be sent"),
    );
  };

const PURPOSE = /^[a-z][a-z0-9_.]{0,63}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const VENDOR = /^[a-z][a-z0-9_-]{0,31}$/;
const MODEL = /^[A-Za-z0-9][A-Za-z0-9._:/@+-]{0,199}$/;
const CODE = /^[a-z][a-z0-9_]{0,31}(:[a-z_]{1,32})?$/;
const OUTAGE_KINDS: readonly OutageKind[] = ["chat", "json", "transcription", "speech", "pronunciation"];

/**
 * The same checks as the console's report function (its migration 0041): a fixed kind, a purpose of
 * the pattern, 1 to 10 models of codes and names only. A report that doesn't fit is dropped whole.
 */
function fits(kind: string, purpose: string, links: readonly FellBackRow[]): boolean {
  if (!OUTAGE_KINDS.includes(kind as OutageKind) || !PURPOSE.test(purpose)) return false;
  if (links.length < 1 || links.length > 10 || JSON.stringify(links).length > 8000) return false;
  return links.every(
    (l) =>
      UUID.test(l.modelId) &&
      UUID.test(l.connectionId) &&
      VENDOR.test(l.vendor) &&
      MODEL.test(l.model) &&
      CODE.test(l.code),
  );
}

/** md5 of kind, purpose and each model given up with its code, in the chain's order (as the console's). */
export const chainKey = (kind: OutageKind, purpose: string, links: readonly FellBackRow[]): string =>
  createHash("md5")
    .update(`${kind}|${purpose}|${links.map((l) => `${l.modelId}:${l.code}`).join(",")}`)
    .digest("hex");

/**
 * Keeps one total outage of an organisation's own chain in `ai_org_outages` (ADR 0551), within the
 * organisation's tenant: one row per minute, chain and reasons, counted up. Codes only. True when kept.
 */
export async function sendOrgOutage(
  sql: Sql,
  tenantId: string,
  kind: OutageKind,
  purpose: string,
  fellBack: readonly FellBack[],
): Promise<boolean> {
  const links = fellBackRow(fellBack);
  if (!links || !fits(kind, purpose, links)) return false;
  const key = chainKey(kind, purpose, links);
  await withTenant(
    sql,
    { tenantId },
    (tx) => tx`
      -- zone: utc – a minute is the same instant in every zone; it only groups the reports
      insert into ai_org_outages (tenant_id, minute, kind, purpose, chain_key, links)
      values (${tenantId}, date_trunc('minute', now()), ${kind}, ${purpose}, ${key}, ${JSON.stringify(links)}::text::jsonb)
      on conflict (tenant_id, minute, chain_key) do update set count = ai_org_outages.count + 1, last_at = now()`,
  );
  return true;
}

/** The report for an organisation's own chain of a task. Fire and forget, as the platform's. */
export const reportOrgOutage =
  (sql: Sql, tenantId: string, purpose: string): OnOutage =>
  (kind, fellBack) => {
    void sendOrgOutage(sql, tenantId, kind, purpose, fellBack).catch(
      warnIgnored("ai.org-outage-notice", "an organisation's notice of an AI outage couldn't be sent"),
    );
  };
