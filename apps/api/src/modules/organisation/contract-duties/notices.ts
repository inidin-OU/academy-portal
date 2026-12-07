/**
 * New versions of the Terms for Organisations and the data processing agreement announced: the notice period, the
 * mails to each organisation, what changed since the version it accepted and when it was told.
 */
import { textLocale, type ContractKind } from "@academy/contracts";
import { withTenant, type Tx } from "../../../db/client.js";
import { audit } from "../../../compliance/audit.js";
import { renderMail } from "../../../mail/templates.js";
import {
  DPA_CHANGES,
  dpaBaseVersion,
  dpaRevisionChanges,
  dpaRevisionChangesSince,
  versionOrder,
} from "../../../legal/dpa.js";
import { TERMS_CHANGES } from "../../../legal/terms.js";
import { contractMeta } from "../../../legal/contract-meta.js";
import { operatorSettings } from "../../../operator/operator.js";
import { DAY, contractsLink, globalAdminsOf, type Deps } from "./common.js";
import { LABELS, NAMES, day } from "./texts.js";

const CHANGES: Record<ContractKind, Record<string, string>> = { terms: TERMS_CHANGES, dpa: DPA_CHANGES };
/** How long before a new version takes effect: P2B Art. 3 for the Terms, § 8 of the data processing agreement. */
export const NOTICE_DAYS: Record<ContractKind, number> = { terms: 15, dpa: 30 };

/**
 * Tells every organisation once of the current version of each contract it hasn't accepted: a new
 * version (with what changes and the day it takes effect) or, where it never accepted one, that
 * it should. The notice is recorded before the mail; a failed send takes it back for the next run.
 */
export async function sendContractNotices(
  deps: Deps,
  log: { warn(obj: unknown, msg?: string): void },
  limit = 50,
): Promise<number> {
  const { sql, mailer, config } = deps;
  let sent = 0;
  // The versions now, with the operator's revision of its facts; a contract still missing a fact isn't announced, and a
  // single instance has no contracts at all (ADR 0269).
  const operator = await operatorSettings(sql);
  if (operator.operationMode === "single") return 0;
  const meta = contractMeta(operator);
  for (const kind of ["terms", "dpa"] as const) {
    if (meta.open[kind].length) continue;
    const version = meta.versions[kind];
    const due = await sql<{ id: string; name: string; lastVersion: string | null }[]>`
      select t.id, t.name,
             (select c.version from organisation_contracts c where c.tenant_id = t.id and c.kind = ${kind} order by c.accepted_at desc limit 1) as last_version
      from tenants t
      where not exists (select 1 from organisation_contracts c where c.tenant_id = t.id and c.kind = ${kind} and c.version = ${version})
        and not exists (select 1 from organisation_contract_notices n where n.tenant_id = t.id and n.kind = ${kind} and n.version = ${version})
      order by t.created_at limit ${limit}`;
    for (const t of due) {
      const effective = new Date(Date.now() + NOTICE_DAYS[kind] * DAY);
      const [claimed] = await withTenant(
        sql,
        { tenantId: t.id },
        (tx) => tx`
        insert into organisation_contract_notices (tenant_id, kind, version, effective_at) values (${t.id}, ${kind}, ${version}, ${effective})
        on conflict do nothing returning tenant_id`,
      );
      if (!claimed) continue;
      const everAccepted = t.lastVersion !== null;
      const changes = changesSince(kind, version, t.lastVersion, operator);
      try {
        for (const a of await globalAdminsOf(sql, t.id)) {
          const locale = a.locale ?? "en";
          const lang = textLocale(locale);
          await mailer.send(
            renderMail(everAccepted ? "contract_new_version" : "contract_to_accept", locale, a.email, {
              tenantId: t.id,
              name: a.name,
              organisation: t.name,
              link: contractsLink(config),
              topic: NAMES[lang][kind],
              when: day(effective, locale),
              ...(everAccepted && changes ? { details: `${LABELS[lang].changes}: ${changes}` } : {}),
            }),
          );
        }
        await withTenant(sql, { tenantId: t.id }, (tx) =>
          audit(tx, {
            tenantId: t.id,
            actorId: null,
            action: "contract.notice_sent",
            target: `tenant:${t.id}`,
            details: { kind, version, effectiveAt: effective.toISOString() },
          }),
        );
        sent++;
      } catch (err) {
        log.warn({ err, tenant: t.id, kind }, "contract notice not sent");
        await withTenant(
          sql,
          { tenantId: t.id },
          (tx) =>
            tx`delete from organisation_contract_notices where tenant_id = ${t.id} and kind = ${kind} and version = ${version}`,
        );
      }
    }
  }
  return sent;
}

/**
 * What changed for an organisation that accepted `accepted` and now gets `version` (ADR 0377 §2):
 * the code's notes on every version after the accepted one up to the new one, oldest first (a
 * revision of the operator's facts keeps the code's version), then the operator's notes on every
 * revision of the agreement's facts after the accepted one. A version or revision skipped on the way
 * is named too, one already accepted never again.
 */
export function changesSince(
  kind: ContractKind,
  version: string,
  accepted: string | null,
  operator: Parameters<typeof dpaRevisionChanges>[0],
): string | null {
  if (accepted === null) return null;
  const base = kind === "dpa" ? dpaBaseVersion(version) : version;
  const acceptedBase = kind === "dpa" ? dpaBaseVersion(accepted) : accepted;
  const parts = Object.keys(CHANGES[kind])
    .filter((v) => versionOrder(acceptedBase, v) < 0 && versionOrder(v, base) <= 0)
    .sort(versionOrder)
    .map((v) => CHANGES[kind][v]!);
  if (kind === "dpa" && version !== base) {
    const acceptedRevision = accepted.includes(".") ? accepted.slice(accepted.indexOf(".") + 1) : null;
    const own = dpaRevisionChangesSince(operator, acceptedRevision);
    if (own) parts.push(own);
  }
  return parts.length ? parts.join(" ") : null;
}

/** When the organisation was told of the current versions. */
export async function noticesOf(
  tx: Tx,
  versions: Record<ContractKind, string>,
): Promise<Partial<Record<ContractKind, { sentAt: string; effectiveAt: string }>>> {
  const rows = await tx<
    { kind: ContractKind; version: string; sentAt: Date; effectiveAt: Date }[]
  >`select kind, version, sent_at, effective_at from organisation_contract_notices`;
  return Object.fromEntries(
    rows
      .filter((r) => r.version === versions[r.kind])
      .map((r) => [r.kind, { sentAt: r.sentAt.toISOString(), effectiveAt: r.effectiveAt.toISOString() }]),
  );
}
