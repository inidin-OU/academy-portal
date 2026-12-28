/**
 * An organisation's export of all its data and its switch to another provider as the contracts view shows them, and
 * the job that builds the waiting export, mails it and removes expired ones.
 */
import type { OrganisationExportView, SwitchRequestView } from "@academy/contracts";
import { withTenant, type Tx } from "../../../db/client.js";
import { audit } from "../../../compliance/audit.js";
import { renderMail } from "../../../mail/templates.js";
import type { ObjectStore } from "../../../storage/store.js";
import type { Keyring } from "../../../crypto/keyring.js";
import { buildExport } from "../export.js";
import { dayInZone } from "../switch-dates.js";
import { DAY, contractsLink, type Admin, type Deps } from "./common.js";
import { ignoreDeleteFailure } from "../../../logging/ignored.js";

const EXPORT_DAYS = 30;

/** The organisation's last five exports, newest first. */
export async function exportsOf(tx: Tx): Promise<OrganisationExportView[]> {
  const rows = await tx<
    {
      id: string;
      status: OrganisationExportView["status"];
      requestedAt: Date;
      finishedAt: Date | null;
      expiresAt: Date | null;
      bytes: string | null;
      tables: number | null;
      filesIncluded: number | null;
      filesLeft: number | null;
      leftFiles: OrganisationExportView["leftFiles"];
    }[]
  >`
    select id, status, requested_at, finished_at, expires_at, bytes, tables, files_included, files_left, left_files from organisation_exports order by requested_at desc limit 5`;
  return rows.map((r) => ({
    ...r,
    requestedAt: r.requestedAt.toISOString(),
    finishedAt: r.finishedAt?.toISOString() ?? null,
    expiresAt: r.expiresAt?.toISOString() ?? null,
    bytes: r.bytes === null ? null : Number(r.bytes),
  }));
}

/** The organisation's switch of provider under way (not withdrawn, not erased), or null. */
export async function switchingOf(tx: Tx): Promise<SwitchRequestView | null> {
  const [r] = await tx<
    { id: string; requestedAt: Date; switchAt: Date; transitionUntil: Date; retrieveUntil: Date; extended: boolean }[]
  >`
    select id, requested_at, switch_at, transition_until, retrieve_until, extended from organisation_switch_requests
    where withdrawn_at is null and erased_at is null`;
  return r
    ? {
        id: r.id,
        extended: r.extended,
        requestedAt: r.requestedAt.toISOString(),
        switchAt: r.switchAt.toISOString(),
        transitionUntil: r.transitionUntil.toISOString(),
        retrieveUntil: r.retrieveUntil.toISOString(),
      }
    : null;
}

/**
 * Builds the oldest waiting export, if any (one at a time per process), keeps it for 30 days and
 * mails the person who asked; removes expired ones.
 */
export async function sweepExports(
  deps: Deps & { store: ObjectStore; keyring: Keyring },
  log: { warn(obj: unknown, msg?: string): void },
) {
  const { sql, store, mailer, config, keyring } = deps;
  // A run cut off by a restart is given up after an hour.
  await sql`update organisation_exports set status = 'failed', error = 'interrupted', finished_at = now() where status = 'running' and started_at < now() - interval '1 hour'`;
  for (const old of await sql<{ id: string; objectKey: string }[]>`
    select id, object_key from organisation_exports where status = 'ready' and expires_at < now() and object_key is not null`) {
    await store.deletePrefix(old.objectKey).catch(ignoreDeleteFailure);
    await sql`update organisation_exports set object_key = null where id = ${old.id}`;
  }
  const [job] = await sql<{ id: string; tenantId: string; requestedBy: string | null }[]>`
    update organisation_exports set status = 'running', started_at = now()
    where id = (select id from organisation_exports where status = 'pending' order by requested_at limit 1 for update skip locked)
    returning id, tenant_id, requested_by`;
  if (!job) return;
  try {
    const built = await buildExport({ sql, store, keyring }, job.tenantId, job.id);
    const expires = new Date(Date.now() + EXPORT_DAYS * DAY);
    await sql`update organisation_exports set status = 'ready', object_key = ${built.key}, bytes = ${built.bytes}, tables = ${built.tables},
      files_included = ${built.filesIncluded}, files_left = ${built.filesLeft}, left_files = ${sql.json(built.leftFiles)}, finished_at = now(), expires_at = ${expires} where id = ${job.id}`;
    const [who] = job.requestedBy
      ? await sql<
          (Admin & { org: string; zone: string })[]
        >`select u.email, u.name, u.locale, t.name as org, t.time_zone as zone from users u join tenants t on t.id = u.tenant_id where u.id = ${job.requestedBy} and u.erased_at is null`
      : [];
    if (who) {
      const locale = who.locale ?? "en";
      await mailer
        .send(
          renderMail("export_ready", locale, who.email, {
            tenantId: job.tenantId,
            name: who.name,
            organisation: who.org,
            link: contractsLink(config),
            when: dayInZone(expires, locale, who.zone), // the organisation's export: its zone (ADR 0535, stage 2)
          }),
        )
        .catch((err: unknown) => log.warn({ err, export: job.id }, "export mail not sent"));
    }
    await withTenant(sql, { tenantId: job.tenantId }, (tx) =>
      audit(tx, {
        tenantId: job.tenantId,
        actorId: job.requestedBy,
        action: "organisation.exported",
        target: `export:${job.id}`,
        details: { tables: built.tables, files: built.filesIncluded },
      }),
    );
  } catch (err) {
    log.warn({ err, export: job.id }, "organisation export failed");
    await sql`update organisation_exports set status = 'failed', error = ${err instanceof Error ? err.message.slice(0, 500) : "failed"}, finished_at = now() where id = ${job.id}`;
  }
}
