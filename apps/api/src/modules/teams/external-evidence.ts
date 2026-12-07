/** External training evidence: proofs people bring in, their review, the CSV import and crediting trainings. */
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { scanUpload } from "../../security/upload-scan.js";
import { rolesInForce, type SessionScope } from "../../auth/plugin.js";
import {
  can,
  EvidenceImportRow,
  type Role,
  type ExternalEvidence,
  type EvidenceOptions,
  type EvidenceEvent,
  type CreateEvidenceRequest,
  type ReviewEvidenceRequest,
  type EvidenceImportResult,
} from "@academy/contracts";
import type { z } from "zod";
import type { Tx } from "../../db/client.js";
import { forbidden, HttpError, notFound } from "../../errors.js";
import { audit } from "../../compliance/audit.js";
import { appendEvent } from "../../events/outbox.js";
import type { Keyring } from "../../crypto/keyring.js";
import { open, seal } from "../../crypto/kms.js";
import type { ObjectStore } from "../../storage/store.js";
import { managedUserIds } from "./management.js";
import {
  memberDeadlineSql,
  memberDayOfSql,
  memberDayStartSql,
  memberMonthsAheadSql,
  memberToday,
} from "../../time/deadlines.js";

/** `asLearner`: the learning app hands in the person's own evidence only, whatever roles they hold (ADR 0344). */
export interface EvidenceActor {
  id: string;
  tenantId: string;
  roles: Role[];
  admin: boolean;
  managed: string[];
  session?: SessionScope | null;
  asLearner?: boolean;
}
/** The person acting on evidence, with the roles in force for this session and the people they manage. */
export async function evidenceActor(tx: Tx, id: string, session?: SessionScope | null): Promise<EvidenceActor> {
  const [row] = await tx<{ id: string; tenantId: string; roles: Role[] }[]>`select id, tenant_id, roles from users
    where id = ${id} and not external and erased_at is null and suspended_at is null`;
  if (!row) throw forbidden();
  const a = { ...row, roles: rolesInForce(row.roles, session) };
  return { ...a, admin: can(a, "manageHr"), managed: await managedUserIds(tx, id), session };
}
const mayReview = (a: EvidenceActor, userId: string) => a.admin || (userId !== a.id && a.managed.includes(userId));
async function writeActor(tx: Tx, a: EvidenceActor): Promise<EvidenceActor> {
  // Use the same lock order as employment changes and erasure: tenant, then person/evidence/round.
  await tx`select id from tenants where id = ${a.tenantId} for update`;
  const fresh = await evidenceActor(tx, a.id, a.session);
  return a.asLearner ? { ...fresh, admin: false, managed: [], asLearner: true } : fresh;
}
const scope = (tx: Tx, a: EvidenceActor) => (a.admin ? tx`true` : tx`u.id in ${tx([a.id, ...a.managed])}`);
/** Where a proof file is stored: per organisation, person and evidence. */
export const proofKey = (tenant: string, user: string, id: string) => `external-evidence/${tenant}/${user}/${id}`;
const invalid = (code: string) => new HttpError(400, code, code.replaceAll("_", " "));
/** `today`: the entering person's day in their zone (ADR 0535, R18): a completion may not lie after it. */
export function validateEvidenceDates(completedOn: string, validUntil: string | null, today: string) {
  if (completedOn > today) throw invalid("future_completion");
  if (validUntil && validUntil < completedOn) throw invalid("validity_before_completion");
}
interface EvidenceRow {
  id: string;
  tenantId: string;
  userId: string;
  title: string;
  provider: string;
  completedOn: string;
  validUntil: string | null;
  passed: boolean;
  score: string | null;
  status: ExternalEvidence["status"];
  kind: "external" | "import";
  source: string;
  externalId: string | null;
  fileName: string | null;
  fileType: string | null;
  fileBytes: number | null;
  fileKey: string | null;
  createdAt: Date;
  reviewedAt: Date | null;
  reason: string | null;
}
async function row(tx: Tx, id: string, lock = false): Promise<EvidenceRow> {
  const [r] = await tx<EvidenceRow[]>`select *, completed_on::text, valid_until::text from external_trainings
    where id = ${id} ${lock ? tx`for update` : tx``}`;
  if (!r) throw notFound("evidence");
  return r;
}
/** One piece of evidence with its history of events. */
export async function evidenceDetail(
  tx: Tx,
  a: EvidenceActor,
  id: string,
): Promise<{ evidence: ExternalEvidence; events: EvidenceEvent[] }> {
  const r = await row(tx, id);
  const [names] = await tx<{ person: string; reviewer: string | null; recordId: string | null }[]>`
    select u.name as person, reviewer.name as reviewer, record.id as record_id from external_trainings e
    join users u on u.id = e.user_id left join users reviewer on reviewer.id = e.reviewed_by
    left join training_records record on record.evidence_id = e.id where e.id = ${id}`;
  const events = await tx<(Omit<EvidenceEvent, "createdAt"> & { createdAt: Date })[]>`
    select v.id, v.action, u.name as actor, v.reason, v.record_id, v.created_at from external_training_events v
    join users u on u.id = v.actor_id where v.evidence_id = ${id} order by v.seq`;
  return {
    evidence: {
      id: r.id,
      userId: r.userId,
      person: names!.person,
      title: r.title,
      provider: r.provider,
      completedOn: r.completedOn,
      validUntil: r.validUntil,
      passed: r.passed,
      score: r.score === null ? null : Number(r.score),
      status: r.status,
      kind: r.kind,
      source: r.source,
      externalId: r.externalId,
      fileName: r.fileName,
      fileBytes: r.fileBytes,
      createdAt: r.createdAt.toISOString(),
      reviewedAt: r.reviewedAt?.toISOString() ?? null,
      reviewer: names!.reviewer,
      reason: r.reason,
      recordId: names!.recordId,
      canReview: mayReview(a, r.userId),
    },
    events: events.map((e) => ({ ...e, createdAt: e.createdAt.toISOString() })),
  };
}
/** A page of evidence, 100 at a time and newest first, filtered by person and status. */
export async function evidenceList(
  tx: Tx,
  a: EvidenceActor,
  filter: { userId?: string; status?: string; offset: number },
) {
  const where = tx`where ${filter.userId ? tx`user_id = ${filter.userId}` : tx`true`}
    and ${filter.status ? tx`status = ${filter.status}` : tx`true`}`;
  const [count] = await tx<{ total: number }[]>`select count(*)::int as total from external_trainings ${where}`;
  const ids = await tx<
    { id: string }[]
  >`select id from external_trainings ${where} order by created_at desc, id limit 100 offset ${filter.offset}`;
  const evidence: ExternalEvidence[] = [];
  for (const { id } of ids) evidence.push((await evidenceDetail(tx, a, id)).evidence);
  return { evidence, total: count!.total };
}
/** What the evidence form offers this person: people in scope, their open rounds, and requirements for admins. */
export async function evidenceOptions(tx: Tx, a: EvidenceActor): Promise<EvidenceOptions> {
  const people = await tx<EvidenceOptions["people"]>`select u.id, u.name, u.email from users u where ${scope(tx, a)}
    and not u.external and u.erased_at is null and u.suspended_at is null order by u.name, u.id`;
  const rounds = await tx<EvidenceOptions["rounds"]>`select r.id, r.user_id, c.title as course, t.name as team,
      ${memberDayOfSql(tx, "r.opened_at", tx`r.user_id`)}::text as opened_on from training_records r
    join training_requirements q on q.id = r.requirement_id join teams t on t.id = q.team_id join courses c on c.id = q.course_id
    join users u on u.id = r.user_id join team_members m on m.team_id = q.team_id and m.user_id = r.user_id
    where r.status = 'open' and q.archived_at is null and ${scope(tx, a)}
      and not u.external and u.erased_at is null and u.suspended_at is null order by c.title, t.name, r.id`;
  const requirements = a.admin
    ? await tx<EvidenceOptions["requirements"]>`select q.id, q.course_id, c.title as course, t.name as team
    from training_requirements q join courses c on c.id = q.course_id join teams t on t.id = q.team_id order by t.name, c.title, q.id`
    : [];
  return { admin: a.admin, people, rounds, requirements };
}
/** Why an evidence event happened and which training record it credited, when either applies. */
interface EventDetails {
  reason?: string | null;
  recordId?: string | null;
}
async function event(
  tx: Tx,
  a: EvidenceActor,
  id: string,
  action: EvidenceEvent["action"],
  details: EventDetails = {},
) {
  const reason = details.reason ?? null;
  const recordId = details.recordId ?? null;
  await tx`insert into external_training_events (tenant_id, evidence_id, actor_id, action, reason, record_id)
    values (${a.tenantId}, ${id}, ${a.id}, ${action}, ${reason}, ${recordId})`;
  await audit(tx, {
    tenantId: a.tenantId,
    actorId: a.id,
    action: `training.evidence_${action}`,
    target: `external-training:${id}`,
    details: { recordId },
  });
}
function decodeFile(file: NonNullable<CreateEvidenceRequest["file"]>) {
  const { name, contentBase64: text } = file;
  if (/[\\/\x00-\x1f\x7f]/.test(name)) throw invalid("invalid_proof_file");
  const bytes = Buffer.from(text, "base64");
  if (!bytes.length || bytes.length > 10 * 1024 * 1024) throw invalid("proof_file_size");
  // Canonical round-trip validation is linear even for a ten-megabyte proof.
  if (bytes.toString("base64") !== text) throw invalid("invalid_proof_file");
  const type =
    /\.pdf$/i.test(name) && bytes.subarray(0, 5).toString() === "%PDF-"
      ? "application/pdf"
      : /\.png$/i.test(name) && bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
        ? "image/png"
        : /\.jpe?g$/i.test(name) && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255
          ? "image/jpeg"
          : null;
  if (!type) throw invalid("invalid_proof_file");
  return { bytes, type };
}
/** Records evidence: a person submits their own with a proof file; an administrator enters it for anyone, approved. */
export async function createEvidence(
  tx: Tx,
  a: EvidenceActor,
  body: z.output<typeof import("@academy/contracts").CreateEvidenceRequest>,
  deps: { keyring: Keyring; store: ObjectStore },
  id: string,
) {
  a = await writeActor(tx, a);
  const userId = body.userId ?? a.id;
  if (!a.admin && (userId !== a.id || body.recordId || body.source)) throw forbidden();
  if (!a.admin && !body.file) throw invalid("proof_file_required");
  if (a.admin && !body.source) throw invalid("evidence_source_required");
  validateEvidenceDates(body.completedOn, body.validUntil, await memberToday(tx, a.id));
  // Shares the person's row lock with erasure: no proof can arrive after their files were removed.
  if (
    !(
      await tx`select id from users where id = ${userId} and not external and erased_at is null and suspended_at is null for update`
    )[0]
  )
    throw notFound("user");
  let fileKey: string | null = null;
  let fileType: string | null = null;
  let fileBytes: number | null = null;
  if (body.file) {
    const file = decodeFile(body.file);
    // Scanned before it is sealed (ADR 0407).
    await scanUpload(file.bytes, "external training proof");
    const key = randomBytes(32);
    fileKey = await deps.keyring.encrypt(tx, a.tenantId, "external_trainings.file_key", key.toString("base64"));
    await deps.store.put(proofKey(a.tenantId, userId, id), seal(key, file.bytes, `${a.tenantId}:${id}`));
    fileType = file.type;
    fileBytes = file.bytes.length;
  }
  const status = a.admin ? "approved" : "submitted";
  await tx`insert into external_trainings (id, tenant_id, user_id, title, provider, completed_on, valid_until, passed, score,
      status, kind, source, created_by, reviewed_by, reviewed_at, file_name, file_type, file_bytes, file_key)
    values (${id}, ${a.tenantId}, ${userId}, ${body.title}, ${body.provider}, ${body.completedOn}, ${body.validUntil},
      ${body.passed}, ${body.score}, ${status}, 'external', ${body.source ?? "self"}, ${a.id},
      ${a.admin ? a.id : null}, ${a.admin ? tx`now()` : tx`null`}, ${body.file?.name ?? null}, ${fileType}, ${fileBytes}, ${fileKey})`;
  await event(tx, a, id, status);
  if (body.recordId) await creditEvidence(tx, a, id, body.recordId);
  return evidenceDetail(tx, a, id);
}
/** Approves or rejects submitted evidence, and credits the round named in the review. */
export async function reviewEvidence(tx: Tx, a: EvidenceActor, id: string, body: ReviewEvidenceRequest) {
  a = await writeActor(tx, a);
  const r = await row(tx, id, true);
  if (!mayReview(a, r.userId)) throw forbidden();
  if (r.status !== "submitted") throw new HttpError(409, "evidence_already_reviewed", "evidence already reviewed");
  if (
    !(
      await tx`select id from users where id = ${r.userId} and not external and erased_at is null and suspended_at is null`
    )[0]
  )
    throw notFound("user");
  await tx`update external_trainings set status = ${body.status}, reviewed_by = ${a.id}, reviewed_at = now(), reason = ${body.reason} where id = ${id}`;
  await event(tx, a, id, body.status, { reason: body.reason });
  if (body.recordId) await creditEvidence(tx, a, id, body.recordId);
  return evidenceDetail(tx, a, id);
}
/** A proof's validity ends with its last day in the person's zone (ADR 0535, R12): the last millisecond before 24:00. */
async function validity(tx: Tx, userId: string, completedOn: string, until: string | null, recurMonths: number | null) {
  const user = tx`${userId}::uuid`;
  const [v] = await tx<{ value: Date | null }[]>`select case when ${until}::date is not null
    then ${memberDeadlineSql(tx, tx`${until}::date`, user)}
    when ${recurMonths}::int is not null then
      ${memberMonthsAheadSql(tx, tx`${completedOn}::date`, tx`${recurMonths}`, user)}
    else null end as value`;
  return v!.value;
}
/** Deliberately closes only the selected, still-open round. Never changes course learning progress. */
export async function creditEvidence(tx: Tx, a: EvidenceActor, id: string, recordId: string) {
  a = await writeActor(tx, a);
  const e = await row(tx, id, true);
  if (!mayReview(a, e.userId)) throw forbidden();
  if (e.status !== "approved" || !e.passed) throw invalid("evidence_not_passed");
  const [used] = await tx<{ id: string }[]>`select id from training_records where evidence_id = ${id}`;
  if (used?.id === recordId) return evidenceDetail(tx, a, id);
  if (used) throw new HttpError(409, "evidence_already_used", "evidence already fulfils a round");
  const [r] = await tx<{ id: string; courseId: string; openedOn: string; recurMonths: number | null }[]>`
    select r.id, q.course_id, ${memberDayOfSql(tx, "r.opened_at", tx`r.user_id`)}::text as opened_on, q.recur_months
    from training_records r join training_requirements q on q.id = r.requirement_id join users u on u.id = r.user_id
    where r.id = ${recordId} and r.user_id = ${e.userId} and r.status = 'open' and q.archived_at is null
      and not u.external and u.erased_at is null and u.suspended_at is null
      and exists (select 1 from team_members m where m.team_id = q.team_id and m.user_id = r.user_id)
    for update of r`;
  if (!r) throw new HttpError(409, "round_not_open", "select an open round for this person");
  const validUntil = await validity(tx, e.userId, e.completedOn, e.validUntil, r.recurMonths);
  if (e.completedOn < r.openedOn || (validUntil && validUntil.getTime() < Date.now()))
    throw invalid("evidence_too_old");
  await tx`update training_records set status = 'completed', completed_at = ${memberDayStartSql(tx, tx`${e.completedOn}::date`, tx`${e.userId}::uuid`)},
    passed = true, score = ${e.score}, valid_until = ${validUntil}, evidence_kind = ${e.kind}, evidence_id = ${id}
    where id = ${recordId} and status = 'open'`;
  await event(tx, a, id, "credited", { recordId });
  await appendEvent(
    tx,
    a.tenantId,
    "training.completed",
    { recordId, userId: e.userId, courseId: r.courseId },
    `training-records/${recordId}`,
  );
  return evidenceDetail(tx, a, id);
}
/** The decrypted proof file of a piece of evidence. */
export async function evidenceFile(
  tx: Tx,
  a: EvidenceActor,
  id: string,
  deps: { keyring: Keyring; store: ObjectStore },
) {
  const e = await row(tx, id);
  if (!e.fileKey || !e.fileName) throw notFound("file");
  const key = Buffer.from(
    await deps.keyring.decrypt(tx, a.tenantId, "external_trainings.file_key", e.fileKey),
    "base64",
  );
  const stream = await deps.store.get(proofKey(a.tenantId, e.userId, id));
  if (!stream) throw notFound("file");
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of stream) {
    const bytes = Buffer.from(chunk);
    size += bytes.length;
    if (size > 10 * 1024 * 1024 + 64) {
      stream.destroy();
      throw invalid("invalid_proof_file");
    }
    chunks.push(bytes);
  }
  const bytes = open(key, Buffer.concat(chunks), `${a.tenantId}:${id}`);
  return { name: e.fileName, type: e.fileType!, bytes };
}
type ImportRow = z.infer<typeof EvidenceImportRow>;
interface Prepared {
  input: ImportRow;
  userId: string;
  title: string;
  requirementId: string | null;
  courseId: string | null;
  recurMonths: number | null;
  hash: string;
}
/**
 * The requirement an import row credits, by requirement or by course among the person's teams: exactly one must
 * match and the row must be passed. Without either, the row is evidence on its own.
 */
async function assignmentOf(tx: Tx, input: ImportRow, personId: string) {
  let requirementId: string | null = null,
    courseId: string | null = null,
    recurMonths: number | null = null;
  let title = input.title ?? "";
  if (input.requirementId || input.courseId) {
    const matches = await tx<{ id: string; courseId: string; title: string; recurMonths: number | null }[]>`
      select q.id, q.course_id, c.title, q.recur_months from training_requirements q join courses c on c.id = q.course_id
      where ${
        input.requirementId
          ? tx`q.id = ${input.requirementId}`
          : tx`q.course_id = ${input.courseId!}
        and exists (select 1 from team_members m where m.team_id = q.team_id and m.user_id = ${personId})`
      }
        ${input.courseId ? tx`and q.course_id = ${input.courseId}` : tx``}`;
    if (!matches.length) throw invalid("assignment_not_found");
    if (matches.length !== 1) throw invalid("assignment_ambiguous");
    if (!input.passed) throw invalid("evidence_not_passed");
    requirementId = matches[0]!.id;
    courseId = matches[0]!.courseId;
    recurMonths = matches[0]!.recurMonths;
    title ||= matches[0]!.title;
  }
  return { requirementId, courseId, recurMonths, title };
}
/** Validates every row before writing anything; source + external ID is a permanent idempotency key. */
export async function importEvidence(
  tx: Tx,
  a: EvidenceActor,
  body: z.output<typeof import("@academy/contracts").ImportEvidenceRequest>,
): Promise<EvidenceImportResult> {
  if (!body.dryRun) a = await writeActor(tx, a);
  if (!a.admin) throw forbidden();
  const results: EvidenceImportResult["rows"] = [];
  const prepared: Prepared[] = [];
  const seen = new Set<string>();
  const today = await memberToday(tx, a.id);
  for (const [index, value] of body.rows.entries()) {
    const parsed = EvidenceImportRow.safeParse(value);
    const result = {
      row: index + 1,
      externalId: parsed.success ? parsed.data.externalId : "",
      error: null as string | null,
      skipped: false,
    };
    results.push(result);
    if (!parsed.success) {
      result.error = "invalid_row";
      continue;
    }
    const input = parsed.data;
    try {
      validateEvidenceDates(input.completedOn, input.validUntil, today);
      if (seen.has(input.externalId)) throw invalid("duplicate_external_id");
      seen.add(input.externalId);
      const hash = createHash("sha256").update(JSON.stringify(input)).digest("hex");
      const [existing] = await tx<
        { importHash: string }[]
      >`select import_hash from external_trainings where source = ${body.source} and external_id = ${input.externalId}`;
      if (existing) {
        if (existing.importHash !== hash) throw invalid("import_conflict");
        result.skipped = true;
        continue;
      }
      const [person] = await tx<{ id: string }[]>`select id from users where lower(email) = ${input.email}
        and not external and suspended_at is null and erased_at is null`;
      if (!person) throw invalid("person_not_found");
      const { requirementId, courseId, recurMonths, title } = await assignmentOf(tx, input, person.id);
      prepared.push({ input, userId: person.id, requirementId, courseId, recurMonths, title, hash });
    } catch (error) {
      if (!(error instanceof HttpError)) throw error;
      result.error = error.code;
    }
  }
  const applied = !body.dryRun && results.every((r) => !r.error);
  if (applied)
    for (const p of prepared) {
      const id = randomUUID(),
        v = p.input;
      await tx`insert into external_trainings (id, tenant_id, user_id, title, provider, completed_on, valid_until, passed, score,
      status, kind, source, external_id, import_hash, created_by, reviewed_by, reviewed_at)
      values (${id}, ${a.tenantId}, ${p.userId}, ${p.title}, ${v.provider}, ${v.completedOn}, ${v.validUntil},
        ${v.passed}, ${v.score}, 'approved', 'import', ${body.source}, ${v.externalId}, ${p.hash}, ${a.id}, ${a.id}, now())`;
      await event(tx, a, id, "imported");
      if (p.requirementId) {
        const validUntil = await validity(tx, p.userId, v.completedOn, v.validUntil, p.recurMonths);
        // The day of the completion begins at midnight in the person's zone (ADR 0535, stage 2).
        const [record] = await tx<
          { id: string }[]
        >`with d as (select ${memberDayStartSql(tx, tx`${v.completedOn}::date`, tx`${p.userId}::uuid`)} as at)
        insert into training_records
        (tenant_id, requirement_id, user_id, status, opened_at, due_at, completed_at, score, passed, valid_until, evidence_kind, evidence_id)
        select ${a.tenantId}, ${p.requirementId}, ${p.userId}, 'completed', d.at, d.at, d.at, ${v.score}, true, ${validUntil}, 'import', ${id}
        from d returning id`;
        await event(tx, a, id, "credited", { recordId: record!.id });
        await appendEvent(
          tx,
          a.tenantId,
          "training.completed",
          { recordId: record!.id, userId: p.userId, courseId: p.courseId! },
          `training-records/${record!.id}`,
        );
      }
    }
  return { dryRun: body.dryRun, applied, rows: results };
}
