// Open Badges 3.0: issuing an organisation's signed credentials and verifying them by their recorded cryptosuite.
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { SignJWT, decodeProtectedHeader, jwtVerify, type JWK } from "jose";
import type { Sql, Tx } from "../db/client.js";
import type { PlatformKms } from "../crypto/kms.js";
import { badgeSuite, CURRENT_BADGE_SUITE, type BadgeSuite } from "./badge-suites.js";

export const OB_CONTEXT = [
  "https://www.w3.org/ns/credentials/v2",
  "https://purl.imsglobal.org/spec/ob/v3p0/context-3.0.3.json",
];

export const issuerId = (apiUrl: string, tenantId: string) => `${apiUrl}/v1/badges/issuers/${tenantId}`;
export const credentialUrl = (apiUrl: string, id: string) => `${apiUrl}/v1/badges/credentials/${id}`;

/**
 * Open Badges 3.0 issuing (HLD §16): OpenBadgeCredentials (W3C Verifiable
 * Credentials Data Model 2.0) secured as JWTs (VC-JOSE) with the
 * organisation's own key of the current cryptosuite (badge-suites.ts; Ed25519
 * so far). Key and credential record their suite and key id (ADR 0623). The
 * recipient is identified by a salted hash of their email, so the public
 * credential does not reveal it.
 */
export class BadgeIssuer {
  constructor(
    private readonly kms: PlatformKms,
    private readonly apiUrl: string,
  ) {}

  /** The organisation's key of one suite, made on first use; its id names the suite where it isn't the first. */
  private async key(
    tx: Tx,
    tenantId: string,
    suite: BadgeSuite,
  ): Promise<{ kid: string; suite: BadgeSuite; privateKey: CryptoKey }> {
    const find = () =>
      tx<{ kid: string; privateKey: Buffer }[]>`
        select kid, private_key from badge_issuer_keys where tenant_id = ${tenantId} and suite = ${suite.id}`;
    let [row] = await find();
    if (!row) {
      await tx`select pg_advisory_xact_lock(hashtext('badge-key:' || ${tenantId}))`;
      [row] = await find();
      if (!row) {
        const { publicJwk, privateJwk } = await suite.generate();
        // The Ed25519 key keeps its first name (key-1); a later suite's key is named after the suite.
        const kid = `${issuerId(this.apiUrl, tenantId)}#${suite.id === "jose-eddsa-ed25519" ? "key-1" : suite.id}`;
        const pub = { ...publicJwk, kid, alg: suite.alg, use: "sig" };
        const sealed = this.kms.sealSecret(JSON.stringify({ ...privateJwk, kid, alg: suite.alg }));
        await tx`insert into badge_issuer_keys (tenant_id, suite, kid, private_key, public_jwk)
          values (${tenantId}, ${suite.id}, ${kid}, ${sealed}, ${tx.json(pub)})`;
        return { kid, suite, privateKey: await suite.importKey(privateJwk) };
      }
    }
    const jwk = JSON.parse(this.kms.openSecret(row.privateKey)) as JWK;
    return { kid: row.kid, suite, privateKey: await suite.importKey(jwk) };
  }

  /** Issues (once) the credential for completing a course. */
  async issueForCourse(
    tx: Tx,
    input: {
      tenantId: string;
      tenantName: string;
      userId: string;
      email: string;
      course: { id: string; title: string; summary: string; branchPoints?: { kind: "deepening" | "choice" }[] };
    },
  ): Promise<{ id: string; created: boolean }> {
    const [existing] = await tx<{ id: string }[]>`
      select id from badges where user_id = ${input.userId} and course_id = ${input.course.id} and training_record_id is null and revoked_at is null
    `;
    if (existing) return { id: existing.id, created: false };
    return this.issue(tx, {
      ...input,
      name: `${input.course.title}: course completed`,
      narrative: completionNarrative(input.course),
      validFrom: new Date(),
      validUntil: null,
      recordId: null,
    });
  }

  /**
   * Issues (once) the certificate for one round of a required training: valid from its completion
   * until the training is due again (`validUntil`, also the JWT's expiry).
   */
  async issueForRound(
    tx: Tx,
    input: {
      tenantId: string;
      tenantName: string;
      userId: string;
      email: string;
      course: { id: string; title: string; summary: string };
      record: { id: string; completedAt: Date; validUntil: Date | null; evidenceKind?: string };
    },
  ): Promise<{ id: string; created: boolean }> {
    const [existing] = await tx<{ id: string }[]>`select id from badges where training_record_id = ${input.record.id}`;
    if (existing) return { id: existing.id, created: false };
    return this.issue(tx, {
      ...input,
      name: `${input.course.title}: required training completed`,
      narrative:
        input.record.evidenceKind === "external" || input.record.evidenceKind === "import"
          ? `The organisation recognised ${input.record.evidenceKind === "import" ? "an imported historical record" : "approved external evidence"} as fulfilling the required training "${input.course.title}".`
          : `Completed the required training "${input.course.title}", including passing its graded quizzes and labs${input.record.validUntil ? "; valid until it is due again" : ""}.`,
      validFrom: input.record.completedAt,
      validUntil: input.record.validUntil,
      recordId: input.record.id,
    });
  }

  private async issue(
    tx: Tx,
    input: {
      tenantId: string;
      tenantName: string;
      userId: string;
      email: string;
      course: { id: string; title: string; summary: string };
      name: string;
      narrative: string;
      validFrom: Date;
      validUntil: Date | null;
      recordId: string | null;
    },
  ): Promise<{ id: string; created: boolean }> {
    const id = randomUUID();
    const issuer = issuerId(this.apiUrl, input.tenantId);
    const salt = randomBytes(12).toString("hex");
    const stamp = (d: Date) => d.toISOString().replace(/\.\d{3}Z$/, "Z");
    const validFrom = stamp(input.validFrom);
    const credential = {
      "@context": OB_CONTEXT,
      id: credentialUrl(this.apiUrl, id),
      type: ["VerifiableCredential", "OpenBadgeCredential"],
      issuer: { id: issuer, type: ["Profile"], name: input.tenantName },
      validFrom,
      ...(input.validUntil ? { validUntil: stamp(input.validUntil) } : {}),
      name: input.name,
      credentialSubject: {
        type: ["AchievementSubject"],
        identifier: [
          {
            type: "IdentityObject",
            identityType: "emailAddress",
            hashed: true,
            identityHash: `sha256$${createHash("sha256")
              .update(input.email.toLowerCase() + salt)
              .digest("hex")}`,
            salt,
          },
        ],
        achievement: {
          id: `${this.apiUrl}/v1/badges/achievements/${input.course.id}`,
          type: ["Achievement"],
          achievementType: "Course",
          name: input.course.title,
          description: input.course.summary || input.course.title,
          criteria: { narrative: input.narrative },
        },
      },
    };
    const { kid, suite, privateKey } = await this.key(tx, input.tenantId, badgeSuite(CURRENT_BADGE_SUITE)!);
    let signer = new SignJWT(credential)
      .setProtectedHeader({ alg: suite.alg, kid, typ: "vc+jwt", cty: "vc" })
      .setIssuer(issuer)
      .setJti(credential.id)
      .setNotBefore(Math.floor(Date.parse(validFrom) / 1000));
    if (input.validUntil) signer = signer.setExpirationTime(Math.floor(input.validUntil.getTime() / 1000));
    const jwt = await signer.sign(privateKey);
    await tx`
      insert into badges (id, tenant_id, user_id, course_id, credential, jwt, training_record_id, suite, kid)
      values (${id}, ${input.tenantId}, ${input.userId}, ${input.course.id}, ${tx.json(credential)}, ${jwt}, ${input.recordId}, ${suite.id}, ${kid})
    `;
    if (input.recordId) {
      await tx`insert into badge_attendance_evidence(tenant_id,badge_id,booking_id)
        select ${input.tenantId},${id},booking_id from training_attendance_evidence where record_id=${input.recordId}
        on conflict do nothing`;
    } else {
      await tx`insert into badge_attendance_evidence(tenant_id,badge_id,booking_id)
        select ${input.tenantId},${id},p.attendance_booking_id from lo_progress p
        -- every lesson: attendance confirmed anywhere in the course is evidence, deep dives included (ADR 0559)
        join learning_objects lo on lo.id=p.learning_object_id join course_modules m on m.id=lo.module_id
        where p.user_id=${input.userId} and m.course_id=${input.course.id}
          and p.status='completed' and p.attendance_booking_id is not null on conflict do nothing`;
    }
    return { id, created: true };
  }
}

/**
 * Verifies a badge JWT as any relying party would: the signature against the
 * issuer's published key, by the cryptosuite stored with that key (never the
 * algorithm the token names; an unknown suite is refused), then whether the
 * issuer has since revoked it.
 */
export async function verifyBadge(
  sql: Sql,
  jwt: string,
): Promise<{ valid: boolean; reason?: string; credential?: Record<string, unknown> }> {
  let kid: string | undefined;
  try {
    kid = decodeProtectedHeader(jwt).kid;
  } catch {
    return { valid: false, reason: "not a JWT" };
  }
  const [issuer] = kid
    ? await sql<{ publicJwk: JWK; suite: string }[]>`select public_jwk, suite from badge_issuer_keys where kid = ${kid}`
    : [];
  if (!issuer) return { valid: false, reason: "unknown issuer key" };
  const suite = badgeSuite(issuer.suite);
  if (!suite) return { valid: false, reason: `unknown cryptosuite ${issuer.suite}` };
  let payload: Record<string, unknown>;
  try {
    ({ payload } = await jwtVerify(jwt, await suite.importKey(issuer.publicJwk), {
      algorithms: [suite.alg],
      typ: "vc+jwt",
    }));
  } catch (err) {
    // A certificate past its validity (the training is due again).
    if ((err as { code?: string }).code === "ERR_JWT_EXPIRED") return { valid: false, reason: "expired" };
    return { valid: false, reason: `signature check failed: ${(err as Error).message}` };
  }
  const id = String(payload.id ?? "")
    .split("/")
    .pop()!;
  const [badge] = await sql<
    { revokedAt: Date | null }[]
  >`select revoked_at from badges where id = ${/^[0-9a-f-]{36}$/.test(id) ? id : null}`;
  if (!badge) return { valid: false, reason: "this credential is not known to its issuer", credential: payload };
  if (badge.revokedAt) return { valid: false, reason: "revoked by the issuer", credential: payload };
  return { valid: true, credential: payload };
}

/**
 * What a course credential says was done (ADR 0559): every item of the course, or – with deep dives or choices –
 * its main path and the ways it asked for at its choices; deep dives are optional and not part of it.
 */
export function completionNarrative(course: { title: string; branchPoints?: { kind: "deepening" | "choice" }[] }) {
  const kinds = new Set((course.branchPoints ?? []).map((p) => p.kind));
  if (!kinds.size)
    return `Completed every learning item of "${course.title}", including passing its graded quizzes and labs.`;
  return `Completed the main path of "${course.title}"${kinds.has("choice") ? " and the ways it asks for at its choices" : ""}, including passing their graded quizzes and labs. Optional deep dives are not part of this.`;
}
