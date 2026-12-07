import {
  supportsHrEvidence,
  type HrEvidenceSettings,
  type HrEvidenceTargets,
  type HrEvidenceView,
  type Locale,
} from "@academy/contracts";
import { withTenant, type Sql } from "../db/client.js";
import type { Keyring } from "../crypto/keyring.js";
import type { Config } from "../config.js";
import { checkWebhookUrl } from "../webhooks/delivery.js";
import { productName } from "../operator/operator.js";
import { ProviderError } from "../integrations/http.js";
import type { BadgeIssuer } from "../interop/badges.js";
import { roundCertificatePdf } from "../modules/teams/certificates.js";
import { Factorial, FACTORIAL_URL } from "./factorial.js";
import { HiBob, HIBOB_URL } from "./hibob.js";
import { Odoo } from "./odoo.js";
import { FrappeHr } from "./frappe.js";
import { PersonioEvidence } from "./personio-evidence.js";
import { PERSONIO_URL } from "./personio.js";
import { F_HR_CREDENTIALS, type HrCredentials } from "./sync.js";
import { tenantZoneSql } from "../time/customer.js";

/** One completed training round of a person the HR system knows, ready to be written there (ADR 0074). */
export interface HrEvidence {
  recordId: string;
  /** The person's id in the HR system (from the HR sync's link). */
  externalId: string;
  courseId: string;
  course: string;
  /** Days, YYYY-MM-DD. */
  completedAt: string;
  validUntil: string | null;
  /** 0 to 1, when the course is scored. */
  score: number | null;
  /** The certificate's public page, when there is a badge. */
  certificateUrl: string | null;
  /** The certificate as PDF; null when the organisation sends none. */
  pdf: (() => Promise<Uint8Array | null>) | null;
  /** Where the training comes from, as the HR system shows it: the operator's product name (ADR 0500). */
  product: string;
}
/** Remembers what a system created for a course (Factorial's trainings). */
export interface CourseMemo {
  get(courseId: string): Promise<string | null>;
  set(courseId: string, externalId: string): Promise<void>;
}
export interface EvidenceWriter {
  /** Writes one round; answers a short reference to what the system created. */
  writeEvidence(e: HrEvidence, settings: HrEvidenceSettings, memo: CourseMemo): Promise<string>;
  /** Where evidence can land: document categories, custom tables. */
  evidenceTargets?(): Promise<HrEvidenceTargets>;
}

export interface EvidenceConnection {
  id: string;
  tenantId: string;
  kind: string;
  baseUrl: string | null;
  database: string | null;
  evidence: HrEvidenceSettings | null;
}
export interface EvidenceDeps {
  sql: Sql;
  keyring: Keyring;
  config: Config;
  issuer: BadgeIssuer;
}

/** The writer of a connection's system, with self-hosted addresses checked again before use. */
export async function evidenceWriter(
  deps: Pick<EvidenceDeps, "config">,
  c: EvidenceConnection,
  creds: HrCredentials,
): Promise<EvidenceWriter | null> {
  if (!supportsHrEvidence(c.kind as never)) return null;
  const test = deps.config.env !== "production" && c.baseUrl ? c.baseUrl.replace(/\/$/, "") : null;
  if (c.kind === "personio") return new PersonioEvidence(creds, test ?? PERSONIO_URL);
  if (c.kind === "factorial") return new Factorial(creds, test ?? FACTORIAL_URL);
  if (c.kind === "hibob") return new HiBob(creds, test ?? HIBOB_URL);
  const base = (c.baseUrl ?? "").replace(/\/$/, "");
  await checkWebhookUrl(base, deps.config).catch(() => {
    throw new ProviderError(c.kind, 0, "the HR system's address is not reachable from the internet");
  });
  return c.kind === "odoo" ? new Odoo(creds, base, c.database ?? "") : new FrappeHr(creds, base);
}

const RETRIES = [5, 30, 120, 720];
const MAX_ATTEMPTS = RETRIES.length + 1;
const BATCH = 25;
const day = (d: Date | null) => d?.toISOString().slice(0, 10) ?? null;

/**
 * Queues the completed rounds of people linked to each connection that writes evidence, then
 * writes the due ones. A round is written once per connection; a failure is tried again after
 * 5 min, 30 min, 2 h and 12 h, then stays failed until an administrator retries it.
 */
export async function sendHrEvidence(
  deps: EvidenceDeps,
  log: { error(obj: unknown, msg?: string): void },
): Promise<number> {
  const connections = await deps.sql<(EvidenceConnection & { credentials: string })[]>`
    select id, tenant_id, kind, base_url, database, evidence, credentials from hr_connections
    where enabled and confirmed_at is not null and coalesce((evidence ->> 'enabled')::boolean, false)`;
  let sent = 0;
  for (const c of connections) {
    try {
      sent += await sendForConnection(deps, c);
    } catch (err) {
      log.error({ err, tenantId: c.tenantId }, "HR evidence failed");
    }
  }
  return sent;
}

/** What a system created for each course of this connection (hr_evidence_courses). */
function courseMemo(sql: Sql, c: { id: string; tenantId: string }): CourseMemo {
  return {
    get: async (courseId) =>
      (
        await withTenant(
          sql,
          { tenantId: c.tenantId },
          (tx) => tx<{ externalId: string }[]>`
      select external_id from hr_evidence_courses where connection_id = ${c.id} and course_id = ${courseId}`,
        )
      )[0]?.externalId ?? null,
    set: async (courseId, externalId) => {
      await withTenant(
        sql,
        { tenantId: c.tenantId },
        (tx) => tx`
      insert into hr_evidence_courses (tenant_id, connection_id, course_id, external_id) values (${c.tenantId}, ${c.id}, ${courseId}, ${externalId})
      on conflict (connection_id, course_id) do update set external_id = excluded.external_id`,
      );
    },
  };
}

async function sendForConnection(deps: EvidenceDeps, c: EvidenceConnection & { credentials: string }): Promise<number> {
  const s = c.evidence!;
  const { creds, due } = await withTenant(deps.sql, { tenantId: c.tenantId }, async (tx) => {
    // From the start of the day "since" in the organisation's zone, which its administrators chose it in (ADR 0535, R6).
    await tx`insert into hr_evidence (tenant_id, connection_id, record_id)
      select r.tenant_id, ${c.id}, r.id from training_records r
      join training_requirements q on q.id = r.requirement_id
      join hr_person_links l on l.connection_id = ${c.id} and l.user_id = r.user_id
      where r.status = 'completed' and r.completed_at >= (${s.since}::date::timestamp at time zone ${tenantZoneSql(tx, c.tenantId)}) and (not ${s.mandatoryOnly} or q.kind = 'mandatory')
      on conflict do nothing`;
    // Claimed for ten minutes, so another instance does not write the same round meanwhile.
    const due = await tx<
      { recordId: string; attempts: number }[]
    >`update hr_evidence set next_attempt_at = now() + interval '10 minutes'
      where (connection_id, record_id) in (select connection_id, record_id from hr_evidence
        where connection_id = ${c.id} and status = 'pending' and next_attempt_at <= now() order by created_at limit ${BATCH} for update skip locked)
      returning record_id, attempts`;
    return {
      creds: await deps.keyring.openJson<HrCredentials>(tx, c.tenantId, F_HR_CREDENTIALS, JSON.parse(c.credentials)),
      due,
    };
  });
  if (!due.length) return 0;
  const writer = await evidenceWriter(deps, c, creds);
  if (!writer) return 0;
  const memo = courseMemo(deps.sql, c);
  let sent = 0;
  for (const { recordId, attempts } of due) {
    const evidence = await withTenant(
      deps.sql,
      { tenantId: c.tenantId },
      async (tx) =>
        (
          await tx<
            {
              externalId: string;
              courseId: string;
              course: string;
              completedAt: Date;
              validUntil: Date | null;
              score: string | null;
              badgeId: string | null;
              locale: Locale | null;
            }[]
          >`
      select l.external_id, q.course_id, coalesce(co.title, q.course_title, '') as course, r.completed_at, r.valid_until, r.score, u.locale,
        (select b.id from badges b where b.training_record_id = r.id and b.revoked_at is null) as badge_id
      from training_records r join training_requirements q on q.id = r.requirement_id left join courses co on co.id = q.course_id
      join users u on u.id = r.user_id and u.erased_at is null
      join hr_person_links l on l.connection_id = ${c.id} and l.user_id = r.user_id
      where r.id = ${recordId} and r.status = 'completed'`
        )[0],
    );
    if (!evidence) {
      // Erased, unlinked or no longer completed: nothing to write.
      await withTenant(
        deps.sql,
        { tenantId: c.tenantId },
        (tx) => tx`delete from hr_evidence where connection_id = ${c.id} and record_id = ${recordId}`,
      );
      continue;
    }
    const e: HrEvidence = {
      recordId,
      externalId: evidence.externalId,
      courseId: evidence.courseId,
      course: evidence.course,
      completedAt: day(evidence.completedAt)!,
      validUntil: day(evidence.validUntil),
      score: evidence.score === null ? null : Number(evidence.score),
      certificateUrl: evidence.badgeId ? `${deps.config.webUrl}/badges/${evidence.badgeId}` : null,
      pdf: s.pdf
        ? () =>
            withTenant(deps.sql, { tenantId: c.tenantId }, (tx) =>
              roundCertificatePdf(tx, deps.issuer, deps.config.webUrl, recordId, evidence.locale ?? "de"),
            )
        : null,
      product: await productName(deps.sql),
    };
    try {
      const ref = await writer.writeEvidence(e, s, memo);
      await withTenant(
        deps.sql,
        { tenantId: c.tenantId },
        (tx) => tx`update hr_evidence set status = 'sent', sent_at = now(), error = null,
        attempts = attempts + 1, external_ref = ${ref.slice(0, 200)} where connection_id = ${c.id} and record_id = ${recordId}`,
      );
      sent++;
    } catch (err) {
      const message = (err instanceof Error ? err.message : String(err)).slice(0, 500);
      const next = attempts + 1;
      await withTenant(
        deps.sql,
        { tenantId: c.tenantId },
        (tx) => tx`update hr_evidence set attempts = ${next}, error = ${message},
        status = ${next >= MAX_ATTEMPTS ? "failed" : "pending"},
        next_attempt_at = now() + make_interval(mins => ${RETRIES[Math.min(next - 1, RETRIES.length - 1)]!})
        where connection_id = ${c.id} and record_id = ${recordId}`,
      );
    }
  }
  return sent;
}

/** The connection's evidence settings, counts and latest deliveries (failed first). */
export async function evidenceView(sql: Sql, tenantId: string): Promise<HrEvidenceView> {
  return withTenant(sql, { tenantId }, async (tx) => {
    const [c] = await tx<
      { id: string; kind: string; evidence: HrEvidenceSettings | null }[]
    >`select id, kind, evidence from hr_connections`;
    if (!c)
      return { kind: null, supported: false, settings: null, counts: { pending: 0, sent: 0, failed: 0 }, items: [] };
    const counts = Object.fromEntries(
      (
        await tx<{ status: string; n: number }[]>`
      select status, count(*)::int as n from hr_evidence where connection_id = ${c.id} group by status`
      ).map((r) => [r.status, r.n]),
    );
    const items = await tx<
      {
        recordId: string;
        person: string;
        course: string;
        completedAt: Date;
        status: "pending" | "sent" | "failed";
        attempts: number;
        error: string | null;
        sentAt: Date | null;
      }[]
    >`
      select e.record_id, u.name as person, coalesce(co.title, q.course_title, '') as course, r.completed_at, e.status, e.attempts, e.error, e.sent_at
      from hr_evidence e join training_records r on r.id = e.record_id join users u on u.id = r.user_id
      join training_requirements q on q.id = r.requirement_id left join courses co on co.id = q.course_id
      where e.connection_id = ${c.id} order by (e.status = 'failed') desc, (e.error is not null) desc, e.created_at desc limit 50`;
    return {
      kind: c.kind as HrEvidenceView["kind"],
      supported: supportsHrEvidence(c.kind as never),
      settings: c.evidence,
      counts: { pending: counts.pending ?? 0, sent: counts.sent ?? 0, failed: counts.failed ?? 0 },
      items: items.map((i) => ({
        ...i,
        completedAt: i.completedAt.toISOString(),
        sentAt: i.sentAt?.toISOString() ?? null,
      })),
    };
  });
}
