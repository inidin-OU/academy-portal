/**
 * The comparison of the HR system's people with the people here, inside a run's transaction: it reads who is here,
 * guards the snapshot and the preview, then runs its four steps and writes the run's list.
 */
import type { HrRunCounts } from "@academy/contracts";
import { audit } from "../../compliance/audit.js";
import type { Tx } from "../../db/client.js";
import { HttpError } from "../../errors.js";
import { reconcile } from "../../modules/teams/records.js";
import { hrIdentityHash } from "../privacy.js";
import type { HrPerson } from "../source.js";
import { fingerprint, stale } from "./checks.js";
import { matchPerson } from "./compare-match.js";
import { updatePerson } from "./compare-update.js";
import { syncTeams } from "./teams.js";
import type { CompareCtx, CompareRun, LinkRow, UserRow } from "./types.js";

/** Compares, and in an apply writes, everything one run changes; answers the run's counts. */
export async function compare(tx: Tx, run: CompareRun): Promise<Partial<HrRunCounts>> {
  const ctx = await loadSnapshot(tx, run);

  // 1. Who each person is here; people who joined in the HR system are created.
  for (const p of ctx.people) await matchPerson(ctx, p);

  // 2. Fields, managers and who left.
  const owned = new Set<string>(ctx.c.ownedFields);
  for (const p of ctx.people) await updatePerson(ctx, p, owned);

  // 3. People no longer in the HR system: suspended after two runs without them, unless far too few came.
  await markMissing(ctx);

  // 4. Teams that follow a department or location.
  if (ctx.write && ctx.c.teamsFrom)
    await syncTeams(tx, {
      tenantId: ctx.tenantId,
      field: ctx.c.teamsFrom,
      people: ctx.people,
      idOf: ctx.idOf,
      day: ctx.day,
    });

  return writeItems(ctx);
}

/** The people read, without those erased here (by their identity hash). */
async function withoutErased(tx: Tx, { tenantId, c, people, identities }: CompareRun): Promise<HrPerson[]> {
  const blocked = new Set(
    (
      await tx<{ identityHash: string }[]>`select identity_hash from hr_erased_people where connection_id = ${c.id}`
    ).map((r) => r.identityHash),
  );
  // Also guard old erasures before the upgrade scrubber has reached this organisation.
  const legacyErased = await tx<{ externalId: string }[]>`select l.external_id from hr_person_links l
    join users u on u.id = l.user_id where l.connection_id = ${c.id} and u.erased_at is not null`;
  for (const l of legacyErased) blocked.add(hrIdentityHash(identities, tenantId, c.id, l.externalId));
  return people.filter((p) => !blocked.has(hrIdentityHash(identities, tenantId, c.id, p.externalId)));
}

/** Reads who is here, refuses a snapshot or preview that does not fit, and builds the comparison's state. */
async function loadSnapshot(tx: Tx, run: CompareRun): Promise<CompareCtx> {
  const { tenantId, c, runId, opts, day } = run;
  const write = opts.mode === "apply";
  const total = run.people.length;
  const people = await withoutErased(tx, run);
  const suppressed = total - people.length;
  const links = new Map(
    (
      await tx<LinkRow[]>`
      select l.external_id, l.user_id, l.missing, l.suspended_by_hr from hr_person_links l
      join users u on u.id = l.user_id where l.connection_id = ${c.id} and u.erased_at is null
    `
    ).map((l) => [l.externalId, l]),
  );
  const users = await tx<UserRow[]>`
    select id, email, first_name, last_name, employee_number, suspended_at, job_title, department, location, entry_date::text, manager_id
    from users where not external and erased_at is null
  `;
  const byId = new Map(users.map((u) => [u.id, u]));
  const byEmail = new Map(users.map((u) => [u.email, u]));
  const byNumber = new Map(users.filter((u) => u.employeeNumber).map((u) => [u.employeeNumber!, u]));
  const numberCounts = new Map<string, number>();
  for (const u of users)
    if (u.employeeNumber) numberCounts.set(u.employeeNumber, (numberCounts.get(u.employeeNumber) ?? 0) + 1);
  const proven = new Set(
    (await tx<{ domain: string }[]>`select domain from sso_domains where verified_at is not null`).map((d) => d.domain),
  );
  const known = people.filter((p) => links.has(p.externalId)).length;
  if (links.size > 0 && known < links.size / 2)
    throw new HttpError(
      409,
      "hr_incomplete_snapshot",
      "Fewer than half of the known people were returned. No changes or missing counters were applied.",
    );
  const mark = fingerprint({
    day,
    people: [...people].sort((a, b) => a.externalId.localeCompare(b.externalId)),
    users: [...users].sort((a, b) => a.id.localeCompare(b.id)),
    links: [...links.values()].sort((a, b) => a.externalId.localeCompare(b.externalId)),
    domains: [...proven].sort(),
  });
  if (opts.previewRunId) {
    const [preview] = await tx`select id from hr_runs where id = ${opts.previewRunId} and connection_id = ${c.id}
      and mode = 'preview' and status = 'succeeded' and config_revision = ${c.revision}
      and preview_fingerprint = ${mark} and finished_at > clock_timestamp() - interval '30 minutes'`;
    if (!preview) throw stale();
  }
  if (!write) await tx`update hr_runs set preview_fingerprint = ${mark} where id = ${runId}`;
  const [org] = await tx<{ name: string }[]>`select name from tenants where id = ${tenantId}`;
  return {
    ...run,
    tx,
    write,
    total,
    suppressed,
    people,
    links,
    byId,
    byEmail,
    byNumber,
    numberCounts,
    proven,
    items: [],
    idOf: new Map<string, string>(),
    createdHere: new Set<string>(),
    org,
  };
}

/** Raises the missing counter of each linked person the HR system no longer returned; suspends at the second run. */
async function markMissing(ctx: CompareCtx): Promise<void> {
  const { tx, tenantId, c, write, items, suspended } = ctx;
  const seen = new Set(ctx.people.map((p) => p.externalId));
  const gone = [...ctx.links.values()].filter((l) => !seen.has(l.externalId));
  for (const l of gone) {
    const u = ctx.byId.get(l.userId);
    if (!u) continue;
    const due = c.deactivate && l.missing + 1 >= 2 && !u.suspendedAt;
    if (write) {
      await tx`update hr_person_links set missing = least(missing + 1, 100) ${due ? tx`, suspended_by_hr = true` : tx``} where connection_id = ${c.id} and external_id = ${l.externalId}`;
      if (due) {
        await tx`update users set suspended_at = now() where id = ${u.id}`;
        await audit(tx, {
          tenantId,
          actorId: null,
          action: "user.suspended",
          target: `user:${u.id}`,
          details: { via: "hr", reason: "missing" },
        });
        await reconcile(tx, tenantId, { userId: u.id });
        suspended.push(u.id);
      }
    }
    items.push({
      externalId: l.externalId,
      email: u.email,
      userId: u.id,
      action: due ? "deactivate" : "skip",
      fields: [],
      message: "missing",
    });
  }
}

/** Counts the items by action and writes them in chunks of 500. */
async function writeItems(ctx: CompareCtx): Promise<Partial<HrRunCounts>> {
  const { tx, tenantId, runId, total, suppressed, items } = ctx;
  const counts: Partial<HrRunCounts> = { people: total, ...(suppressed ? { suppressed } : {}) };
  for (const i of items) counts[i.action] = (counts[i.action] ?? 0) + 1;
  for (let i = 0; i < items.length; i += 500) {
    const chunk = items.slice(i, i + 500).map((x) => ({
      tenantId,
      runId,
      externalId: x.externalId,
      email: x.email,
      userId: x.userId,
      action: x.action,
      fields: x.fields,
      message: x.message,
    }));
    await tx`insert into hr_run_items ${tx(chunk)}`;
  }
  return counts;
}
